// server/routes/researchers.js
"use strict";

const express = require("express");
const { runQuery } = require("../db");

const router = express.Router();

function toNumber(v) {
  if (v && typeof v === "object" && "low" in v) return v.low;
  return v;
}

// GET /api/researchers?search=&topicId=&institutionId=
// Simple filtered list, used to populate the sidebar / search box.
router.get("/", async (req, res, next) => {
  try {
    const { search = "", topicId = "", institutionId = "" } = req.query;

    const records = await runQuery(
      `MATCH (r:Researcher)-[:WORKS_AT]->(i:Institution)
       WHERE ($search = "" OR toLower(r.name) CONTAINS toLower($search))
         AND ($institutionId = "" OR i.id = $institutionId)
         AND (
           $topicId = "" OR EXISTS {
             MATCH (r)-[:AUTHORED]->(:Paper)-[:ABOUT]->(t:Topic {id: $topicId})
           }
         )
       RETURN r.id AS id, r.name AS name, r.hIndex AS hIndex,
              r.joinYear AS joinYear, i.name AS institution, i.id AS institutionId
       ORDER BY r.hIndex DESC
       LIMIT 200`,
      { search, topicId, institutionId }
    );

    const researchers = records.map((rec) => ({
      id: rec.get("id"),
      name: rec.get("name"),
      hIndex: toNumber(rec.get("hIndex")),
      joinYear: toNumber(rec.get("joinYear")),
      institution: rec.get("institution"),
      institutionId: rec.get("institutionId"),
    }));

    res.json({ researchers });
  } catch (err) {
    next(err);
  }
});

// GET /api/researchers/:id
// Full detail card: institution, topics worked on, papers, advisor,
// advisees, and collaborator count — enough to render the catalog-card panel.
router.get("/:id", async (req, res, next) => {
  try {
    const { id } = req.params;

    const records = await runQuery(
      `MATCH (r:Researcher {id: $id})
       OPTIONAL MATCH (r)-[:WORKS_AT]->(inst:Institution)
       OPTIONAL MATCH (r)-[:AUTHORED]->(p:Paper)
       OPTIONAL MATCH (p)-[:ABOUT]->(t:Topic)
       OPTIONAL MATCH (advisor:Researcher)-[:ADVISED]->(r)
       OPTIONAL MATCH (r)-[:ADVISED]->(advisee:Researcher)
       OPTIONAL MATCH (r)-[:COLLABORATES_WITH]-(collab:Researcher)
       RETURN r,
              inst.name AS institution, inst.id AS institutionId,
              collect(DISTINCT {id: p.id, title: p.title, year: p.year, venue: p.venue}) AS papers,
              collect(DISTINCT {id: t.id, name: t.name}) AS topics,
              advisor.id AS advisorId, advisor.name AS advisorName,
              collect(DISTINCT {id: advisee.id, name: advisee.name}) AS advisees,
              count(DISTINCT collab) AS collaboratorCount`,
      { id }
    );

    if (records.length === 0 || !records[0].get("r")) {
      return res.status(404).json({ error: "Researcher not found." });
    }

    const rec = records[0];
    const r = rec.get("r").properties;

    res.json({
      id: r.id,
      name: r.name,
      hIndex: toNumber(r.hIndex),
      joinYear: toNumber(r.joinYear),
      bio: r.bio,
      institution: rec.get("institution"),
      institutionId: rec.get("institutionId"),
      papers: rec
        .get("papers")
        .filter((p) => p.id)
        .map((p) => ({ ...p, year: toNumber(p.year) }))
        .sort((a, b) => b.year - a.year),
      topics: rec.get("topics").filter((t) => t.id),
      advisor: rec.get("advisorId")
        ? { id: rec.get("advisorId"), name: rec.get("advisorName") }
        : null,
      advisees: rec.get("advisees").filter((a) => a.id),
      collaboratorCount: toNumber(rec.get("collaboratorCount")),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
