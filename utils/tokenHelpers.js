const crypto = require("crypto");
const jwt = require("jsonwebtoken");

const ACCESS_TOKEN_EXPIRY = "15m";
const REFRESH_TOKEN_EXPIRY = "7d";
const REFRESH_COOKIE_NAME = "refreshToken";
const REFRESH_COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const getAccessSecret = () => {
    const secret = process.env.JWT_ACCESS_SECRET;
    if (!secret) {
        throw new Error("JWT_ACCESS_SECRET environment variable is not configured");
    }
    return secret;
};

const getRefreshSecret = () => {
    const secret = process.env.JWT_REFRESH_SECRET;
    if (!secret) {
        throw new Error("JWT_REFRESH_SECRET environment variable is not configured");
    }
    return secret;
};

const generateOtp = () => String(crypto.randomInt(100000, 1000000));

const generateRandomToken = () => crypto.randomBytes(48).toString("hex");

const hashToken = (token) => {
    const pepper = process.env.PASSWORD_RESET_SECRET || "";
    return crypto
        .createHash("sha256")
        .update(`${token}:${pepper}`)
        .digest("hex");
};

const hashRefreshToken = (token) =>
    crypto.createHash("sha256").update(token).digest("hex");

const signAccessToken = (user) =>
    jwt.sign(
        {
            sub: user.user_id,
            email: user.email,
            name: user.name
        },
        getAccessSecret(),
        { expiresIn: ACCESS_TOKEN_EXPIRY }
    );

const verifyAccessToken = (token) => jwt.verify(token, getAccessSecret());

const signRefreshToken = (user) =>
    jwt.sign(
        {
            sub: user.user_id,
            jti: crypto.randomUUID()
        },
        getRefreshSecret(),
        { expiresIn: REFRESH_TOKEN_EXPIRY }
    );

const verifyRefreshToken = (token) => jwt.verify(token, getRefreshSecret());

const getRefreshCookieOptions = () => {
    const isProduction = process.env.NODE_ENV === "production";
    return {
        httpOnly: true,
        secure: isProduction,
        sameSite: isProduction ? "none" : "lax",
        path: "/api/auth",
        maxAge: REFRESH_COOKIE_MAX_AGE_MS
    };
};

const getClearRefreshCookieOptions = () => {
    const isProduction = process.env.NODE_ENV === "production";
    return {
        httpOnly: true,
        secure: isProduction,
        sameSite: isProduction ? "none" : "lax",
        path: "/api/auth"
    };
};

const getFrontendBaseUrl = () => {
    const url = process.env.FRONTEND_URL || "http://localhost:5173";
    return url.replace(/\/+$/, "");
};

module.exports = {
    ACCESS_TOKEN_EXPIRY,
    REFRESH_TOKEN_EXPIRY,
    REFRESH_COOKIE_NAME,
    REFRESH_COOKIE_MAX_AGE_MS,
    generateOtp,
    generateRandomToken,
    hashToken,
    hashRefreshToken,
    signAccessToken,
    verifyAccessToken,
    signRefreshToken,
    verifyRefreshToken,
    getRefreshCookieOptions,
    getClearRefreshCookieOptions,
    getFrontendBaseUrl
};
