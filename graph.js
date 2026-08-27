// server/routes/graph.js
//
// This file holds the queries the README's "main queries explained" section
// walks through. Each one is annotated with why it's a natural fit for a
// graph model.
"use strict";

const express = require("express");
const { runQuery } = require("../db");

const router = express.Router();

function toNumber(v) {
  if (v && typeof v === "object" && "low" in v) return v.low;
  return v;
}

// GET /api/graph/network
// Whole-network view for the main canvas: every researcher as a node,
// every COLLABORATES_WITH edge (derived at seed time) as a link. This is
// the "single hop" view the app opens on.
router.get("/network", async (req, res, next) => {
  try {
    const records = await runQuery(
      `MATCH (r:Researcher)-[:WORKS_AT]->(i:Institution)
       OPTIONAL MATCH (r)-[c:COLLABORATES_WITH]-(other:Researcher)
       RETURN r.id AS id, r.name AS name, r.hIndex AS hIndex,
              i.id AS institutionId, i.name AS institution,
              collect(DISTINCT {target: other.id, weight: c.weight}) AS links`,
      {}
    );

    const nodes = [];
    const edgeSet = new Map();

    records.forEach((rec) => {
      nodes.push({
        id: rec.get("id"),
        name: rec.get("name"),
        hIndex: toNumber(rec.get("hIndex")),
        institutionId: rec.get("institutionId"),
        institution: rec.get("institution"),
      });
      rec.get("links").forEach((link) => {
        if (!link.target) return;
        const key = [rec.get("id"), link.target].sort().join("::");
        if (!edgeSet.has(key)) {
          const [source, target] = key.split("::");
          edgeSet.set(key, { source, target, weight: toNumber(link.weight) });
        }
      });
    });

    res.json({ nodes, edges: [...edgeSet.values()] });
  } catch (err) {
    next(err);
  }
});

