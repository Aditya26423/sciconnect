// server/routes/meta.js
"use strict";

const express = require("express");
const { runQuery } = require("../db");

const router = express.Router();

router.get("/topics", async (req, res, next) => {
  try {
    const records = await runQuery(
      `MATCH (t:Topic)
       OPTIONAL MATCH (t)<-[:ABOUT]-(p:Paper)
       RETURN t.id AS id, t.name AS name, count(DISTINCT p) AS paperCount
       ORDER BY t.name`,
      {}
    );
    res.json({
      topics: records.map((rec) => ({
        id: rec.get("id"),
        name: rec.get("name"),
        paperCount: rec.get("paperCount").low ?? rec.get("paperCount"),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get("/institutions", async (req, res, next) => {
  try {
    const records = await runQuery(
      `MATCH (i:Institution)
       OPTIONAL MATCH (i)<-[:WORKS_AT]-(r:Researcher)
       RETURN i.id AS id, i.name AS name, i.country AS country, count(DISTINCT r) AS researcherCount
       ORDER BY i.name`,
      {}
    );
    res.json({
      institutions: records.map((rec) => ({
        id: rec.get("id"),
        name: rec.get("name"),
        country: rec.get("country"),
        researcherCount: rec.get("researcherCount").low ?? rec.get("researcherCount"),
      })),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
