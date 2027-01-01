const express = require("express");
const router = express.Router({ mergeParams: true });

const salesPaymentController = require("../controllers/salesPayment.controller");
const validate = require("../middlewares/validate.middleware");

const {
    createSalesPaymentSchema,
    reverseSalesPaymentSchema,
    salesPaymentBillIdParamSchema,
    salesPaymentDetailParamSchema
} = require("../validations/salesPayment.validation");

// 1. Add Sales Payment
router.post(
    "/",
    validate.params(salesPaymentBillIdParamSchema),
    validate(createSalesPaymentSchema),
    salesPaymentController.addSalesPayment
);

// 2. Get All Payments for a Sales Bill
router.get(
    "/",
    validate.params(salesPaymentBillIdParamSchema),
    salesPaymentController.getSalesPaymentsByBillId
);

// 3. Get Single Sales Payment Details
router.get(
    "/:paymentId",
    validate.params(salesPaymentDetailParamSchema),
    salesPaymentController.getSalesPaymentById
);

// 4. Reverse a Sales Payment
router.patch(
    "/:paymentId/reverse",
    validate.params(salesPaymentDetailParamSchema),
    validate(reverseSalesPaymentSchema),
    salesPaymentController.reverseSalesPayment
);

module.exports = router;
