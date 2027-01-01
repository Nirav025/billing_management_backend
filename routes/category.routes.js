const express = require("express");
const router = express.Router();

const categoryController = require("../controllers/category.controller");
const validate = require("../middlewares/validate.middleware");
const { idParamSchema } = require("../utils/validationHelpers");

const {
    createCategorySchema,
    updateCategorySchema
} = require("../validations/category.validation");

// 1. Create Category
router.post(
    "/",
    validate(createCategorySchema),
    categoryController.createCategory
);

// 2. Get All Categories
router.get(
    "/",
    categoryController.getAllCategories
);

// 3. Get Category By ID
router.get(
    "/:id",
    categoryController.getCategoryById
);

// 4. Update Category
router.put(
    "/:id",
    validate(updateCategorySchema),
    categoryController.updateCategory
);

// 5. Delete Category (Soft Delete)
router.delete(
    "/:id",
    categoryController.deleteCategory
);

// Delete A Category That Was Never Used
router.delete(
    "/:id/permanent",
    validate.params(idParamSchema("id", "Category ID")),
    categoryController.deleteCategoryPermanently
);

module.exports = router;
