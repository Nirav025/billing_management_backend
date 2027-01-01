// GST rates offered on new bills and items, lowest first
const getGstRates = async (db) => {
    const result = await db.query("SELECT rate FROM gst_rates WHERE is_active ORDER BY rate;");
    return result.rows.map((row) => Number(row.rate));
};

module.exports = { getGstRates };
