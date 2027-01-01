const express = require("express");
const router = express.Router({ mergeParams: true });

const purchasePaymentController = require("../controllers/purchasePayment.controller");
const validate = require("../middlewares/validate.middleware");

const {
    createPurchasePaymentSchema,
    reversePurchasePaymentSchema,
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

// 4. Reverse a Purchase Payment
router.patch(
    "/:paymentId/reverse",
    validate.params(purchasePaymentDetailParamSchema),
    validate(reversePurchasePaymentSchema),
    purchasePaymentController.reversePurchasePayment
);

module.exports = router;
