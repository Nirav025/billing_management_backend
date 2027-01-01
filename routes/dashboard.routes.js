const express = require("express");
const router = express.Router();

const dashboardController = require("../controllers/dashboard.controller");
const validate = require("../middlewares/validate.middleware");

const {
    dateFilterSchema,
    chartQuerySchema,
    topItemsQuerySchema,
    receivablesQuerySchema,
    payablesQuerySchema
} = require("../validations/dashboard.validation");

// 1. Dashboard Summary
router.get(
    "/summary",
    validate.query(dateFilterSchema),
    dashboardController.getSummary
);

// 2. Sales and Purchase Chart
router.get(
    "/sales-purchase-chart",
    validate.query(chartQuerySchema),
    dashboardController.getSalesPurchaseChart
);

// 3. Top Selling Items
router.get(
    "/top-selling-items",
    validate.query(topItemsQuerySchema),
    dashboardController.getTopSellingItems
);

// 4. Customer Receivables
router.get(
    "/customer-receivables",
    validate.query(receivablesQuerySchema),
    dashboardController.getCustomerReceivables
);

// 5. Vendor Payables
router.get(
    "/vendor-payables",
    validate.query(payablesQuerySchema),
    dashboardController.getVendorPayables
);

// 6. GST Summary
router.get(
    "/gst-summary",
    validate.query(dateFilterSchema),
    dashboardController.getGstSummary
);

module.exports = router;
