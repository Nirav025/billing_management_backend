const bcrypt = require("bcryptjs");
const pool = require("../config/db");
const AppError = require("../utils/appError");
const { sendOtpEmail, sendPasswordResetEmail } = require("./email.service");
const {
    REFRESH_COOKIE_MAX_AGE_MS,
    generateOtp,
    generateRandomToken,
    hashToken,
    hashRefreshToken,
    signAccessToken,
    signRefreshToken,
    verifyRefreshToken,
    getFrontendBaseUrl
} = require("../utils/tokenHelpers");

const SALT_ROUNDS = 10;
const OTP_EXPIRY_MINUTES = 5;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_COOLDOWN_SECONDS = 60;
const RESET_EXPIRY_MINUTES = 15;

const sanitizeUser = (user) => ({
    user_id: user.user_id,
    name: user.name,
    email: user.email,
    is_verified: user.is_verified,
    created_at: user.created_at
});

const issueAuthTokens = async (clientOrPool, user) => {
    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    const refreshTokenHash = hashRefreshToken(refreshToken);
    const expiresAt = new Date(Date.now() + REFRESH_COOKIE_MAX_AGE_MS);

    await clientOrPool.query(
        `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, $3);`,
        [user.user_id, refreshTokenHash, expiresAt]
    );

    return { accessToken, refreshToken };
};

