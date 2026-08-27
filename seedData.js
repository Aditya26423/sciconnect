// scripts/seedData.js
//
// Generates a realistic-shaped (but entirely fictional) academic graph:
// Institutions, Topics, Researchers, Papers, and the relationships between
// them. Uses a seeded PRNG so the dataset is reproducible across runs.
"use strict";

// Deterministic PRNG (mulberry32) so `npm run seed` produces the same graph
// every time — handy for grading/demoing against a known dataset.
function mulberry32(seed) {
  let a = seed;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20260827);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const pickN = (arr, n) => {
  const copy = [...arr];
  const out = [];
  n = Math.min(n, copy.length);
  for (let i = 0; i < n; i++) {
    out.push(copy.splice(Math.floor(rand() * copy.length), 1)[0]);
  }
  return out;
};
const randInt = (min, max) => Math.floor(rand() * (max - min + 1)) + min;

const INSTITUTIONS = [
  { id: "inst_01", name: "Bellhaven Institute of Technology", country: "USA" },
  { id: "inst_02", name: "University of Norwich Fenlands", country: "UK" },
  { id: "inst_03", name: "Kestrel Polytechnic University", country: "Canada" },
  { id: "inst_04", name: "Sundarbans Institute of Science", country: "India" },
  { id: "inst_05", name: "Tallpine State University", country: "USA" },
  { id: "inst_06", name: "Oresund Technical University", country: "Sweden" },
  { id: "inst_07", name: "Meridian National Laboratory", country: "USA" },
  { id: "inst_08", name: "Kaburagi University", country: "Japan" },
  { id: "inst_09", name: "Cordillera Institute of Science", country: "Chile" },
  { id: "inst_10", name: "Halcyon College London", country: "UK" },
  { id: "inst_11", name: "Bright Harbor University", country: "Australia" },
  { id: "inst_12", name: "Vindobona Research Center", country: "Austria" },
];

const TOPICS = [
  { id: "topic_gnn", name: "Graph Neural Networks" },
  { id: "topic_dist", name: "Distributed Systems" },
  { id: "topic_priv", name: "Differential Privacy" },
  { id: "topic_nlp", name: "Natural Language Processing" },
  { id: "topic_robo", name: "Robotic Manipulation" },
  { id: "topic_bio", name: "Computational Biology" },
  { id: "topic_hci", name: "Human-Computer Interaction" },
  { id: "topic_crypto", name: "Applied Cryptography" },
  { id: "topic_vision", name: "Computer Vision" },
  { id: "topic_climate", name: "Climate Modeling" },
  { id: "topic_quantum", name: "Quantum Algorithms" },
  { id: "topic_db", name: "Database Systems" },
  { id: "topic_fair", name: "Algorithmic Fairness" },
  { id: "topic_energy", name: "Energy Systems Optimization" },
  { id: "topic_neuro", name: "Computational Neuroscience" },
  { id: "topic_verif", name: "Formal Verification" },
];

const FIRST_NAMES = [
  "Amara", "Elena", "Rohan", "Kofi", "Ingrid", "Marcus", "Yuki", "Priya",
  "Dmitri", "Fatima", "Soren", "Naledi", "Leila", "Tomas", "Bianca", "Hiro",
  "Camille", "Aisling", "Wei", "Oluwaseun", "Petra", "Rafael", "Mei", "Anders",
  "Zanele", "Diego", "Freya", "Kwame", "Noor", "Callum", "Sana", "Otis",
  "Larissa", "Ivan", "Chidi", "Astrid", "Malik", "Renata", "Toma", "Aiko",
];
const LAST_NAMES = [
  "Okafor", "Lindqvist", "Mehta", "Adeyemi", "Novak", "Byrne", "Tanaka",
  "Sharma", "Kuznetsov", "Haddad", "Berg", "Dlamini", "Rios", "Kowalski",
  "Fontaine", "Sato", "Doyle", "Zhou", "Eriksen", "Osei", "Vasquez", "Lindberg",
  "Nakamura", "Abioye", "Ferreira", "Havel", "Mwangi", "Rossi", "Petrov", "Lund",
];

