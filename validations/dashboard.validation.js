const { z } = require("zod");
const {
    uuidSchema,
    dateStringSchema,
    booleanQueryPreprocess
} = require("../utils/validationHelpers");

const FILTER_ENUM = z.enum(["last7Days", "last30Days", "thisMonth", "lastMonth", "custom"]);

const dateFilterSchema = z.object({
    filter: FILTER_ENUM.optional(),
    startDate: dateStringSchema("Start date").optional(),
    endDate: dateStringSchema("End date").optional()
}).superRefine((data, ctx) => {
    const hasStart = Boolean(data.startDate);
    const hasEnd = Boolean(data.endDate);

    if (hasStart !== hasEnd) {
        ctx.addIssue({
            code: "custom",
            path: [hasStart ? "endDate" : "startDate"],
            message: "Both startDate and endDate are required for a custom date range"
        });
    }

    if (data.filter === "custom" && (!hasStart || !hasEnd)) {
        ctx.addIssue({
            code: "custom",
            path: ["startDate"],
            message: "startDate and endDate are required when filter is custom"
        });
    }

    if (hasStart && hasEnd && data.startDate > data.endDate) {
        ctx.addIssue({
            code: "custom",
            path: ["endDate"],
            message: "endDate cannot be earlier than startDate"
        });
    }
});

const chartQuerySchema = dateFilterSchema.safeExtend({
    grouping: z.enum(["day", "month"]).default("day")
});

const topItemsQuerySchema = dateFilterSchema.safeExtend({
    limit: z.coerce.number().int().min(1).max(50).default(5)
});

const receivablesQuerySchema = z.object({
    overdueOnly: booleanQueryPreprocess.optional(),
    customer_id: uuidSchema("Customer ID").optional(),
    limit: z.coerce.number().int().min(1).max(500).optional()
});

const payablesQuerySchema = z.object({
    overdueOnly: booleanQueryPreprocess.optional(),
    vendor_id: uuidSchema("Vendor ID").optional(),
    limit: z.coerce.number().int().min(1).max(500).optional()
});

module.exports = {
    dateFilterSchema,
    chartQuerySchema,
    topItemsQuerySchema,
    receivablesQuerySchema,
    payablesQuerySchema
};
