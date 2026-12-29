
const formatErrors = (issues) =>
    issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message
    }));

const validate = (schema) => {
    return (req, res, next) => {
        const result = schema.safeParse(req.body);

        if (!result.success) {
            return res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: formatErrors(result.error.issues)
            });
        }

        req.body = result.data;
        next();
    };
};

validate.params = (schema) => {
    return (req, res, next) => {
        const result = schema.safeParse(req.params);

        if (!result.success) {
            return res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: formatErrors(result.error.issues)
            });
        }

        req.validatedParams = result.data;
        next();
    };
};

validate.query = (schema) => {
    return (req, res, next) => {
        const result = schema.safeParse(req.query);

        if (!result.success) {
            return res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: formatErrors(result.error.issues)
            });
        }

        req.validatedQuery = result.data;
        next();
    };
};

module.exports = validate;
