require("dotenv").config();

const express = require("express");
const cors = require("cors"); // 1. Import cors
const app = express();

const pool = require("./config/db");
const errorMiddleware = require("./middlewares/error.middleware");

const port = process.env.PORT || 5000;

// 2. CORS Middleware (keep this above all routes)


const allowedOrigins = [
  "http://localhost:5173",
  "https://billing-management-frontend.vercel.app",
];

app.use(
  cors({
    origin: allowedOrigins,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: true,
  })
);


// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Test Route
app.get("/", (req, res) => {
  res.send("Billing Management System API is running!");
});

// Existing Module Routes
const categoryRoutes = require("./routes/category.routes");
const unitRoutes = require("./routes/unit.routes");
const itemRoutes = require("./routes/item.routes");

// New Module Routes
const customerRoutes = require("./routes/customer.routes");
const vendorRoutes = require("./routes/vendor.routes");
const salesBillRoutes = require("./routes/salesBill.routes");
const salesPaymentRoutes = require("./routes/salesPayment.routes");
const purchaseBillRoutes = require("./routes/purchaseBill.routes");
const purchasePaymentRoutes = require("./routes/purchasePayment.routes");
const dashboardRoutes = require("./routes/dashboard.routes");

app.use("/api/categories", categoryRoutes);
app.use("/api/units", unitRoutes);
app.use("/api/items", itemRoutes);
app.use("/api/customers", customerRoutes);
app.use("/api/vendors", vendorRoutes);
app.use("/api/sales-bills/:billId/payments", salesPaymentRoutes);
app.use("/api/sales-bills", salesBillRoutes);
app.use("/api/purchase-bills/:billId/payments", purchasePaymentRoutes);
app.use("/api/purchase-bills", purchaseBillRoutes);
app.use("/api/dashboard", dashboardRoutes);

// Global Error Middleware (always after routes)
app.use(errorMiddleware);

// Start Server
const startServer = async () => {
  try {
    await pool.query("SELECT 1");
    console.log("Database connected successfully!");

    app.listen(port, () => {
      console.log(`Server live on http://localhost:${port}`);
    });
  } catch (error) {
    console.error("Database connection failed:", error.message);
    process.exit(1);
  }
};

startServer();
