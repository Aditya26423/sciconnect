// scripts/seed.js
//
// Loads the fictional dataset from seedData.js into CognoDB. Every write
// uses UNWIND + parameters — no string-concatenated Cypher anywhere.
"use strict";

const { getDriver, verifyConnectivity, closeDriver } = require("../server/db");
const { generate } = require("./seedData");

async function run() {
  console.log("Checking connection to CognoDB...");
  const health = await verifyConnectivity();
  if (!health.ok) {
    console.error(`\nCould not reach CognoDB: ${health.error}`);
    console.error(
      "Check that .env has COGNODB_URI / COGNODB_USER / COGNODB_PASSWORD set correctly, and that your instance is running.\n"
    );
    process.exit(1);
  }
  console.log("Connected. Generating dataset...");

  const { institutions, topics, researchers, papers, citations } = generate();

  const driver = getDriver();
  const session = driver.session();

  try {
    console.log("Clearing existing data...");
    await session.run("MATCH (n) DETACH DELETE n");

    console.log("Creating uniqueness constraints...");
    await session.run(
      "CREATE CONSTRAINT researcher_id IF NOT EXISTS FOR (r:Researcher) REQUIRE r.id IS UNIQUE"
    );
    await session.run(
      "CREATE CONSTRAINT paper_id IF NOT EXISTS FOR (p:Paper) REQUIRE p.id IS UNIQUE"
    );
    await session.run(
      "CREATE CONSTRAINT topic_id IF NOT EXISTS FOR (t:Topic) REQUIRE t.id IS UNIQUE"
    );
    await session.run(
      "CREATE CONSTRAINT institution_id IF NOT EXISTS FOR (i:Institution) REQUIRE i.id IS UNIQUE"
    );

    console.log(`Loading ${institutions.length} institutions...`);
    await session.run(
      `UNWIND $rows AS row
       CREATE (i:Institution {id: row.id, name: row.name, country: row.country})`,
      { rows: institutions }
    );

    console.log(`Loading ${topics.length} topics...`);
    await session.run(
      `UNWIND $rows AS row
       CREATE (t:Topic {id: row.id, name: row.name})`,
      { rows: topics }
    );

    console.log(`Loading ${researchers.length} researchers...`);
    await session.run(
      `UNWIND $rows AS row
       CREATE (r:Researcher {
         id: row.id, name: row.name, hIndex: row.hIndex,
         joinYear: row.joinYear, bio: row.bio, generation: row.generation
       })`,
      { rows: researchers }
    );

    console.log("Linking researchers to institutions (WORKS_AT)...");
    await session.run(
      `UNWIND $rows AS row
       MATCH (r:Researcher {id: row.id}), (i:Institution {id: row.institutionId})
       CREATE (r)-[:WORKS_AT]->(i)`,
      { rows: researchers }
    );

    console.log("Linking advisor relationships (ADVISED)...");
    const advisedRows = researchers.filter((r) => r.advisorId);
    await session.run(
      `UNWIND $rows AS row
       MATCH (advisor:Researcher {id: row.advisorId}), (student:Researcher {id: row.id})
       CREATE (advisor)-[:ADVISED]->(student)`,
      { rows: advisedRows }
    );

    console.log(`Loading ${papers.length} papers...`);
    await session.run(
      `UNWIND $rows AS row
       CREATE (p:Paper {
         id: row.id, title: row.title, year: row.year,
         venue: row.venue, abstract: row.abstract
       })`,
      { rows: papers }
    );

    console.log("Linking papers to topics (ABOUT)...");
    const paperTopicRows = papers.flatMap((p) =>
      p.topicIds.map((topicId) => ({ paperId: p.id, topicId }))
    );
    await session.run(
      `UNWIND $rows AS row
       MATCH (p:Paper {id: row.paperId}), (t:Topic {id: row.topicId})
       CREATE (p)-[:ABOUT]->(t)`,
      { rows: paperTopicRows }
    );

    console.log("Linking researchers to papers (AUTHORED)...");
    const authorRows = papers.flatMap((p) =>
      p.authorIds.map((researcherId) => ({ paperId: p.id, researcherId }))
    );
    await session.run(
      `UNWIND $rows AS row
       MATCH (r:Researcher {id: row.researcherId}), (p:Paper {id: row.paperId})
       CREATE (r)-[:AUTHORED]->(p)`,
      { rows: authorRows }
    );

    console.log(`Loading ${citations.length} citations (CITES)...`);
    await session.run(
      `UNWIND $rows AS row
       MATCH (from:Paper {id: row.from}), (to:Paper {id: row.to})
       CREATE (from)-[:CITES]->(to)`,
      { rows: citations }
    );

    console.log(
      "Materializing COLLABORATES_WITH between co-authors (derived, weighted)..."
    );
    // Derived/materialized relationship: two researchers who co-authored at
    // least one paper together get a single weighted edge. This keeps the
    // "who has worked with whom" queries (shortest path, main graph view)
    // fast, instead of re-deriving them through Paper nodes on every request.
    await session.run(
      `MATCH (a:Researcher)-[:AUTHORED]->(p:Paper)<-[:AUTHORED]-(b:Researcher)
       WHERE a.id < b.id
       WITH a, b, count(p) AS paperCount
       CREATE (a)-[:COLLABORATES_WITH {weight: paperCount}]->(b)`
    );

    const countResult = await session.run(
      `MATCH (n) WITH count(n) AS nodes
       MATCH ()-[r]->() RETURN nodes, count(r) AS rels`
    );
    const { nodes, rels } = countResult.records[0].toObject();
    console.log(
      `\nDone. Loaded ${nodes.low ?? nodes} nodes and ${rels.low ?? rels} relationships.`
    );
  } finally {
    await session.close();
    await closeDriver();
  }
}

run().catch((err) => {
  console.error("Seed script failed:", err);
  process.exit(1);
});
