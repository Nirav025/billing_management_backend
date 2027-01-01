const express = require("express");
const router = express.Router();

const vendorController = require("../controllers/vendor.controller");
const validate = require("../middlewares/validate.middleware");

const {
    createVendorSchema,
    updateVendorSchema,
    updateVendorStatusSchema,
    vendorIdParamSchema,
    listVendorQuerySchema
} = require("../validations/vendor.validation");

// 1. Create Vendor
router.post(
    "/",
    validate(createVendorSchema),
    vendorController.createVendor
);

// 2. Get All Vendors
router.get(
    "/",
    validate.query(listVendorQuerySchema),
    vendorController.getAllVendors
);

// 3. Get Vendor By ID
router.get(
    "/:id",
    validate.params(vendorIdParamSchema),
    vendorController.getVendorById
);

// 4. Update Vendor
router.put(
    "/:id",
    validate.params(vendorIdParamSchema),
    validate(updateVendorSchema),
    vendorController.updateVendor
);

// 5. Activate / Deactivate Vendor
router.patch(
    "/:id/status",
    validate.params(vendorIdParamSchema),
    validate(updateVendorStatusSchema),
    vendorController.updateVendorStatus
);

// Delete A Vendor That Was Never Used
router.delete(
    "/:id/permanent",
    validate.params(vendorIdParamSchema),
    vendorController.deleteVendorPermanently
);

module.exports = router;
