const creditNoteService = require("../services/creditNote.service");
const sendResponse = require("../utils/apiResponse");

// 1. Create Credit Note For A Sales Bill
const createCreditNote = async (req, res, next) => {
    try {
        const note = await creditNoteService.createCreditNote(
            req.validatedParams.id,
            req.body,
            req.user.user_id
        );
        return sendResponse(res, 201, "Credit note issued successfully", note);
    } catch (error) {
        next(error);
    }
};

// 2. Get What Can Still Be Credited On A Sales Bill
const getCreditableLines = async (req, res, next) => {
    try {
        const lines = await creditNoteService.getCreditableLines(req.validatedParams.id, req.user.user_id);

        if (!lines) {
            return sendResponse(res, 404, "Sales bill not found");
        }

        return sendResponse(res, 200, "Bill lines fetched successfully", lines);
    } catch (error) {
        next(error);
    }
};

// 3. Get Credit Note Details
const getCreditNoteById = async (req, res, next) => {
    try {
        const note = await creditNoteService.getCreditNoteById(req.validatedParams.id, req.user.user_id);

        if (!note) {
            return sendResponse(res, 404, "Credit note not found");
        }

        return sendResponse(res, 200, "Credit note fetched successfully", note);
    } catch (error) {
        next(error);
    }
};

module.exports = { createCreditNote, getCreditableLines, getCreditNoteById };
