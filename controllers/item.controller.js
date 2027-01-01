
const itemService = require("../services/item.service");
const sendResponse = require("../utils/apiResponse");

// 1. Create Item
const createItem = async (req, res, next) => {
    try {
        const item = await itemService.createItem(req.body, req.user.user_id);

        return sendResponse(res, 201, "Item created successfully", item);
    } catch (error) {
        next(error);
    }
};

// 2. Get All Items
const getAllItems = async (req, res, next) => {
    try {
        const items = await itemService.getAllItems(req.user.user_id);

        return sendResponse(res, 200, "Items fetched successfully", items);
    } catch (error) {
        next(error);
    }
};

// 3. Get Item By ID
const getItemById = async (req, res, next) => {
    try {
        const item = await itemService.getItemById(req.params.id, req.user.user_id);

        if (!item) {
            return sendResponse(res, 404, "Item not found");
        }

        return sendResponse(res, 200, "Item fetched successfully", item);
    } catch (error) {
        next(error);
    }
};

// 4. Update Item
const updateItem = async (req, res, next) => {
    try {
        const item = await itemService.updateItem(
            req.params.id,
            req.body,
            req.user.user_id
        );

        if (!item) {
            return sendResponse(res, 404, "Item not found");
        }

        return sendResponse(res, 200, "Item updated successfully", item);
    } catch (error) {
        next(error);
    }
};

// 5. Delete Item
const deleteItem = async (req, res, next) => {
    try {
        const item = await itemService.deleteItem(req.params.id, req.user.user_id);

        if (!item) {
            return sendResponse(res, 404, "Item not found");
        }

        return sendResponse(res, 200, "Item deactivated successfully", item);
    } catch (error) {
        next(error);
    }
};

// 6. Delete A Item That Was Never Used
const deleteItemPermanently = async (req, res, next) => {
    try {
        const deleted = await itemService.deleteItemPermanently(req.validatedParams.id, req.user.user_id);

        if (!deleted) {
            return sendResponse(res, 404, "Item not found");
        }

        return sendResponse(res, 200, "Item deleted successfully", deleted);
    } catch (error) {
        next(error);
    }
};

module.exports = {
    deleteItemPermanently,
    createItem,
    getAllItems,
    getItemById,
    updateItem,
    deleteItem
};
