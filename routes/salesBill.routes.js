const express = require("express");
const router = express.Router();

const salesBillController = require("../controllers/salesBill.controller");
const creditNoteController = require("../controllers/creditNote.controller");
const validate = require("../middlewares/validate.middleware");
const { createCreditNoteSchema } = require("../validations/creditNote.validation");

const {
    saveSalesBillSchema,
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
    validate(saveSalesBillSchema),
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

// 6. Update Or Issue A Draft
router.put(
    "/:id",
    validate.params(salesBillIdParamSchema),
    validate(saveSalesBillSchema),
    salesBillController.updateSalesBill
);

// 7. Cancel Sales Bill
router.patch(
    "/:id/cancel",
    validate.params(salesBillIdParamSchema),
    validate(cancelSalesBillSchema),
    salesBillController.cancelSalesBill
);

// 8. Delete A Draft
router.delete(
    "/:id",
    validate.params(salesBillIdParamSchema),
    salesBillController.deleteDraftSalesBill
);

// 9. Get What Can Still Be Credited
router.get(
    "/:id/creditable-lines",
    validate.params(salesBillIdParamSchema),
    creditNoteController.getCreditableLines
);

// 10. Issue A Credit Note
router.post(
    "/:id/credit-notes",
    validate.params(salesBillIdParamSchema),
    validate(createCreditNoteSchema),
    creditNoteController.createCreditNote
);

module.exports = router;
