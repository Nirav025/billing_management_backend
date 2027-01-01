const pool = require("../config/db");
const AppError = require("../utils/appError");
const { verifyAccessToken } = require("../utils/tokenHelpers");

const authMiddleware = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return next(new AppError(401, "Authentication required. Please log in."));
        }

        const token = authHeader.slice(7).trim();
        if (!token) {
            return next(new AppError(401, "Authentication token is missing."));
        }

        let decoded;
        try {
            decoded = verifyAccessToken(token);
        } catch (err) {
            if (err.name === "TokenExpiredError") {
                return next(new AppError(401, "Access token expired."));
            }
            return next(new AppError(401, "Invalid authentication token."));
        }

        const result = await pool.query(
            `SELECT user_id, name, email, is_verified
             FROM users
             WHERE user_id = $1;`,
            [decoded.sub]
        );

        const user = result.rows[0];
        if (!user) {
            return next(new AppError(401, "User account no longer exists."));
        }

        if (!user.is_verified) {
            return next(new AppError(403, "Please verify your email before accessing this resource."));
        }

        req.user = {
            user_id: user.user_id,
            name: user.name,
            email: user.email
        };

        next();
    } catch (error) {
        next(error);
    }
};

module.exports = authMiddleware;
