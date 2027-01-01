require("dotenv").config();

const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const app = express();

const pool = require("./config/db");
const authMiddleware = require("./middlewares/auth.middleware");
const errorMiddleware = require("./middlewares/error.middleware");

const port = process.env.PORT;

// Trust reverse proxy (required on Vercel for secure cookies and rate limiting)
app.set("trust proxy", 1);

// CORS Middleware (keep above all routes)
const allowedOrigins = [
  "http://localhost:5173",
  "https://billing-management-frontend.vercel.app",
  process.env.FRONTEND_URL
    ? process.env.FRONTEND_URL.replace(/\/+$/, "")
    : null,
].filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow non-browser tools (curl/health checks) and explicitly allowed origins
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Not allowed by CORS"));
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: true,
  })
);

// Middleware
// The business profile carries a logo and a signature image, so it gets a larger limit
app.use("/api/business-profile", express.json({ limit: "1mb" }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Test Route
app.get("/", (req, res) => {
  res.send("Billing Management System API is running!");
});

// Authentication Routes (public + protected /me)
const authRoutes = require("./routes/auth.routes");
app.use("/api/auth", authRoutes);

// Existing Module Routes (all protected by authMiddleware)
const categoryRoutes = require("./routes/category.routes");
const unitRoutes = require("./routes/unit.routes");
const itemRoutes = require("./routes/item.routes");

// New Module Routes (all protected by authMiddleware)
const customerRoutes = require("./routes/customer.routes");
const vendorRoutes = require("./routes/vendor.routes");
const salesBillRoutes = require("./routes/salesBill.routes");
const salesPaymentRoutes = require("./routes/salesPayment.routes");
const purchaseBillRoutes = require("./routes/purchaseBill.routes");
const purchasePaymentRoutes = require("./routes/purchasePayment.routes");
const dashboardRoutes = require("./routes/dashboard.routes");
const gstStateRoutes = require("./routes/gstState.routes");
const creditNoteRoutes = require("./routes/creditNote.routes");
const businessProfileRoutes = require("./routes/businessProfile.routes");

app.use("/api/categories", authMiddleware, categoryRoutes);
app.use("/api/units", authMiddleware, unitRoutes);
app.use("/api/items", authMiddleware, itemRoutes);
app.use("/api/customers", authMiddleware, customerRoutes);
app.use("/api/vendors", authMiddleware, vendorRoutes);
app.use("/api/sales-bills/:billId/payments", authMiddleware, salesPaymentRoutes);
app.use("/api/sales-bills", authMiddleware, salesBillRoutes);
app.use("/api/purchase-bills/:billId/payments", authMiddleware, purchasePaymentRoutes);
app.use("/api/purchase-bills", authMiddleware, purchaseBillRoutes);
app.use("/api/dashboard", authMiddleware, dashboardRoutes);
app.use("/api/gst-states", authMiddleware, gstStateRoutes);
app.use("/api/credit-notes", authMiddleware, creditNoteRoutes);
app.use("/api/business-profile", authMiddleware, businessProfileRoutes);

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
