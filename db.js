// server/db.js
//
// CognoDB speaks openCypher over Bolt (5.0–5.4) and is wire-compatible with
// the official Neo4j drivers, so we use the standard `neo4j-driver` package
// unchanged — only the URI, user and password differ from a stock Neo4j
// deployment.
"use strict";

const neo4j = require("neo4j-driver");
require("dotenv").config();

const { COGNODB_URI, COGNODB_USER, COGNODB_PASSWORD } = process.env;

let driver = null;
let connectionError = null;

function getDriver() {
  if (driver) return driver;

  if (!COGNODB_URI || !COGNODB_USER || !COGNODB_PASSWORD) {
    connectionError =
      "Missing COGNODB_URI, COGNODB_USER or COGNODB_PASSWORD. Copy .env.example to .env and fill in your CognoDB Cloud credentials.";
    return null;
  }

  try {
    driver = neo4j.driver(
      COGNODB_URI,
      neo4j.auth.basic(COGNODB_USER, COGNODB_PASSWORD),
      { maxConnectionPoolSize: 20 }
    );
    connectionError = null;
  } catch (err) {
    connectionError = err.message;
    driver = null;
  }

  return driver;
}

// Verifies connectivity without throwing — callers use this for health
// checks and to decide whether to show the "database unreachable" state.
async function verifyConnectivity() {
  const d = getDriver();
  if (!d) return { ok: false, error: connectionError };
  try {
    await d.verifyConnectivity();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Runs a single Cypher statement with parameters inside a managed session,
// always closing the session afterwards. Every route in this app goes
// through this helper so query parameterisation is enforced in one place —
// nobody string-concatenates Cypher.
async function runQuery(cypher, params = {}) {
  const d = getDriver();
  if (!d) {
    const err = new Error(connectionError || "Database driver not initialised.");
    err.isConnectionError = true;
    throw err;
  }

  const session = d.session();
  try {
    const result = await session.run(cypher, params);
    return result.records;
  } catch (err) {
    // Bolt connection failures surface with these names; tag them so the
    // route layer can return a clean 503 instead of a raw stack trace.
    if (
      err.code === "ServiceUnavailable" ||
      err.name === "ServiceUnavailable" ||
      /ECONNREFUSED|ENOTFOUND|failed to establish connection/i.test(err.message || "")
    ) {
      err.isConnectionError = true;
    }
    throw err;
  } finally {
    await session.close();
  }
}

async function closeDriver() {
  if (driver) {
    await driver.close();
    driver = null;
  }
}

module.exports = { getDriver, runQuery, verifyConnectivity, closeDriver };
