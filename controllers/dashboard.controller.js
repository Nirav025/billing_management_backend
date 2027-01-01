const dashboardService = require("../services/dashboard.service");
const sendResponse = require("../utils/apiResponse");

// 1. Dashboard Summary
const getSummary = async (req, res, next) => {
    try {
        const data = await dashboardService.getSummary(req.validatedQuery, req.user.user_id);
        return sendResponse(res, 200, "Dashboard summary fetched successfully", data);
    } catch (error) {
        next(error);
    }
};

// 2. Sales and Purchase Chart
const getSalesPurchaseChart = async (req, res, next) => {
    try {
        const data = await dashboardService.getSalesPurchaseChart(
            req.validatedQuery,
            req.user.user_id
        );
        return sendResponse(res, 200, "Sales and purchase chart data fetched successfully", data);
    } catch (error) {
        next(error);
    }
};

// 3. Top Selling Items
const getTopSellingItems = async (req, res, next) => {
    try {
        const data = await dashboardService.getTopSellingItems(
            req.validatedQuery,
            req.user.user_id
        );
        return sendResponse(res, 200, "Top selling items fetched successfully", data);
    } catch (error) {
        next(error);
    }
};

// 4. Customer Receivables
const getCustomerReceivables = async (req, res, next) => {
    try {
        const data = await dashboardService.getCustomerReceivables(
            req.validatedQuery,
            req.user.user_id
        );
        return sendResponse(res, 200, "Customer receivables fetched successfully", data);
    } catch (error) {
        next(error);
    }
};

// 5. Vendor Payables
const getVendorPayables = async (req, res, next) => {
    try {
        const data = await dashboardService.getVendorPayables(
            req.validatedQuery,
            req.user.user_id
        );
        return sendResponse(res, 200, "Vendor payables fetched successfully", data);
    } catch (error) {
        next(error);
    }
};

// 6. GST Summary
const getGstSummary = async (req, res, next) => {
    try {
        const data = await dashboardService.getGstSummary(req.validatedQuery, req.user.user_id);
        return sendResponse(res, 200, "GST summary fetched successfully", data);
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getGstSummary,
    getSummary,
    getSalesPurchaseChart,
    getTopSellingItems,
    getCustomerReceivables,
    getVendorPayables
};
