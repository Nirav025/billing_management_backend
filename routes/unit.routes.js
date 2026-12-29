
const express = require("express");
const router = express.Router();

const unitController = require("../controllers/unit.controller");
const validate = require("../middlewares/validate.middleware");

const {
    createUnitSchema,
    updateUnitSchema
} = require("../validations/unit.validation");

// Create Unit
router.post("/", validate(createUnitSchema), unitController.createUnit);

// Get All Units
router.get("/", unitController.getAllUnits);

// Get Unit By ID
router.get("/:id", unitController.getUnitById);

// Update Unit
router.put("/:id", validate(updateUnitSchema), unitController.updateUnit);

// Delete Unit
router.delete("/:id", unitController.deleteUnit);

module.exports = router;
