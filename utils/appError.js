class AppError extends Error {
    constructor(statusCode, message, errors = null, data = null) {
        super(message);
        this.statusCode = statusCode;
        this.errors = errors;
        this.data = data;
    }
}

module.exports = AppError;