// 1. Register User with Email OTP
const register = async ({ name, email, password }) => {
    const normalizedEmail = email.trim().toLowerCase();
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const existingRes = await client.query(
            `SELECT user_id, name, email, is_verified
             FROM users
             WHERE LOWER(email) = LOWER($1)
             FOR UPDATE;`,
            [normalizedEmail]
        );

        let user = existingRes.rows[0];
        const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

        if (user && user.is_verified) {
            throw new AppError(409, "An account with this email already exists.");
        }

        if (user && !user.is_verified) {
            // Check OTP resend cooldown for repeated registration attempts
            const lastOtpRes = await client.query(
                `SELECT created_at
                 FROM email_otps
                 WHERE user_id = $1
                 ORDER BY created_at DESC
                 LIMIT 1;`,
                [user.user_id]
            );

            if (lastOtpRes.rows[0]) {
                const elapsedSeconds =
                    (Date.now() - new Date(lastOtpRes.rows[0].created_at).getTime()) / 1000;
                if (elapsedSeconds < OTP_RESEND_COOLDOWN_SECONDS) {
                    const retryAfter = Math.ceil(OTP_RESEND_COOLDOWN_SECONDS - elapsedSeconds);
                    throw new AppError(
                        429,
                        `Please wait ${retryAfter} seconds before requesting a new verification code.`
                    );
                }
            }

            const updateUserRes = await client.query(
                `UPDATE users
                 SET name = $1,
                     password_hash = $2,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE user_id = $3
                 RETURNING user_id, name, email, is_verified, created_at;`,
                [name.trim(), passwordHash, user.user_id]
            );
            user = updateUserRes.rows[0];
        } else {
            const insertUserRes = await client.query(
                `INSERT INTO users (name, email, password_hash, is_verified)
                 VALUES ($1, $2, $3, FALSE)
                 RETURNING user_id, name, email, is_verified, created_at;`,
                [name.trim(), normalizedEmail, passwordHash]
            );
            user = insertUserRes.rows[0];
        }

        // Invalidate previous unverified OTPs by expiring them
        await client.query(
            `UPDATE email_otps
             SET expires_at = CURRENT_TIMESTAMP
             WHERE user_id = $1
               AND verified_at IS NULL
               AND expires_at > CURRENT_TIMESTAMP;`,
            [user.user_id]
        );

        const otp = generateOtp();
        const otpHash = await bcrypt.hash(otp, SALT_ROUNDS);
        const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

        await client.query(
            `INSERT INTO email_otps (user_id, otp_hash, expires_at, attempts)
             VALUES ($1, $2, $3, 0);`,
            [user.user_id, otpHash, expiresAt]
        );

        // Send email before committing so SMTP failures roll back cleanly
        await sendOtpEmail({
            to: user.email,
            name: user.name,
            otp,
            expiresInMinutes: OTP_EXPIRY_MINUTES
        });

        await client.query("COMMIT");

        return {
            user: sanitizeUser(user),
            otp_expires_in_seconds: OTP_EXPIRY_MINUTES * 60,
            resend_cooldown_seconds: OTP_RESEND_COOLDOWN_SECONDS
        };
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

// 2. Verify Registration Email OTP
const verifyEmailOtp = async ({ email, otp }) => {
    const normalizedEmail = email.trim().toLowerCase();
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const userRes = await client.query(
            `SELECT user_id, name, email, is_verified, created_at
             FROM users
             WHERE LOWER(email) = LOWER($1)
             FOR UPDATE;`,
            [normalizedEmail]
        );

        const user = userRes.rows[0];
        if (!user) {
            throw new AppError(400, "Invalid email or verification code.");
        }

        if (user.is_verified) {
            throw new AppError(409, "Account is already verified. Please log in.");
        }

        const otpRes = await client.query(
            `SELECT otp_id, otp_hash, expires_at, attempts, verified_at
             FROM email_otps
             WHERE user_id = $1
               AND verified_at IS NULL
             ORDER BY created_at DESC
             LIMIT 1
             FOR UPDATE;`,
            [user.user_id]
        );

        const otpRecord = otpRes.rows[0];
        if (!otpRecord) {
            throw new AppError(400, "No active verification code found. Please request a new one.");
        }

        if (new Date(otpRecord.expires_at).getTime() <= Date.now()) {
            throw new AppError(400, "Verification code has expired. Please request a new one.");
        }

        if (otpRecord.attempts >= OTP_MAX_ATTEMPTS) {
            throw new AppError(
                429,
                "Maximum verification attempts exceeded. Please request a new code."
            );
        }

        const isMatch = await bcrypt.compare(otp, otpRecord.otp_hash);

        if (!isMatch) {
            const newAttempts = otpRecord.attempts + 1;
            await client.query(
                `UPDATE email_otps
                 SET attempts = $1
                 WHERE otp_id = $2;`,
                [newAttempts, otpRecord.otp_id]
            );
            // Commit the failed attempt increment so brute force cannot bypass it
            await client.query("COMMIT");

            const remaining = OTP_MAX_ATTEMPTS - newAttempts;
            if (remaining <= 0) {
                throw new AppError(
                    429,
                    "Maximum verification attempts exceeded. Please request a new code."
                );
            }

            throw new AppError(
                400,
                `Invalid verification code. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.`
            );
        }

        await client.query(
            `UPDATE email_otps
             SET verified_at = CURRENT_TIMESTAMP
             WHERE otp_id = $1;`,
            [otpRecord.otp_id]
        );

        const updatedUserRes = await client.query(
            `UPDATE users
             SET is_verified = TRUE,
                 updated_at = CURRENT_TIMESTAMP
             WHERE user_id = $1
             RETURNING user_id, name, email, is_verified, created_at;`,
            [user.user_id]
        );

        await client.query("COMMIT");

        return {
            user: sanitizeUser(updatedUserRes.rows[0])
        };
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
    } finally {
        client.release();
    }
};

