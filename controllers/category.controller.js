
const categoryService = require("../services/category.service");
const sendResponse = require("../utils/apiResponse");

// 1. Create Category
const createCategory = async (req, res, next) => {
    try {
        const category = await categoryService.createCategory(req.body, req.user.user_id);

        return sendResponse(
            res,
            201,
            "Category created successfully",
            category
        );
    } catch (error) {
        next(error);
    }
};

// 2. Get All Categories
const getAllCategories = async (req, res, next) => {
    try {
        const categories = await categoryService.getAllCategories(req.user.user_id);

        return sendResponse(
            res,
            200,
            "Categories fetched successfully",
            categories
        );
    } catch (error) {
        next(error);
    }
};

// 3. Get Category By ID
const getCategoryById = async (req, res, next) => {
    try {
        const category = await categoryService.getCategoryById(
            req.params.id,
            req.user.user_id
        );

        if (!category) {
            return sendResponse(res, 404, "Category not found");
        }

        return sendResponse(
            res,
            200,
            "Category fetched successfully",
            category
        );
    } catch (error) {
        next(error);
    }
};

// 4. Update Category
const updateCategory = async (req, res, next) => {
    try {
        const category = await categoryService.updateCategory(
            req.params.id,
            req.body,
            req.user.user_id
        );

        if (!category) {
            return sendResponse(res, 404, "Category not found");
        }

        return sendResponse(
            res,
            200,
            "Category updated successfully",
            category
        );
    } catch (error) {
        next(error);
    }
};

// 5. Delete Category (Soft Delete)
const deleteCategory = async (req, res, next) => {
    try {
        const category = await categoryService.deleteCategory(
            req.params.id,
            req.user.user_id
        );

        if (!category) {
            return sendResponse(res, 404, "Category not found");
        }

        return sendResponse(
            res,
            200,
            "Category deactivated successfully",
            category
        );
    } catch (error) {
        next(error);
    }
};

// 6. Delete A Category That Was Never Used
const deleteCategoryPermanently = async (req, res, next) => {
    try {
        const deleted = await categoryService.deleteCategoryPermanently(req.validatedParams.id, req.user.user_id);

        if (!deleted) {
            return sendResponse(res, 404, "Category not found");
        }

        return sendResponse(res, 200, "Category deleted successfully", deleted);
    } catch (error) {
        next(error);
    }
};

module.exports = {
    deleteCategoryPermanently,
    createCategory,
    getAllCategories,
    getCategoryById,
    updateCategory,
    deleteCategory
};
