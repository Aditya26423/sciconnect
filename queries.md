# Cypher query reference

Quick reference for every Cypher statement the app runs. See the README's
["The main queries, explained"](../README.md#the-main-queries-explained)
section for the rationale behind the four highlighted ones. Source of truth
is always the route files linked below — this is a copy for quick scanning.

| Query | Where | Hops |
|---|---|---|
| Filtered researcher list | [`server/routes/researchers.js`](../server/routes/researchers.js) | 1-2 |
| Researcher detail card | [`server/routes/researchers.js`](../server/routes/researchers.js) | 1-2 |
| Paper detail (authors, topics, citations) | [`server/routes/papers.js`](../server/routes/papers.js) | 1 |
| Whole-network view | [`server/routes/graph.js`](../server/routes/graph.js) | 1 |
| **Advisor lineage (ancestors + descendants)** | [`server/routes/graph.js`](../server/routes/graph.js) | variable, up to 6 |
| **Shortest collaboration path** | [`server/routes/graph.js`](../server/routes/graph.js) | variable, up to 8 |
| **Collaborator recommendation** | [`server/routes/graph.js`](../server/routes/graph.js) | 2, + a negative existence check |
| **Citation reach** | [`server/routes/graph.js`](../server/routes/graph.js) | variable, 1-4 |
| Topic / institution counts (filters) | [`server/routes/meta.js`](../server/routes/meta.js) | 1 |

Bold rows are the ones called out in the README as demonstrating
multi-hop traversal and/or patterns a relational schema handles awkwardly.

All parameters (`$id`, `$fromId`, `$toId`, `$search`, `$topicId`,
`$institutionId`, `$paperId`) are bound via the Neo4j driver's parameter
map — see `runQuery()` in [`server/db.js`](../server/db.js), which every
route calls through. The one exception is the citation-reach hop count,
which Cypher requires as a literal inside `*1..N`; it is validated and
clamped to the integer range `1-4` in code before being used — see the
comment in `graph.js` for details.
