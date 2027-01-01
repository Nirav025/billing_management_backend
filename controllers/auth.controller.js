const authService = require("../services/auth.service");
const sendResponse = require("../utils/apiResponse");
const {
    REFRESH_COOKIE_NAME,
    getRefreshCookieOptions,
    getClearRefreshCookieOptions
} = require("../utils/tokenHelpers");

// 1. Register
const register = async (req, res, next) => {
    try {
        const result = await authService.register(req.body);
        return sendResponse(
            res,
            201,
            "Registration initiated. Please check your email for the verification code.",
            result
        );
    } catch (error) {
        next(error);
    }
};

// 2. Verify Email OTP
const verifyEmailOtp = async (req, res, next) => {
    try {
        const result = await authService.verifyEmailOtp(req.body);
        return sendResponse(
            res,
            200,
            "Email verified successfully. You can now log in.",
            result
        );
    } catch (error) {
        next(error);
    }
};

// 3. Resend OTP
const resendOtp = async (req, res, next) => {
    try {
        const result = await authService.resendOtp(req.body);
        return sendResponse(
            res,
            200,
            "A new verification code has been sent to your email.",
            result
        );
    } catch (error) {
        next(error);
    }
};

// 4. Login
const login = async (req, res, next) => {
    try {
        const { user, accessToken, refreshToken } = await authService.login(req.body);

        res.cookie(REFRESH_COOKIE_NAME, refreshToken, getRefreshCookieOptions());

        return sendResponse(res, 200, "Logged in successfully", {
            user,
            accessToken
        });
    } catch (error) {
        next(error);
    }
};

// 5. Refresh Access Token
const refresh = async (req, res, next) => {
    try {
        const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
        const { user, accessToken, refreshToken } = await authService.refreshSession(rawRefreshToken);

        res.cookie(REFRESH_COOKIE_NAME, refreshToken, getRefreshCookieOptions());

        return sendResponse(res, 200, "Session refreshed successfully", {
            user,
            accessToken
        });
    } catch (error) {
        res.clearCookie(REFRESH_COOKIE_NAME, getClearRefreshCookieOptions());
        next(error);
    }
};

// 6. Logout
const logout = async (req, res, next) => {
    try {
        const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
        await authService.logout(rawRefreshToken);

        res.clearCookie(REFRESH_COOKIE_NAME, getClearRefreshCookieOptions());

        return sendResponse(res, 200, "Logged out successfully", null);
    } catch (error) {
        next(error);
    }
};

// 7. Forgot Password
const forgotPassword = async (req, res, next) => {
    try {
        await authService.forgotPassword(req.body);
        return sendResponse(
            res,
            200,
            "If an account with that email exists, a password reset link has been sent.",
            null
        );
    } catch (error) {
        next(error);
    }
};

// 8. Reset Password
const resetPassword = async (req, res, next) => {
    try {
        await authService.resetPassword(req.body);
        res.clearCookie(REFRESH_COOKIE_NAME, getClearRefreshCookieOptions());

        return sendResponse(
            res,
            200,
            "Password reset successfully. Please log in with your new password.",
            null
        );
    } catch (error) {
        next(error);
    }
};

// 9. Get Current User
const getMe = async (req, res, next) => {
    try {
        const user = await authService.getCurrentUser(req.user.user_id);
        return sendResponse(res, 200, "User fetched successfully", { user });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    register,
    verifyEmailOtp,
    resendOtp,
    login,
    refresh,
    logout,
    forgotPassword,
    resetPassword,
    getMe
};
