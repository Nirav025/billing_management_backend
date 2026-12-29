const express = require("express");
const router = express.Router();

const purchaseBillController = require("../controllers/purchaseBill.controller");
const validate = require("../middlewares/validate.middleware");

const {
    createPurchaseBillSchema,
    updatePurchaseBillSchema,
    cancelPurchaseBillSchema,
    purchaseBillIdParamSchema,
    listPurchaseBillQuerySchema
} = require("../validations/purchaseBill.validation");

// 1. Get Next Suggested Purchase Reference Number (must be before /:id)
router.get(
    "/next-reference-number",
    purchaseBillController.getNextReferenceNumber
);

// 2. Create Purchase Bill
router.post(
    "/",
    validate(createPurchaseBillSchema),
    purchaseBillController.createPurchaseBill
);

// 3. Get All Purchase Bills
router.get(
    "/",
    validate.query(listPurchaseBillQuerySchema),
    purchaseBillController.getAllPurchaseBills
);

// 4. Get Purchase Bill Details
router.get(
    "/:id",
    validate.params(purchaseBillIdParamSchema),
    purchaseBillController.getPurchaseBillById
);

// 5. Update Purchase Bill
router.put(
    "/:id",
    validate.params(purchaseBillIdParamSchema),
    validate(updatePurchaseBillSchema),
    purchaseBillController.updatePurchaseBill
);

// 6. Cancel Purchase Bill
router.patch(
    "/:id/cancel",
    validate.params(purchaseBillIdParamSchema),
    validate(cancelPurchaseBillSchema),
    purchaseBillController.cancelPurchaseBill
);

module.exports = router;