// GET /api/graph/lineage/:id
// Multi-hop (2+) traversal: the full academic ancestry (advisors of
// advisors, arbitrarily deep) AND the full descent tree (all students,
// students' students, ...) for one researcher, via variable-length paths.
// In SQL this needs a recursive CTE per direction; here it's two patterns.
router.get("/lineage/:id", async (req, res, next) => {
  try {
    const { id } = req.params;
    const records = await runQuery(
      `MATCH (target:Researcher {id: $id})
       OPTIONAL MATCH ancestorPath = (ancestor:Researcher)-[:ADVISED*1..6]->(target)
       WITH target, collect(DISTINCT ancestor) AS ancestors,
            collect(ancestorPath) AS ancestorPaths
       OPTIONAL MATCH descendantPath = (target)-[:ADVISED*1..6]->(descendant:Researcher)
       RETURN target,
              [a IN ancestors | {id: a.id, name: a.name}] AS ancestors,
              [p IN ancestorPaths | [n IN nodes(p) | n.id]] AS ancestorChains,
              collect(DISTINCT {id: descendant.id, name: descendant.name}) AS descendants,
              collect(DISTINCT [n IN nodes(descendantPath) | n.id]) AS descendantChains`,
      { id }
    );

    if (records.length === 0 || !records[0].get("target")) {
      return res.status(404).json({ error: "Researcher not found." });
    }

    const rec = records[0];
    res.json({
      target: { id, name: rec.get("target").properties.name },
      ancestors: rec.get("ancestors"),
      ancestorChains: rec.get("ancestorChains").filter((c) => c.length),
      descendants: rec.get("descendants").filter((d) => d.id),
      descendantChains: rec
        .get("descendantChains")
        .filter((c) => c.length > 1),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/graph/path?fromId=&toId=
// Shortest collaboration path between two researchers — the "Erdos number"
// style query. `shortestPath` with an unbounded/variable hop count is a
// single readable pattern here; the relational equivalent is a recursive
// self-join with no fixed depth, which most SQL engines handle poorly and
// several don't support cleanly at all.
router.get("/path", async (req, res, next) => {
  try {
    const { fromId = "", toId = "" } = req.query;
    if (!fromId || !toId) {
      return res.status(400).json({ error: "fromId and toId are required." });
    }

    const records = await runQuery(
      `MATCH (a:Researcher {id: $fromId}), (b:Researcher {id: $toId})
       OPTIONAL MATCH path = shortestPath((a)-[:COLLABORATES_WITH*..8]-(b))
       RETURN a.name AS fromName, b.name AS toName,
              [n IN nodes(path) | {id: n.id, name: n.name}] AS pathNodes,
              length(path) AS hops`,
      { fromId, toId }
    );

    if (records.length === 0) {
      return res.status(404).json({ error: "One or both researchers not found." });
    }

    const rec = records[0];
    const pathNodes = rec.get("pathNodes") || [];

    res.json({
      from: { id: fromId, name: rec.get("fromName") },
      to: { id: toId, name: rec.get("toName") },
      connected: pathNodes.length > 0,
      hops: pathNodes.length ? toNumber(rec.get("hops")) : null,
      path: pathNodes,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/graph/recommend/:id
// Suggest potential collaborators: researchers who share a topic (via their
// papers) with the target, are NOT already direct collaborators, ranked by
// how many topics they share. This is the query a relational schema finds
// genuinely awkward: it combines a variable "reach through shared topics"
// pattern with a negative existence check ("no direct collaboration edge")
// in one statement. In SQL this becomes a multi-way self-join across an
// authorship bridge table plus a correlated NOT EXISTS subquery — workable,
// but far less legible than the pattern match below.
router.get("/recommend/:id", async (req, res, next) => {
  try {
    const { id } = req.params;
    const records = await runQuery(
      `MATCH (target:Researcher {id: $id})-[:AUTHORED]->(:Paper)-[:ABOUT]->(topic:Topic)
       WITH target, collect(DISTINCT topic) AS targetTopics
       MATCH (candidate:Researcher)-[:AUTHORED]->(:Paper)-[:ABOUT]->(sharedTopic:Topic)
       WHERE candidate <> target
         AND sharedTopic IN targetTopics
         AND NOT (candidate)-[:COLLABORATES_WITH]-(target)
       WITH target, candidate, count(DISTINCT sharedTopic) AS sharedTopicCount
       OPTIONAL MATCH (candidate)-[:WORKS_AT]->(inst:Institution)
       RETURN candidate.id AS id, candidate.name AS name, candidate.hIndex AS hIndex,
              inst.name AS institution, sharedTopicCount
       ORDER BY sharedTopicCount DESC, candidate.hIndex DESC
       LIMIT 8`,
      { id }
    );

    res.json({
      recommendations: records.map((rec) => ({
        id: rec.get("id"),
        name: rec.get("name"),
        hIndex: toNumber(rec.get("hIndex")),
        institution: rec.get("institution"),
        sharedTopicCount: toNumber(rec.get("sharedTopicCount")),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/graph/citations/:paperId?hops=2
// Citation reach: every paper within N citation-hops of the given paper
// (papers it cites, papers those cite, ...), grouped by distance. A clean
// variable-length traversal; in SQL this is another recursive CTE with
// manual depth bookkeeping.
router.get("/citations/:paperId", async (req, res, next) => {
  try {
    const { paperId } = req.params;
    // Cypher does not allow a parameter inside a variable-length path's hop
    // bound (`*1..$n` is a syntax error in openCypher/Bolt) — the bound has
    // to be a literal. `paperId`, the only untrusted string here, is still
    // fully parameterised below. `hops` is coerced to an integer and clamped
    // to 1-4 first, so only one of four fixed literals can ever reach the
    // query string; nothing user-supplied is concatenated as text.
    const hops = Math.min(Math.max(parseInt(req.query.hops, 10) || 2, 1), 4);

    const records = await runQuery(
      `MATCH (origin:Paper {id: $paperId})
       OPTIONAL MATCH path = (origin)-[:CITES*1..${hops}]->(reached:Paper)
       RETURN origin.title AS originTitle,
              collect(DISTINCT {
                id: reached.id, title: reached.title, year: reached.year,
                distance: length(path)
              }) AS reached`,
      { paperId }
    );

    if (records.length === 0 || !records[0].get("originTitle")) {
      return res.status(404).json({ error: "Paper not found." });
    }

    const rec = records[0];
    res.json({
      origin: { id: paperId, title: rec.get("originTitle") },
      hops,
      reached: rec
        .get("reached")
        .filter((r) => r.id)
        .map((r) => ({ ...r, year: toNumber(r.year), distance: toNumber(r.distance) }))
        .sort((a, b) => a.distance - b.distance),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
