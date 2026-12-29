const express = require("express");
const router = express.Router();

const salesBillController = require("../controllers/salesBill.controller");
const validate = require("../middlewares/validate.middleware");

const {
    createSalesBillSchema,
    updateSalesBillSchema,
    cancelSalesBillSchema,
    salesBillIdParamSchema,
    listSalesBillQuerySchema
} = require("../validations/salesBill.validation");

// 1. Get Next Suggested Invoice Number (must be before /:id)
router.get(
    "/next-invoice-number",
    salesBillController.getNextInvoiceNumber
);

// 2. Create Sales Bill
router.post(
    "/",
    validate(createSalesBillSchema),
    salesBillController.createSalesBill
);

// 3. Get All Sales Bills
router.get(
    "/",
    validate.query(listSalesBillQuerySchema),
    salesBillController.getAllSalesBills
);

// 4. Get Print-Friendly Bill Data
router.get(
    "/:id/print",
    validate.params(salesBillIdParamSchema),
    salesBillController.getSalesBillPrintData
);

// 5. Get Sales Bill Details
router.get(
    "/:id",
    validate.params(salesBillIdParamSchema),
    salesBillController.getSalesBillById
);

// 6. Update Sales Bill
router.put(
    "/:id",
    validate.params(salesBillIdParamSchema),
    validate(updateSalesBillSchema),
    salesBillController.updateSalesBill
);

// 7. Cancel Sales Bill
router.patch(
    "/:id/cancel",
    validate.params(salesBillIdParamSchema),
    validate(cancelSalesBillSchema),
    salesBillController.cancelSalesBill
);

module.exports = router;
