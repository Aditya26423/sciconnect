// public/app.js
"use strict";

const API = "/api";

const state = {
  network: { nodes: [], edges: [] },
  nodeById: new Map(),
  selectedId: null,
  filters: { search: "", topicId: "", institutionId: "" },
  filteredIds: null, // null = no filter applied
  simulation: null,
  linkSel: null,
  nodeSel: null,
  zoomBehavior: null,
  svgRoot: null,
};

const COLOR_PALETTE = [
  "#B33A3A", "#4F7358", "#A9822E", "#3D5A80", "#8E5572",
  "#5B7B5B", "#C1666B", "#6C8EAD", "#B08968", "#557A6B",
  "#845A6D", "#4B5566",
];
let institutionColor = () => "#8A8A8A";

// ---------------------------------------------------------------------
// Bootstrapping
// ---------------------------------------------------------------------
document.addEventListener("DOMContentLoaded", init);

async function init() {
  wireStaticControls();
  const healthy = await checkHealth();
  if (!healthy) return; // banner is already shown; nothing else will succeed
  await Promise.all([loadFilterOptions(), loadNetwork()]);
  await loadResearcherList();
}

function wireStaticControls() {
  document.getElementById("retry-health").addEventListener("click", async () => {
    const healthy = await checkHealth();
    if (healthy) {
      await Promise.all([loadFilterOptions(), loadNetwork()]);
      await loadResearcherList();
    }
  });

  document.getElementById("close-modal").addEventListener("click", closePaperModal);
  document.getElementById("paper-modal").addEventListener("click", (e) => {
    if (e.target.id === "paper-modal") closePaperModal();
  });

  document.getElementById("reset-view-btn").addEventListener("click", () => {
    clearPathHighlight();
    if (state.svgRoot && state.zoomBehavior) {
      state.svgRoot.transition().duration(400).call(state.zoomBehavior.transform, d3.zoomIdentity);
    }
  });

  let searchTimer = null;
  document.getElementById("search-input").addEventListener("input", (e) => {
    clearTimeout(searchTimer);
    const value = e.target.value;
    searchTimer = setTimeout(() => {
      state.filters.search = value.trim();
      loadResearcherList();
    }, 220);
  });

  document.getElementById("topic-filter").addEventListener("change", (e) => {
    state.filters.topicId = e.target.value;
    loadResearcherList();
  });
  document.getElementById("institution-filter").addEventListener("change", (e) => {
    state.filters.institutionId = e.target.value;
    loadResearcherList();
  });
}

// ---------------------------------------------------------------------
// Health / connection state
// ---------------------------------------------------------------------
async function checkHealth() {
  const banner = document.getElementById("db-banner");
  try {
    const res = await fetch(`${API}/health`);
    if (!res.ok) throw new Error("unhealthy");
    banner.classList.add("hidden");
    return true;
  } catch (err) {
    banner.classList.remove("hidden");
    document.getElementById("canvas-status").textContent =
      "Waiting for the database connection…";
    document.getElementById("canvas-status").classList.remove("hidden");
    return false;
  }
}

async function apiGet(pathSuffix) {
  const res = await fetch(`${API}${pathSuffix}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed (${res.status})`);
  }
  return res.json();
}

// ---------------------------------------------------------------------
// Filter dropdowns
// ---------------------------------------------------------------------
async function loadFilterOptions() {
  try {
    const [{ topics }, { institutions }] = await Promise.all([
      apiGet("/meta/topics"),
      apiGet("/meta/institutions"),
    ]);

    const topicSel = document.getElementById("topic-filter");
    topics.forEach((t) => {
      const opt = document.createElement("option");
      opt.value = t.id;
      opt.textContent = `${t.name} (${t.paperCount})`;
      topicSel.appendChild(opt);
    });

    const instSel = document.getElementById("institution-filter");
    institutions.forEach((i) => {
      const opt = document.createElement("option");
      opt.value = i.id;
      opt.textContent = `${i.name} (${i.researcherCount})`;
      instSel.appendChild(opt);
    });

    institutionColor = d3
      .scaleOrdinal()
      .domain(institutions.map((i) => i.id))
      .range(COLOR_PALETTE);

    renderLegend(institutions.slice(0, 8));
  } catch (err) {
    console.error("Failed to load filters", err);
  }
}