const usedNames = new Set();
function makeName() {
  let name;
  do {
    name = `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;
  } while (usedNames.has(name));
  usedNames.add(name);
  return name;
}

const TITLE_PATTERNS = [
  (t1, t2) => `Rethinking ${t1} through the Lens of ${t2}`,
  (t1) => `A Scalable Approach to ${t1}`,
  (t1, t2) => `Bridging ${t1} and ${t2}: A Unified Framework`,
  (t1) => `On the Limits of ${t1}`,
  (t1) => `${t1} at Scale: Lessons from Production Systems`,
  (t1, t2) => `Towards Robust ${t1} under ${t2} Constraints`,
  (t1) => `Benchmarking Modern Methods for ${t1}`,
  (t1, t2) => `${t1} Meets ${t2}: Opportunities and Open Problems`,
  (t1) => `Efficient ${t1} for Resource-Constrained Settings`,
  (t1) => `A Longitudinal Study of ${t1} Adoption`,
];
const VENUES = [
  "Intl. Conference on Machine Intelligence",
  "Journal of Systems Research",
  "Symposium on Data & Society",
  "Transactions on Applied Computing",
  "Workshop on Emerging Computational Methods",
  "Annual Review of Computational Science",
];

function buildInstitutions() {
  return INSTITUTIONS;
}
function buildTopics() {
  return TOPICS;
}

// --- Researchers -----------------------------------------------------
// Assign "generations": gen 0 are senior researchers with no advisor,
// later generations are advised by someone in the generation before them.
// This produces real multi-hop advisor-lineage chains (2-4 hops deep).
function buildResearchers() {
  const researchers = [];
  const bios = [
    "Focuses on making large-scale systems easier to reason about.",
    "Works at the intersection of theory and deployed systems.",
    "Interested in methods that hold up outside the lab.",
    "Spends more time reading proofs than writing code, most weeks.",
    "Builds tools that other researchers end up depending on.",
    "Known for asking uncomfortable questions in seminar Q&As.",
    "Started in a neighboring field and never quite left it behind.",
    "Prefers small, well-understood datasets to enormous noisy ones.",
  ];

  const GEN_SIZES = [8, 14, 12, 6]; // total 40
  let idCounter = 1;
  const byGen = [];

  GEN_SIZES.forEach((size, genIndex) => {
    const gen = [];
    for (let i = 0; i < size; i++) {
      const id = `res_${String(idCounter).padStart(3, "0")}`;
      idCounter++;
      const institution = pick(INSTITUTIONS);
      const joinYear = 1995 + genIndex * 8 + randInt(0, 6);
      const r = {
        id,
        name: makeName(),
        institutionId: institution.id,
        hIndex: Math.max(1, randInt(3, 55) - genIndex * 8),
        joinYear,
        bio: pick(bios),
        generation: genIndex,
        advisorId: null,
      };
      gen.push(r);
      researchers.push(r);
    }
    byGen.push(gen);
  });

  // Wire up advisor edges: each researcher in gen > 0 gets exactly one
  // advisor from the previous generation (a real tree, not a DAG mess).
  for (let g = 1; g < byGen.length; g++) {
    byGen[g].forEach((r) => {
      r.advisorId = pick(byGen[g - 1]).id;
    });
  }

  return researchers;
}

// --- Papers ------------------------------------------------------------
function buildPapers(researchers) {
  const papers = [];
  const NUM_PAPERS = 90;
  for (let i = 1; i <= NUM_PAPERS; i++) {
    const id = `paper_${String(i).padStart(3, "0")}`;
    const [t1, t2] = pickN(TOPICS, randInt(1, 2));
    const pattern = pick(TITLE_PATTERNS);
    const title = pattern(t1.name, t2 ? t2.name : pick(TOPICS).name);
    const year = 2008 + randInt(0, 17); // 2008-2025
    // authors: 1-4 researchers who would plausibly exist by that year
    const eligible = researchers.filter((r) => r.joinYear <= year - 1);
    const pool = eligible.length >= 2 ? eligible : researchers;
    const authorCount = Math.min(pool.length, randInt(1, 4));
    const authors = pickN(pool, authorCount);
    const topics = t2 ? [t1.id, t2.id] : [t1.id];

    papers.push({
      id,
      title,
      year,
      venue: pick(VENUES),
      abstract: `An investigation into ${t1.name.toLowerCase()}${
        t2 ? ` and its relationship to ${t2.name.toLowerCase()}` : ""
      }, with supporting empirical results.`,
      topicIds: topics,
      authorIds: authors.map((a) => a.id),
    });
  }
  return papers;
}

// --- Citations -----------------------------------------------------------
// A paper can only cite an earlier paper. Bias citations toward papers that
// share a topic, so the citation graph clusters the way real literature does.
function buildCitations(papers) {
  const citations = [];
  const byYear = [...papers].sort((a, b) => a.year - b.year);

  byYear.forEach((paper) => {
    const earlier = byYear.filter((p) => p.year < paper.year);
    if (earlier.length === 0) return;
    const sameTopic = earlier.filter((p) =>
      p.topicIds.some((t) => paper.topicIds.includes(t))
    );
    const candidatePool = sameTopic.length >= 3 ? sameTopic : earlier;
    const numCitations = Math.min(candidatePool.length, randInt(0, 5));
    const cited = pickN(candidatePool, numCitations);
    cited.forEach((c) => {
      citations.push({ from: paper.id, to: c.id });
    });
  });

  return citations;
}

function generate() {
  const institutions = buildInstitutions();
  const topics = buildTopics();
  const researchers = buildResearchers();
  const papers = buildPapers(researchers);
  const citations = buildCitations(papers);

  return { institutions, topics, researchers, papers, citations };
}

module.exports = { generate };
