
const express = require("express");
const router = express.Router();

const itemController = require("../controllers/item.controller");
const validate = require("../middlewares/validate.middleware");
const { idParamSchema } = require("../utils/validationHelpers");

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

// Delete A Item That Was Never Used
router.delete(
    "/:id/permanent",
    validate.params(idParamSchema("id", "Item ID")),
    itemController.deleteItemPermanently
);

module.exports = router;
