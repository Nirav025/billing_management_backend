
const express = require("express");
const router = express.Router();

const itemController = require("../controllers/item.controller");
const validate = require("../middlewares/validate.middleware");

const {
    createItemSchema,
    updateItemSchema
} = require("../validations/item.validation");

// Create Item
router.post("/", validate(createItemSchema), itemController.createItem);

// Get All Items
router.get("/", itemController.getAllItems);

// Get Item By ID
router.get("/:id", itemController.getItemById);

// Update Item
router.put("/:id", validate(updateItemSchema), itemController.updateItem);

// Delete Item
router.delete("/:id", itemController.deleteItem);

module.exports = router;
