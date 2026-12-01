import express from "express";
import cors from "cors";
import pool from "./db.js";

const app = express();
app.use(cors());
app.use(express.json());

// Quick health check to verify DB connection
app.get("/api/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "connected", database: "NEO_data" });
  } catch (err) {
    console.error("DB connection error:", err.message);
    res.status(500).json({ status: "error", message: err.message });
  }
});

// Fetch tracked space objects from PostgreSQL
app.get("/api/objects", async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM space_object");
    res.json(result.rows);
  } catch (err) {
    console.error("Query error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`[OrbitGuard DBMS Server] Running on http://localhost:${PORT}`);
});