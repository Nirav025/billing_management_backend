const express = require("express");
const router = express.Router({ mergeParams: true });

const purchasePaymentController = require("../controllers/purchasePayment.controller");
const validate = require("../middlewares/validate.middleware");

const {
    createPurchasePaymentSchema,
    purchasePaymentBillIdParamSchema,
    purchasePaymentDetailParamSchema
} = require("../validations/purchasePayment.validation");

// 1. Add Vendor Payment
router.post(
    "/",
    validate.params(purchasePaymentBillIdParamSchema),
    validate(createPurchasePaymentSchema),
    purchasePaymentController.addPurchasePayment
);

// 2. Get All Payments for a Purchase Bill
router.get(
    "/",
    validate.params(purchasePaymentBillIdParamSchema),
    purchasePaymentController.getPurchasePaymentsByBillId
);

// 3. Get Single Purchase Payment Details
router.get(
    "/:paymentId",
    validate.params(purchasePaymentDetailParamSchema),
    purchasePaymentController.getPurchasePaymentById
);

module.exports = router;
