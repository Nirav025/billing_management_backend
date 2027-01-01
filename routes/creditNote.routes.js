const express = require("express");
const router = express.Router();

const creditNoteController = require("../controllers/creditNote.controller");
const validate = require("../middlewares/validate.middleware");
const { creditNoteIdParamSchema } = require("../validations/creditNote.validation");

// 1. Get Credit Note Details
router.get(
    "/:id",
    validate.params(creditNoteIdParamSchema),
    creditNoteController.getCreditNoteById
);

module.exports = router;
