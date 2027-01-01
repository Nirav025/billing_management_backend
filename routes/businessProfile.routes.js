const express = require("express");
const router = express.Router();

const businessProfileController = require("../controllers/businessProfile.controller");
const validate = require("../middlewares/validate.middleware");
const { businessProfileSchema } = require("../validations/businessProfile.validation");

// 1. Get Business Profile
router.get("/", businessProfileController.getBusinessProfile);

// 2. Update Business Profile
router.put("/", validate(businessProfileSchema), businessProfileController.updateBusinessProfile);

module.exports = router;
