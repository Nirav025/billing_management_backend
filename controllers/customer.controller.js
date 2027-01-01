const customerService = require("../services/customer.service");
const sendResponse = require("../utils/apiResponse");

// 1. Create Customer
const createCustomer = async (req, res, next) => {
    try {
        const customer = await customerService.createCustomer(req.body, req.user.user_id);
        return sendResponse(res, 201, "Customer created successfully", customer);
    } catch (error) {
        next(error);
    }
};

// 2. Get All Customers
const getAllCustomers = async (req, res, next) => {
    try {
        const data = await customerService.getAllCustomers(req.validatedQuery, req.user.user_id);
        return sendResponse(res, 200, "Customers fetched successfully", data);
    } catch (error) {
        next(error);
    }
};

// 3. Get Customer By ID
const getCustomerById = async (req, res, next) => {
    try {
        const customer = await customerService.getCustomerById(
            req.validatedParams.id,
            req.user.user_id
        );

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
            req.body,
            req.user.user_id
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
            req.body.is_active,
            req.user.user_id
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

// 6. Delete A Customer That Was Never Used
const deleteCustomerPermanently = async (req, res, next) => {
    try {
        const deleted = await customerService.deleteCustomerPermanently(req.validatedParams.id, req.user.user_id);

        if (!deleted) {
            return sendResponse(res, 404, "Customer not found");
        }

        return sendResponse(res, 200, "Customer deleted successfully", deleted);
    } catch (error) {
        next(error);
    }
};

module.exports = {
    deleteCustomerPermanently,
    createCustomer,
    getAllCustomers,
    getCustomerById,
    updateCustomer,
    updateCustomerStatus
};
