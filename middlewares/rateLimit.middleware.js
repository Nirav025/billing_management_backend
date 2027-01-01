const rateLimit = require("express-rate-limit");

const createLimiter = (windowMs, max, message) =>
    rateLimit({
        windowMs,
        max,
        standardHeaders: true,
        legacyHeaders: false,
        handler: (req, res) => {
            res.status(429).json({
                success: false,
                message,
                data: null
            });
        }
    });

const authRateLimiter = createLimiter(
    15 * 60 * 1000,
    30,
    "Too many authentication attempts. Please try again later."
);

const otpRequestRateLimiter = createLimiter(
    15 * 60 * 1000,
    8,
    "Too many OTP requests. Please wait before requesting another code."
);

const otpVerifyRateLimiter = createLimiter(
    15 * 60 * 1000,
    15,
    "Too many OTP verification attempts. Please try again later."
);

const forgotPasswordRateLimiter = createLimiter(
    15 * 60 * 1000,
    6,
    "Too many password reset requests. Please try again later."
);

module.exports = {
    authRateLimiter,
    otpRequestRateLimiter,
    otpVerifyRateLimiter,
    forgotPasswordRateLimiter
};