function renderLegend(institutions) {
  const legend = document.getElementById("legend");
  legend.innerHTML = "";
  institutions.forEach((i) => {
    const item = document.createElement("span");
    item.className = "legend-item";
    item.innerHTML = `<span class="legend-swatch" style="background:${institutionColor(
      i.id
    )}"></span>${i.name}`;
    legend.appendChild(item);
  });
}

// ---------------------------------------------------------------------
// Researcher list (sidebar)
// ---------------------------------------------------------------------
async function loadResearcherList() {
  const list = document.getElementById("researcher-list");
  const countEl = document.getElementById("result-count");
  list.innerHTML = `<li class="skeleton-row"></li><li class="skeleton-row"></li><li class="skeleton-row"></li>`;

  try {
    const params = new URLSearchParams(state.filters).toString();
    const { researchers } = await apiGet(`/researchers?${params}`);

    countEl.textContent = `${researchers.length} filed`;
    list.innerHTML = "";

    if (researchers.length === 0) {
      list.innerHTML = `<li class="empty-note">No researchers match these filters.</li>`;
      applyGraphFilter(new Set());
      return;
    }

    researchers.forEach((r) => {
      const li = document.createElement("li");
      li.className = "researcher-row" + (r.id === state.selectedId ? " active" : "");
      li.tabIndex = 0;
      li.innerHTML = `<span class="r-name">${escapeHtml(r.name)}</span><span class="r-meta">h-index ${r.hIndex} · ${escapeHtml(r.institution || "—")}</span>`;
      li.addEventListener("click", () => selectResearcher(r.id));
      li.addEventListener("keypress", (e) => {
        if (e.key === "Enter") selectResearcher(r.id);
      });
      list.appendChild(li);
    });

    applyGraphFilter(new Set(researchers.map((r) => r.id)));
  } catch (err) {
    list.innerHTML = `<li class="empty-note error-note">Could not load researchers: ${escapeHtml(err.message)}</li>`;
  }
}

function applyGraphFilter(matchingIds) {
  state.filteredIds = matchingIds;
  const noFilterApplied =
    !state.filters.search && !state.filters.topicId && !state.filters.institutionId;

  if (!state.nodeSel) return;
  state.nodeSel.classed("dimmed", (d) =>
    noFilterApplied ? false : !matchingIds.has(d.id)
  );
  state.linkSel.classed("dimmed", (d) =>
    noFilterApplied
      ? false
      : !matchingIds.has(d.source.id || d.source) && !matchingIds.has(d.target.id || d.target)
  );
}

// ---------------------------------------------------------------------
// Force graph
// ---------------------------------------------------------------------
async function loadNetwork() {
  const status = document.getElementById("canvas-status");
  status.textContent = "Loading the collaboration network…";
  status.classList.remove("hidden");

  try {
    const data = await apiGet("/graph/network");
    state.network = data;
    data.nodes.forEach((n) => state.nodeById.set(n.id, n));

    if (data.nodes.length === 0) {
      status.textContent = "The database is connected but has no data yet — run npm run seed.";
      return;
    }

    status.classList.add("hidden");
    renderGraph(data);
  } catch (err) {
    status.textContent = `Could not load the network: ${err.message}`;
  }
}

