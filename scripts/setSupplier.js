// Saves the supplier details printed on one account's GST invoices:
// npm run set-supplier -- "login email" "legal name" "address" "GSTIN" "trade name (optional)"
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const pool = require("../config/db");
const { getGstinError, getStateFromGstin } = require("../utils/validationHelpers");

async function setSupplier() {
    const [email, legalName, address, gstinInput, tradeName] = process.argv
        .slice(2)
        .map((value) => value.trim());
    const gstin = (gstinInput || "").toUpperCase();

    try {
        if (!email || !legalName || !address) {
            throw new Error("Email, legal name, address and GSTIN are required");
        }
        const gstinError = getGstinError(gstin);
        if (gstinError) {
            throw new Error(gstinError);
        }

        const result = await pool.query(
            `UPDATE users
             SET legal_name = $2, business_address = $3, gstin = $4, trade_name = $5,
                 updated_at = CURRENT_TIMESTAMP
             WHERE LOWER(email) = LOWER($1);`,
            [email, legalName, address, gstin, tradeName || null]
        );
        if (result.rowCount === 0) {
            throw new Error("No account found with that email");
        }

        console.log(`Saved: ${legalName}, GSTIN ${gstin}, state ${getStateFromGstin(gstin)}`);
    } catch (error) {
        console.error("Not saved:", error.message);
        process.exitCode = 1;
    } finally {
        await pool.end();
    }
}

setSupplier();
