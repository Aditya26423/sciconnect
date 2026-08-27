// server/routes/papers.js
"use strict";

const express = require("express");
const { runQuery } = require("../db");

const router = express.Router();

function toNumber(v) {
  if (v && typeof v === "object" && "low" in v) return v.low;
  return v;
}

// GET /api/papers/:id
router.get("/:id", async (req, res, next) => {
  try {
    const { id } = req.params;
    const records = await runQuery(
      `MATCH (p:Paper {id: $id})
       OPTIONAL MATCH (author:Researcher)-[:AUTHORED]->(p)
       OPTIONAL MATCH (p)-[:ABOUT]->(t:Topic)
       OPTIONAL MATCH (p)-[:CITES]->(cited:Paper)
       OPTIONAL MATCH (citedBy:Paper)-[:CITES]->(p)
       RETURN p,
              collect(DISTINCT {id: author.id, name: author.name}) AS authors,
              collect(DISTINCT {id: t.id, name: t.name}) AS topics,
              collect(DISTINCT {id: cited.id, title: cited.title}) AS cites,
              collect(DISTINCT {id: citedBy.id, title: citedBy.title}) AS citedBy`,
      { id }
    );

    if (records.length === 0 || !records[0].get("p")) {
      return res.status(404).json({ error: "Paper not found." });
    }

    const rec = records[0];
    const p = rec.get("p").properties;

    res.json({
      id: p.id,
      title: p.title,
      year: toNumber(p.year),
      venue: p.venue,
      abstract: p.abstract,
      authors: rec.get("authors").filter((a) => a.id),
      topics: rec.get("topics").filter((t) => t.id),
      cites: rec.get("cites").filter((c) => c.id),
      citedBy: rec.get("citedBy").filter((c) => c.id),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