function renderGraph(data) {
  const svg = d3.select("#graph-svg");
  svg.selectAll("*").remove();
  const wrap = document.querySelector(".canvas-wrap");
  const width = wrap.clientWidth;
  const height = wrap.clientHeight;

  const root = svg.append("g");
  state.svgRoot = svg;

  const zoom = d3.zoom().scaleExtent([0.3, 3]).on("zoom", (event) => {
    root.attr("transform", event.transform);
  });
  svg.call(zoom);
  state.zoomBehavior = zoom;

  const links = data.edges.map((e) => ({ ...e }));
  const nodes = data.nodes.map((n) => ({ ...n }));

  const simulation = d3
    .forceSimulation(nodes)
    .force("link", d3.forceLink(links).id((d) => d.id).distance(70).strength(0.4))
    .force("charge", d3.forceManyBody().strength(-90))
    .force("center", d3.forceCenter(width / 2, height / 2))
    .force("collide", d3.forceCollide(16));
  state.simulation = simulation;

  const link = root
    .append("g")
    .attr("class", "links")
    .selectAll("line")
    .data(links)
    .join("line")
    .attr("class", "link")
    .attr("stroke-width", (d) => 1 + Math.min(d.weight, 6) * 0.5);
  state.linkSel = link;

  const node = root
    .append("g")
    .attr("class", "nodes")
    .selectAll("g")
    .data(nodes)
    .join("g")
    .attr("class", "node")
    .call(
      d3
        .drag()
        .on("start", (event, d) => {
          if (!event.active) simulation.alphaTarget(0.2).restart();
          d.fx = d.x;
          d.fy = d.y;
        })
        .on("drag", (event, d) => {
          d.fx = event.x;
          d.fy = event.y;
        })
        .on("end", (event, d) => {
          if (!event.active) simulation.alphaTarget(0);
          d.fx = null;
          d.fy = null;
        })
    )
    .on("click", (event, d) => selectResearcher(d.id));

  node
    .append("circle")
    .attr("r", (d) => 5 + Math.min(d.hIndex, 40) * 0.18)
    .attr("fill", (d) => institutionColor(d.institutionId));

  node
    .append("text")
    .attr("dy", -10)
    .attr("text-anchor", "middle")
    .text((d) => d.name.split(" ").slice(-1)[0]);

  state.nodeSel = node;

  simulation.on("tick", () => {
    link
      .attr("x1", (d) => d.source.x)
      .attr("y1", (d) => d.source.y)
      .attr("x2", (d) => d.target.x)
      .attr("y2", (d) => d.target.y);
    node.attr("transform", (d) => `translate(${d.x},${d.y})`);
  });
}

function markActiveNode(id) {
  if (!state.nodeSel) return;
  state.nodeSel.classed("active", (d) => d.id === id);
}

function clearPathHighlight() {
  if (state.linkSel) state.linkSel.classed("path-highlight", false);
}

function highlightPath(pathIds) {
  clearPathHighlight();
  const idPairs = new Set();
  for (let i = 0; i < pathIds.length - 1; i++) {
    idPairs.add([pathIds[i], pathIds[i + 1]].sort().join("::"));
  }
  state.linkSel.classed("path-highlight", (d) => {
    const sid = d.source.id || d.source;
    const tid = d.target.id || d.target;
    return idPairs.has([sid, tid].sort().join("::"));
  });
}

// ---------------------------------------------------------------------
// Researcher detail (catalog card)
// ---------------------------------------------------------------------
async function selectResearcher(id) {
  state.selectedId = id;
  markActiveNode(id);
  document.querySelectorAll(".researcher-row").forEach((row) => row.classList.remove("active"));

  const emptyEl = document.getElementById("detail-empty");
  const cardEl = document.getElementById("detail-card");
  emptyEl.classList.add("hidden");
  cardEl.classList.remove("hidden");
  cardEl.innerHTML = `<p class="small-note">Pulling the file…</p>`;

  try {
    const r = await apiGet(`/researchers/${id}`);
    renderCatalogCard(r);
  } catch (err) {
    cardEl.innerHTML = `<p class="error-note">Could not load this researcher: ${escapeHtml(err.message)}</p>`;
  }
}

function renderCatalogCard(r) {
  const cardEl = document.getElementById("detail-card");

  const topicBadges = r.topics
    .map((t) => `<span class="badge">${escapeHtml(t.name)}</span>`)
    .join("");

  const paperItems = r.papers
    .map(
      (p) =>
        `<div class="paper-item" data-paper-id="${p.id}"><span class="paper-year">${p.year}</span>${escapeHtml(p.title)}</div>`
    )
    .join("") || `<p class="small-note">No papers on file.</p>`;

  cardEl.innerHTML = `
    <div class="catalog-meta">${escapeHtml(r.id)} · joined ${r.joinYear} · h-index ${r.hIndex}</div>
    <div class="catalog-name">${escapeHtml(r.name)}</div>
    <p class="catalog-sub">${escapeHtml(r.institution || "Unaffiliated")} · ${r.collaboratorCount} collaborator${r.collaboratorCount === 1 ? "" : "s"}</p>
    <p class="catalog-bio">${escapeHtml(r.bio || "")}</p>
    <div class="badge-row">${topicBadges}</div>
    ${
      r.advisor
        ? `<p class="small-note">Advised by <strong>${escapeHtml(r.advisor.name)}</strong></p>`
        : `<p class="small-note">No recorded advisor (senior researcher).</p>`
    }
    ${
      r.advisees.length
        ? `<p class="small-note">Has advised: ${r.advisees.map((a) => escapeHtml(a.name)).join(", ")}</p>`
        : ""
    }

    <div class="section-label">Published work (${r.papers.length})</div>
    <div id="paper-list">${paperItems}</div>

    <div class="section-label">Explore the graph</div>
    <div class="action-row">
      <button class="action-btn secondary" id="btn-lineage">Trace advisor lineage</button>
      <button class="action-btn secondary" id="btn-path">Find shortest path to…</button>
      <button class="action-btn" id="btn-recommend">Suggest collaborators</button>
    </div>
    <div id="inline-result"></div>
  `;

  cardEl.querySelectorAll(".paper-item").forEach((el) => {
    el.addEventListener("click", () => openPaperModal(el.dataset.paperId));
  });

  document.getElementById("btn-lineage").addEventListener("click", () => showLineage(r.id));
  document.getElementById("btn-path").addEventListener("click", () => showPathFinder(r.id));
  document.getElementById("btn-recommend").addEventListener("click", () => showRecommendations(r.id));
}

