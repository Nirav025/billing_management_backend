const { GST_STATE_CODES, getGstStateCode, getStateFromGstin } = require("./validationHelpers");

const TAX_TYPES = Object.freeze({
    CGST_SGST: "CGST_SGST",
    CGST_UTGST: "CGST_UTGST",
    IGST: "IGST"
});

// Union territories without a legislature, where UTGST replaces SGST: Chandigarh, Dadra and
// Nagar Haveli and Daman and Diu, Lakshadweep, Andaman and Nicobar Islands, Ladakh, Other Territory
const UTGST_STATE_CODES = Object.freeze(["04", "26", "31", "35", "38", "97"]);

const getPartyStateCode = (party) =>
    getGstStateCode(party?.state) || getGstStateCode(getStateFromGstin(party?.gst_number));

/**
 * CGST + SGST/UTGST when the seller's state is the place of supply, otherwise IGST.
 * Returns null when either one is unknown: the tax is then saved without a split.
 */
const getTaxType = (sellerStateCode, placeOfSupply) => {
    if (!sellerStateCode || !placeOfSupply) return null;
    if (sellerStateCode !== placeOfSupply) return TAX_TYPES.IGST;
    return UTGST_STATE_CODES.includes(placeOfSupply) ? TAX_TYPES.CGST_UTGST : TAX_TYPES.CGST_SGST;
};

const isSameStateTax = (taxType) =>
    taxType === TAX_TYPES.CGST_SGST || taxType === TAX_TYPES.CGST_UTGST;

/**
 * State code of the user's own business, from its GSTIN. Null until the GSTIN is saved.
 */
const getBusinessStateCode = async (db, userId) => {
    const result = await db.query("SELECT gstin FROM users WHERE user_id = $1;", [userId]);
    return getGstStateCode(getStateFromGstin(result.rows[0]?.gstin));
};

/**
 * Sales: the business is the seller. The place of supply defaults to the state goods are
 * delivered to, then the customer's state. Without either it is the seller's own state for
 * services and for a customer with no address.
 */
const resolveSalesTax = (businessStateCode, customer, { chosenPlace, deliveryState, isServiceOnly } = {}) => {
    const placeOfSupply = chosenPlace
        || (isServiceOnly ? null : deliveryState)
        || getPartyStateCode(customer)
        || (isServiceOnly || !customer?.address ? businessStateCode : null);
    return { placeOfSupply, taxType: getTaxType(businessStateCode, placeOfSupply) };
};

/**
 * Purchases: the vendor is the seller, and the goods are supplied to the business's own state
 * unless another place was chosen.
 */
const resolvePurchaseTax = (businessStateCode, vendor, chosenPlace) => {
    const placeOfSupply = chosenPlace || businessStateCode;
    return { placeOfSupply, taxType: getTaxType(getPartyStateCode(vendor), placeOfSupply) };
};

const getStateName = (code) => GST_STATE_CODES[code] || null;

module.exports = {
    UTGST_STATE_CODES,
    getTaxType,
    isSameStateTax,
    getBusinessStateCode,
    resolveSalesTax,
    resolvePurchaseTax,
    getStateName
};
