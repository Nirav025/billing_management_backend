const express = require("express");
const router = express.Router();

const authController = require("../controllers/auth.controller");
const validate = require("../middlewares/validate.middleware");
const authMiddleware = require("../middlewares/auth.middleware");
const {
    authRateLimiter,
    otpRequestRateLimiter,
    otpVerifyRateLimiter,
    forgotPasswordRateLimiter
} = require("../middlewares/rateLimit.middleware");

const {
    registerSchema,
    verifyOtpSchema,
    resendOtpSchema,
    loginSchema,
    forgotPasswordSchema,
    resetPasswordSchema
} = require("../validations/auth.validation");

// Registration & OTP
router.post(
    "/register",
    otpRequestRateLimiter,
    validate(registerSchema),
    authController.register
);

router.post(
    "/verify-otp",
    otpVerifyRateLimiter,
    validate(verifyOtpSchema),
    authController.verifyEmailOtp
);

router.post(
    "/resend-otp",
    otpRequestRateLimiter,
    validate(resendOtpSchema),
    authController.resendOtp
);

// Session Management
router.post(
    "/login",
    authRateLimiter,
    validate(loginSchema),
    authController.login
);

router.post("/refresh", authController.refresh);

router.post("/logout", authController.logout);

// Password Reset (link-based)
router.post(
    "/forgot-password",
    forgotPasswordRateLimiter,
    validate(forgotPasswordSchema),
    authController.forgotPassword
);

router.post(
    "/reset-password",
    authRateLimiter,
    validate(resetPasswordSchema),
    authController.resetPassword
);

// Current Authenticated User
router.get("/me", authMiddleware, authController.getMe);

module.exports = router;