// 3. Resend Registration OTP
const resendOtp = async ({ email }) => {
    const normalizedEmail = email.trim().toLowerCase();
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const userRes = await client.query(
            `SELECT user_id, name, email, is_verified
             FROM users
             WHERE LOWER(email) = LOWER($1)
             FOR UPDATE;`,
            [normalizedEmail]
        );

        const user = userRes.rows[0];
        if (!user) {
            throw new AppError(404, "No pending registration found for this email.");
        }

        if (user.is_verified) {
            throw new AppError(409, "Account is already verified. Please log in.");
        }

        const lastOtpRes = await client.query(
            `SELECT created_at
             FROM email_otps
             WHERE user_id = $1
             ORDER BY created_at DESC
             LIMIT 1;`,
            [user.user_id]
        );

        if (lastOtpRes.rows[0]) {
            const elapsedSeconds =
                (Date.now() - new Date(lastOtpRes.rows[0].created_at).getTime()) / 1000;
            if (elapsedSeconds < OTP_RESEND_COOLDOWN_SECONDS) {
                const retryAfter = Math.ceil(OTP_RESEND_COOLDOWN_SECONDS - elapsedSeconds);
                throw new AppError(
                    429,
                    `Please wait ${retryAfter} seconds before requesting a new code.`
                );
            }
        }

        // Expire previous unused OTPs
        await client.query(
            `UPDATE email_otps
             SET expires_at = CURRENT_TIMESTAMP
             WHERE user_id = $1
               AND verified_at IS NULL
               AND expires_at > CURRENT_TIMESTAMP;`,
            [user.user_id]
        );

        const otp = generateOtp();
        const otpHash = await bcrypt.hash(otp, SALT_ROUNDS);
        const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

        await client.query(
            `INSERT INTO email_otps (user_id, otp_hash, expires_at, attempts)
             VALUES ($1, $2, $3, 0);`,
            [user.user_id, otpHash, expiresAt]
        );

        await sendOtpEmail({
            to: user.email,
            name: user.name,
            otp,
            expiresInMinutes: OTP_EXPIRY_MINUTES
        });

        await client.query("COMMIT");

        return {
            otp_expires_in_seconds: OTP_EXPIRY_MINUTES * 60,
            resend_cooldown_seconds: OTP_RESEND_COOLDOWN_SECONDS
        };
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

// 4. Login User
const login = async ({ email, password }) => {
    const normalizedEmail = email.trim().toLowerCase();

    const userRes = await pool.query(
        `SELECT user_id, name, email, password_hash, is_verified, created_at
         FROM users
         WHERE LOWER(email) = LOWER($1);`,
        [normalizedEmail]
    );

    const user = userRes.rows[0];
    if (!user) {
        throw new AppError(401, "Invalid email or password.");
    }

    const isPasswordValid = await bcrypt.compare(password, user.password_hash);
    if (!isPasswordValid) {
        throw new AppError(401, "Invalid email or password.");
    }

    if (!user.is_verified) {
        throw new AppError(
            403,
            "Please verify your email address before logging in.",
            [{ field: "email", message: "EMAIL_NOT_VERIFIED" }]
        );
    }

    const { accessToken, refreshToken } = await issueAuthTokens(pool, user);

    return {
        user: sanitizeUser(user),
        accessToken,
        refreshToken
    };
};

// 5. Refresh Session (with Refresh Token Rotation & Reuse Detection)
const refreshSession = async (rawRefreshToken) => {
    if (!rawRefreshToken) {
        throw new AppError(401, "Refresh token is missing.");
    }

    let decoded;
    try {
        decoded = verifyRefreshToken(rawRefreshToken);
    } catch {
        throw new AppError(401, "Invalid or expired refresh token.");
    }

    const tokenHash = hashRefreshToken(rawRefreshToken);
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const tokenRes = await client.query(
            `SELECT refresh_token_id, user_id, expires_at, revoked_at
             FROM refresh_tokens
             WHERE token_hash = $1
             FOR UPDATE;`,
            [tokenHash]
        );

        const storedToken = tokenRes.rows[0];
        if (!storedToken) {
            throw new AppError(401, "Invalid refresh session.");
        }

        // Reuse detection: if a revoked token is presented again, revoke all active sessions
        if (storedToken.revoked_at) {
            await client.query(
                `UPDATE refresh_tokens
                 SET revoked_at = CURRENT_TIMESTAMP
                 WHERE user_id = $1 AND revoked_at IS NULL;`,
                [storedToken.user_id]
            );
            await client.query("COMMIT");
            throw new AppError(401, "Session revoked. Please log in again.");
        }

        if (new Date(storedToken.expires_at).getTime() <= Date.now()) {
            await client.query(
                `UPDATE refresh_tokens
                 SET revoked_at = CURRENT_TIMESTAMP
                 WHERE refresh_token_id = $1;`,
                [storedToken.refresh_token_id]
            );
            await client.query("COMMIT");
            throw new AppError(401, "Refresh session expired. Please log in again.");
        }

        const userRes = await client.query(
            `SELECT user_id, name, email, is_verified, created_at
             FROM users
             WHERE user_id = $1;`,
            [decoded.sub]
        );

        const user = userRes.rows[0];
        if (!user || !user.is_verified || user.user_id !== storedToken.user_id) {
            throw new AppError(401, "User session is no longer valid.");
        }

        // Revoke old refresh token and issue a rotated pair
        await client.query(
            `UPDATE refresh_tokens
             SET revoked_at = CURRENT_TIMESTAMP
             WHERE refresh_token_id = $1;`,
            [storedToken.refresh_token_id]
        );

        const { accessToken, refreshToken } = await issueAuthTokens(client, user);

        await client.query("COMMIT");

        return {
            user: sanitizeUser(user),
            accessToken,
            refreshToken
        };
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
    } finally {
        client.release();
    }
};

