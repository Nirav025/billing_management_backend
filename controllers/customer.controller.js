const customerService = require("../services/customer.service");
const sendResponse = require("../utils/apiResponse");

// 1. Create Customer
const createCustomer = async (req, res, next) => {
    try {
        const customer = await customerService.createCustomer(req.body);
        return sendResponse(res, 201, "Customer created successfully", customer);
    } catch (error) {
        next(error);
    }
};

// 2. Get All Customers
const getAllCustomers = async (req, res, next) => {
    try {
        const data = await customerService.getAllCustomers(req.validatedQuery);
        return sendResponse(res, 200, "Customers fetched successfully", data);
    } catch (error) {
        next(error);
    }
};

// 3. Get Customer By ID
const getCustomerById = async (req, res, next) => {
    try {
        const customer = await customerService.getCustomerById(req.validatedParams.id);

        if (!customer) {
            return sendResponse(res, 404, "Customer not found");
        }

        return sendResponse(res, 200, "Customer fetched successfully", customer);
    } catch (error) {
        next(error);
    }
};

// 4. Update Customer
const updateCustomer = async (req, res, next) => {
    try {
        const customer = await customerService.updateCustomer(
            req.validatedParams.id,
            req.body
        );

        if (!customer) {
            return sendResponse(res, 404, "Customer not found");
        }

        return sendResponse(res, 200, "Customer updated successfully", customer);
    } catch (error) {
        next(error);
    }
};

// 5. Activate / Deactivate Customer
const updateCustomerStatus = async (req, res, next) => {
    try {
        const customer = await customerService.updateCustomerStatus(
            req.validatedParams.id,
            req.body.is_active
        );

        if (!customer) {
            return sendResponse(res, 404, "Customer not found");
        }

        const actionLabel = customer.is_active ? "activated" : "deactivated";
        return sendResponse(res, 200, `Customer ${actionLabel} successfully`, customer);
    } catch (error) {
        next(error);
    }
};

module.exports = {
    createCustomer,
    getAllCustomers,
    getCustomerById,
    updateCustomer,
    updateCustomerStatus
};