// --- Advisor lineage ---------------------------------------------------
async function showLineage(id) {
  const target = document.getElementById("inline-result");
  target.innerHTML = `<div class="inline-panel">Tracing lineage…</div>`;
  try {
    const data = await apiGet(`/graph/lineage/${id}`);
    const chainHtml = (names, cls = "") =>
      names
        .map((n) => `<span class="chain-node ${cls}">${escapeHtml(n.name)}</span>`)
        .join('<span class="lineage-arrow">→</span>');

    target.innerHTML = `
      <div class="inline-panel">
        <strong>Advisor lineage</strong>
        <div class="lineage-chain">
          ${data.ancestors.length ? chainHtml(data.ancestors) + '<span class="lineage-arrow">→</span>' : ""}
          <span class="chain-node target">${escapeHtml(data.target.name)}</span>
        </div>
        ${
          data.descendants.length
            ? `<p class="small-note" style="margin-top:8px">Academic descendants (${data.descendants.length}): ${data.descendants
                .map((d) => escapeHtml(d.name))
                .join(", ")}</p>`
            : `<p class="small-note" style="margin-top:8px">No recorded students yet.</p>`
        }
        ${
          data.ancestors.length === 0
            ? `<p class="small-note">No recorded advisor — this researcher is a lineage root.</p>`
            : ""
        }
      </div>
    `;
  } catch (err) {
    target.innerHTML = `<div class="inline-panel error-note">Could not trace lineage: ${escapeHtml(err.message)}</div>`;
  }
}

// --- Shortest collaboration path ---------------------------------------
function showPathFinder(fromId) {
  const target = document.getElementById("inline-result");
  const options = [...state.nodeById.values()]
    .filter((n) => n.id !== fromId)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((n) => `<option value="${n.id}">${escapeHtml(n.name)}</option>`)
    .join("");

  target.innerHTML = `
    <div class="inline-panel">
      <strong>Shortest collaboration path</strong>
      <select id="path-target">${options}</select>
      <button class="action-btn secondary" style="margin-top:8px;width:100%" id="path-go">Find path</button>
      <div id="path-result"></div>
    </div>
  `;

  document.getElementById("path-go").addEventListener("click", async () => {
    const toId = document.getElementById("path-target").value;
    const resultEl = document.getElementById("path-result");
    resultEl.innerHTML = `<p class="small-note">Searching…</p>`;
    try {
      const data = await apiGet(`/graph/path?fromId=${encodeURIComponent(fromId)}&toId=${encodeURIComponent(toId)}`);
      if (!data.connected) {
        resultEl.innerHTML = `<p class="small-note">No collaboration path found within 8 hops.</p>`;
        return;
      }
      resultEl.innerHTML = `
        <p class="small-note" style="margin-top:8px">${data.hops} hop${data.hops === 1 ? "" : "s"}:</p>
        <div class="lineage-chain">
          ${data.path.map((n) => `<span class="chain-node">${escapeHtml(n.name)}</span>`).join('<span class="lineage-arrow">→</span>')}
        </div>
      `;
      highlightPath(data.path.map((n) => n.id));
    } catch (err) {
      resultEl.innerHTML = `<p class="error-note">${escapeHtml(err.message)}</p>`;
    }
  });
}

