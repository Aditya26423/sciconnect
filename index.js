// server/index.js
"use strict";

const path = require("path");
const express = require("express");
const cors = require("cors");
require("dotenv").config();

const { verifyConnectivity } = require("./db");
const researchersRouter = require("./routes/researchers");
const papersRouter = require("./routes/papers");
const graphRouter = require("./routes/graph");
const metaRouter = require("./routes/meta");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// Health check — the frontend polls this on load so it can show a clean
// "database unreachable" state instead of a blank UI or console errors.
app.get("/api/health", async (req, res) => {
  const health = await verifyConnectivity();
  res.status(health.ok ? 200 : 503).json(health);
});

app.use("/api/researchers", researchersRouter);
app.use("/api/papers", papersRouter);
app.use("/api/graph", graphRouter);
app.use("/api/meta", metaRouter);

app.use(express.static(path.join(__dirname, "..", "public")));

// Centralised error handler. Connection failures (tagged in db.js) become a
// 503 with a message the frontend can show directly; everything else is a
// generic 500 so we never leak stack traces to the client.
app.use((err, req, res, next) => {
  if (err.isConnectionError) {
    console.error("Database connection error:", err.message);
    return res.status(503).json({
      error: "The database is unreachable right now. Please try again shortly.",
    });
  }
  console.error("Unhandled error:", err);
  res.status(500).json({ error: "Something went wrong on our end." });
});

app.listen(PORT, () => {
  console.log(`SciConnect listening on http://localhost:${PORT}`);
});
