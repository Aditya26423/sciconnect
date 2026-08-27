# SciConnect — An Academic Collaboration & Citation Atlas

SciConnect is a small web app for exploring a research community as a graph:
who has co-authored with whom, who advised whom, which papers cite which,
and who a researcher *should* probably be talking to but hasn't yet. It's
built on **CognoDB** (openCypher over Bolt) via the standard `neo4j-driver`
package, with an Express API and a vanilla JS + D3 frontend.

> The dataset is entirely fictional — generated names, institutions, and
> paper titles — so the app can be seeded and demoed without depending on
> any real person's data.

## Contents

- [Why a graph database?](#why-a-graph-database)
- [Data model](#data-model)
- [Setup](#setup)
- [Running the app](#running-the-app)
- [The main queries, explained](#the-main-queries-explained)
- [Project structure](#project-structure)
- [Screenshots](#screenshots)

## Why a graph database?

The questions this app answers are all about *reachability and connection
shape*, not row lookups:

- "What's the shortest chain of co-authorships connecting Researcher A to
  Researcher B?" — an unbounded-depth path search. In Postgres this is a
  recursive CTE that has to guess a maximum depth up front, re-scan a
  co-authorship bridge table at every level, and manually deduplicate
  visited nodes to avoid infinite loops on cycles. In Cypher it's
  `shortestPath((a)-[:COLLABORATES_WITH*..8]-(b))` — one line, and cycle-safe
  by construction.
- "Who is this person's full academic lineage — their advisor's advisor's
  advisor, and everyone *they've* advised, arbitrarily deep?" — the same
  unbounded-depth problem in the other direction, needed on almost every
  researcher page. A relational version means either a fixed number of
  self-joins (wrong the moment a lineage is one generation deeper) or a
  recursive CTE per direction, per request.
- "Suggest a collaborator: someone who shares a research topic with me,
  works somewhere else, and I've never actually published with." This
  mixes a variable-width "reach through shared topics" traversal with a
  *negative* structural condition (no existing collaboration edge). The
  Cypher pattern reads like the sentence above; the SQL equivalent is a
  multi-way join across `authorship` and `paper_topic` bridge tables plus a
  correlated `NOT EXISTS` subquery — correct, but nobody would call it
  legible.

None of this is contrived — it's the actual shape of "which of my papers
led here" questions researchers ask, and it's exactly the case graph
databases are for: the *relationships*, not the records, are where the
interesting structure lives.

## Data model

```
 (Institution) <--[:WORKS_AT]-- (Researcher) --[:AUTHORED]--> (Paper) --[:ABOUT]--> (Topic)
                                      |  ^                        |
                                      |  |                        |
                              [:ADVISED]  [:ADVISED]        [:CITES] (Paper -> Paper)
                                      |  |
                                      v  |
                                 (Researcher)

                    (Researcher) --[:COLLABORATES_WITH {weight}]-- (Researcher)
                                  (derived/materialized at seed time)
```

**Nodes**

| Label | Key properties |
|---|---|
| `Researcher` | `id`, `name`, `hIndex`, `joinYear`, `bio`, `generation` |
| `Paper` | `id`, `title`, `year`, `venue`, `abstract` |
| `Topic` | `id`, `name` |
| `Institution` | `id`, `name`, `country` |

**Relationships**

| Type | Direction | Notes |
|---|---|---|
| `AUTHORED` | `Researcher → Paper` | many-to-many |
| `ABOUT` | `Paper → Topic` | 1-2 topics per paper |
| `CITES` | `Paper → Paper` | only points to strictly earlier papers |
| `WORKS_AT` | `Researcher → Institution` | |
| `ADVISED` | `Researcher → Researcher` | forms lineage trees, 1-4 generations deep |
| `COLLABORATES_WITH` | `Researcher ↔ Researcher`, `{weight}` | **derived**: materialized once at seed time from co-authorship, so path-finding and the main graph view don't have to re-traverse through `Paper` nodes on every request |

## Setup

### 1. Create a CognoDB Cloud instance

1. Sign up at [console.cognodb.com/signup](https://console.cognodb.com/signup) (no credit card needed for the free tier).
2. Create a free **c0** instance and pick a region — it provisions in under a minute.
3. Copy the connection URI (`bolt+s://<instance-id>.databases.cognodb.cloud`) and the generated password for the `cognodb` user. **The password is shown once** — save it now.

### 2. Configure the app

```bash
git clone <this-repo-url>
cd sciconnect
npm install
cp .env.example .env
```

Edit `.env`:

```
COGNODB_URI=bolt+s://<your-instance-id>.databases.cognodb.cloud
COGNODB_USER=cognodb
COGNODB_PASSWORD=<your-generated-password>
PORT=3000
```

`.env` is git-ignored — credentials never touch the repository.

### 3. Seed the graph

```bash
npm run seed
```

This clears any existing data, creates uniqueness constraints, and loads
~12 institutions, 16 topics, 40 researchers, 90 papers, and the
relationships between them (a few hundred nodes/relationships total — well
inside the free tier's limits). Every write uses `UNWIND` + query
parameters; nothing is string-concatenated into Cypher.

## Running the app

```bash
npm start
```

Then open `http://localhost:3000`. If the database is unreachable (wrong
credentials, instance paused, network issue), the app shows a banner and a
retry button instead of a blank screen or console errors — it doesn't
assume the database is always up.

### Deploying

Any Node-friendly free host works (Render, Railway, Fly.io, a small VM,
etc.) — set the same three `COGNODB_*` environment variables there and
deploy `npm start` as the run command. No build step is required; the
frontend is static files served by Express.

## The main queries, explained

All queries live in [`server/routes/graph.js`](server/routes/graph.js) and
[`server/routes/researchers.js`](server/routes/researchers.js); this is the
short version of what each does and why it's written the way it is.

**Shortest collaboration path** (`GET /api/graph/path`) — a 2+ hop,
unbounded-depth traversal:

```cypher
MATCH (a:Researcher {id: $fromId}), (b:Researcher {id: $toId})
OPTIONAL MATCH path = shortestPath((a)-[:COLLABORATES_WITH*..8]-(b))
RETURN [n IN nodes(path) | {id: n.id, name: n.name}] AS pathNodes, length(path) AS hops
```

**Advisor lineage** (`GET /api/graph/lineage/:id`) — two variable-length
traversals (ancestors and descendants) that would each be a recursive CTE
in SQL:

```cypher
MATCH (target:Researcher {id: $id})
OPTIONAL MATCH ancestorPath = (ancestor:Researcher)-[:ADVISED*1..6]->(target)
OPTIONAL MATCH descendantPath = (target)-[:ADVISED*1..6]->(descendant:Researcher)
RETURN ...
```

**Collaborator recommendation** (`GET /api/graph/recommend/:id`) — the
query called out above as awkward in SQL: a shared-topic reach combined
with a negative existence check, in one pattern:

```cypher
MATCH (target:Researcher {id: $id})-[:AUTHORED]->(:Paper)-[:ABOUT]->(topic:Topic)
WITH target, collect(DISTINCT topic) AS targetTopics
MATCH (candidate:Researcher)-[:AUTHORED]->(:Paper)-[:ABOUT]->(sharedTopic:Topic)
WHERE candidate <> target
  AND sharedTopic IN targetTopics
  AND NOT (candidate)-[:COLLABORATES_WITH]-(target)
WITH target, candidate, count(DISTINCT sharedTopic) AS sharedTopicCount
RETURN candidate, sharedTopicCount
ORDER BY sharedTopicCount DESC LIMIT 8
```

**Citation reach** (`GET /api/graph/citations/:paperId?hops=N`) — every
paper reachable within N citation hops, grouped by distance:

```cypher
MATCH (origin:Paper {id: $paperId})
OPTIONAL MATCH path = (origin)-[:CITES*1..2]->(reached:Paper)
RETURN reached, length(path) AS distance
```

> **Note on parameters and hop bounds:** Cypher doesn't allow a bind
> parameter inside a variable-length relationship's hop count (`*1..$n` is
> a parse error) — the bound must be a literal. `paperId`, the only
> untrusted input in that query, is fully parameterised; `hops` is coerced
> to an integer and clamped to `1–4` in `graph.js` *before* it's used to
> pick one of four literal query strings, so nothing user-supplied is ever
> concatenated as text into the query.

All other filters (search text, topic id, institution id, from/to
researcher ids) are passed as bound parameters via the official driver —
see `server/db.js`'s `runQuery` helper, which every route goes through.

## Project structure

```
sciconnect/
├── server/
│   ├── db.js               # driver setup, connectivity check, parameterised query helper
│   ├── index.js             # Express app, static file serving, error handling
│   └── routes/
│       ├── researchers.js   # list + detail
│       ├── papers.js        # paper detail (authors, topics, citations)
│       ├── graph.js         # network view, lineage, shortest path, recommend, citation reach
│       └── meta.js          # topics/institutions for filter dropdowns
├── scripts/
│   ├── seedData.js          # deterministic fictional dataset generator
│   └── seed.js               # loads the dataset into CognoDB
├── public/
│   ├── index.html
│   ├── styles.css
│   └── app.js                # D3 force graph + catalog-card UI
├── .env.example
└── package.json
```

## Screenshots

_Add screenshots of the running app here after seeding your instance:
the main collaboration graph, a researcher's catalog card, the advisor
lineage view, and the paper citation modal._