// --- Recommendations -----------------------------------------------------
async function showRecommendations(id) {
  const target = document.getElementById("inline-result");
  target.innerHTML = `<div class="inline-panel">Looking for shared-topic researchers with no existing collaboration…</div>`;
  try {
    const { recommendations } = await apiGet(`/graph/recommend/${id}`);
    if (recommendations.length === 0) {
      target.innerHTML = `<div class="inline-panel">No untapped shared-topic researchers found.</div>`;
      return;
    }
    target.innerHTML = `
      <div class="inline-panel">
        <strong>Suggested collaborators</strong>
        ${recommendations
          .map(
            (rec) => `
          <div class="recommend-item" data-id="${rec.id}">
            <span>${escapeHtml(rec.name)} <span class="small-note">(${escapeHtml(rec.institution || "—")})</span></span>
            <span class="shared-count">${rec.sharedTopicCount} shared topic${rec.sharedTopicCount === 1 ? "" : "s"}</span>
          </div>`
          )
          .join("")}
      </div>
    `;
    target.querySelectorAll(".recommend-item").forEach((el) => {
      el.addEventListener("click", () => selectResearcher(el.dataset.id));
    });
  } catch (err) {
    target.innerHTML = `<div class="inline-panel error-note">${escapeHtml(err.message)}</div>`;
  }
}

// ---------------------------------------------------------------------
// Paper modal
// ---------------------------------------------------------------------
async function openPaperModal(paperId) {
  const backdrop = document.getElementById("paper-modal");
  const body = document.getElementById("paper-modal-body");
  backdrop.classList.remove("hidden");
  body.innerHTML = `<p class="small-note">Loading paper…</p>`;

  try {
    const p = await apiGet(`/papers/${paperId}`);
    body.innerHTML = `
      <div class="catalog-meta">${p.year} · ${escapeHtml(p.venue)}</div>
      <h2>${escapeHtml(p.title)}</h2>
      <p class="catalog-sub">${p.authors.map((a) => escapeHtml(a.name)).join(", ")}</p>
      <p class="catalog-bio">${escapeHtml(p.abstract)}</p>
      <div class="badge-row">${p.topics.map((t) => `<span class="badge">${escapeHtml(t.name)}</span>`).join("")}</div>

      <div class="section-label">Cites (${p.cites.length})</div>
      ${p.cites.length ? p.cites.map((c) => `<div class="small-note">${escapeHtml(c.title)}</div>`).join("") : `<p class="small-note">No outgoing citations on file.</p>`}

      <div class="section-label">Cited by (${p.citedBy.length})</div>
      ${p.citedBy.length ? p.citedBy.map((c) => `<div class="small-note">${escapeHtml(c.title)}</div>`).join("") : `<p class="small-note">Not cited by any paper on file.</p>`}

      <div class="section-label">Citation reach</div>
      <div class="hops-control">
        <label class="small-note" for="hops-range">Hops</label>
        <input type="range" id="hops-range" min="1" max="4" value="2" />
        <span id="hops-value" class="small-note">2</span>
      </div>
      <div id="reach-result" class="small-note">Move the slider to explore.</div>
    `;

    const range = document.getElementById("hops-range");
    const reachResult = document.getElementById("reach-result");
    const runReach = async () => {
      document.getElementById("hops-value").textContent = range.value;
      reachResult.textContent = "Loading…";
      try {
        const reach = await apiGet(`/graph/citations/${paperId}?hops=${range.value}`);
        if (reach.reached.length === 0) {
          reachResult.textContent = "No papers reachable through citations at this depth.";
          return;
        }
        reachResult.innerHTML = reach.reached
          .map((r) => `<div>· (${r.distance} hop${r.distance === 1 ? "" : "s"}) ${escapeHtml(r.title)}</div>`)
          .join("");
      } catch (err) {
        reachResult.textContent = `Could not load citation reach: ${err.message}`;
      }
    };
    range.addEventListener("input", runReach);
    runReach();
  } catch (err) {
    body.innerHTML = `<p class="error-note">Could not load this paper: ${escapeHtml(err.message)}</p>`;
  }
}

function closePaperModal() {
  document.getElementById("paper-modal").classList.add("hidden");
}

// ---------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------
function escapeHtml(str) {
  if (str == null) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
