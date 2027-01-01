const express = require("express");
const router = express.Router();

const customerController = require("../controllers/customer.controller");
const validate = require("../middlewares/validate.middleware");

const {
    createCustomerSchema,
    updateCustomerSchema,
    updateCustomerStatusSchema,
    customerIdParamSchema,
    listCustomerQuerySchema
} = require("../validations/customer.validation");

// 1. Create Customer
router.post(
    "/",
    validate(createCustomerSchema),
    customerController.createCustomer
);

// 2. Get All Customers
router.get(
    "/",
    validate.query(listCustomerQuerySchema),
    customerController.getAllCustomers
);

// 3. Get Customer By ID
router.get(
    "/:id",
    validate.params(customerIdParamSchema),
    customerController.getCustomerById
);

// 4. Update Customer
router.put(
    "/:id",
    validate.params(customerIdParamSchema),
    validate(updateCustomerSchema),
    customerController.updateCustomer
);

// 5. Activate / Deactivate Customer
router.patch(
    "/:id/status",
    validate.params(customerIdParamSchema),
    validate(updateCustomerStatusSchema),
    customerController.updateCustomerStatus
);

// Delete A Customer That Was Never Used
router.delete(
    "/:id/permanent",
    validate.params(customerIdParamSchema),
    customerController.deleteCustomerPermanently
);

module.exports = router;
