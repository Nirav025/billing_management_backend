const { z } = require("zod");

const emailSchema = z
    .string()
    .trim()
    .min(1, "Email is required")
    .email("Please enter a valid email address")
    .max(150, "Email must not exceed 150 characters")
    .transform((val) => val.toLowerCase());

const strongPasswordSchema = z
    .string()
    .min(8, "Password must be at least 8 characters long")
    .max(128, "Password must not exceed 128 characters")
    .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
    .regex(/[a-z]/, "Password must contain at least one lowercase letter")
    .regex(/[0-9]/, "Password must contain at least one number")
    .regex(/[^A-Za-z0-9]/, "Password must contain at least one special character");

const registerSchema = z
    .object({
        name: z
            .string()
            .trim()
            .min(2, "Name must be at least 2 characters long")
            .max(150, "Name must not exceed 150 characters"),
        email: emailSchema,
        password: strongPasswordSchema,
        confirmPassword: z.string().min(1, "Please confirm your password")
    })
    .refine((data) => data.password === data.confirmPassword, {
        message: "Passwords do not match",
        path: ["confirmPassword"]
    });

const verifyOtpSchema = z.object({
    email: emailSchema,
    otp: z
        .string()
        .trim()
        .regex(/^\d{6}$/, "OTP must be a 6-digit number")
});

const resendOtpSchema = z.object({
    email: emailSchema
});

const loginSchema = z.object({
    email: emailSchema,
    password: z.string().min(1, "Password is required")
});

const forgotPasswordSchema = z.object({
    email: emailSchema
});

const resetPasswordSchema = z
    .object({
        token: z
            .string()
            .trim()
            .min(20, "Invalid or missing reset token"),
        password: strongPasswordSchema,
        confirmPassword: z.string().min(1, "Please confirm your password")
    })
    .refine((data) => data.password === data.confirmPassword, {
        message: "Passwords do not match",
        path: ["confirmPassword"]
    });

module.exports = {
    registerSchema,
    verifyOtpSchema,
    resendOtpSchema,
    loginSchema,
    forgotPasswordSchema,
    resetPasswordSchema
};