// 6. Logout (revoke current refresh token)
const logout = async (rawRefreshToken) => {
    if (!rawRefreshToken) {
        return;
    }

    const tokenHash = hashRefreshToken(rawRefreshToken);
    await pool.query(
        `UPDATE refresh_tokens
         SET revoked_at = CURRENT_TIMESTAMP
         WHERE token_hash = $1 AND revoked_at IS NULL;`,
        [tokenHash]
    );
};

// 7. Forgot Password (link-based, non-enumerating)
const forgotPassword = async ({ email }) => {
    const normalizedEmail = email.trim().toLowerCase();

    const userRes = await pool.query(
        `SELECT user_id, name, email, is_verified
         FROM users
         WHERE LOWER(email) = LOWER($1);`,
        [normalizedEmail]
    );

    const user = userRes.rows[0];

    // Always return cleanly without revealing whether the email exists
    if (!user || !user.is_verified) {
        return;
    }

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // Invalidate any previous unused reset links for this user
        await client.query(
            `UPDATE password_reset_tokens
             SET used_at = CURRENT_TIMESTAMP
             WHERE user_id = $1 AND used_at IS NULL;`,
            [user.user_id]
        );

        const rawToken = generateRandomToken();
        const tokenHash = hashToken(rawToken);
        const expiresAt = new Date(Date.now() + RESET_EXPIRY_MINUTES * 60 * 1000);

        await client.query(
            `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
             VALUES ($1, $2, $3);`,
            [user.user_id, tokenHash, expiresAt]
        );

        const resetUrl = `${getFrontendBaseUrl()}/reset-password?token=${encodeURIComponent(rawToken)}`;

        await sendPasswordResetEmail({
            to: user.email,
            name: user.name,
            resetUrl,
            expiresInMinutes: RESET_EXPIRY_MINUTES
        });

        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

// 8. Reset Password (single-use link token, revokes all refresh sessions)
const resetPassword = async ({ token, password }) => {
    const tokenHash = hashToken(token);
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const resetRes = await client.query(
            `SELECT reset_token_id, user_id, expires_at, used_at
             FROM password_reset_tokens
             WHERE token_hash = $1
             FOR UPDATE;`,
            [tokenHash]
        );

        const resetRecord = resetRes.rows[0];
        if (!resetRecord) {
            throw new AppError(400, "Invalid or expired password reset link.");
        }

        if (resetRecord.used_at) {
            throw new AppError(400, "This password reset link has already been used.");
        }

        if (new Date(resetRecord.expires_at).getTime() <= Date.now()) {
            throw new AppError(400, "This password reset link has expired. Please request a new one.");
        }

        const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

        await client.query(
            `UPDATE users
             SET password_hash = $1,
                 updated_at = CURRENT_TIMESTAMP
             WHERE user_id = $2;`,
            [passwordHash, resetRecord.user_id]
        );

        // Mark all unused reset tokens for this user as used
        await client.query(
            `UPDATE password_reset_tokens
             SET used_at = CURRENT_TIMESTAMP
             WHERE user_id = $1 AND used_at IS NULL;`,
            [resetRecord.user_id]
        );

        // Invalidate all existing refresh sessions
        await client.query(
            `UPDATE refresh_tokens
             SET revoked_at = CURRENT_TIMESTAMP
             WHERE user_id = $1 AND revoked_at IS NULL;`,
            [resetRecord.user_id]
        );

        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

// 9. Get Current Authenticated User
const getCurrentUser = async (userId) => {
    const result = await pool.query(
        `SELECT user_id, name, email, is_verified, created_at
         FROM users
         WHERE user_id = $1;`,
        [userId]
    );

    const user = result.rows[0];
    if (!user) {
        throw new AppError(404, "User not found.");
    }

    return sanitizeUser(user);
};

module.exports = {
    register,
    verifyEmailOtp,
    resendOtp,
    login,
    refreshSession,
    logout,
    forgotPassword,
    resetPassword,
    getCurrentUser
};
