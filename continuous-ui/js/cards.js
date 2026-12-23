// =========================================================================
// Concept Card DOM Mounting, SVG Radar & Basis Highlight Sync
// Pointer/drag handling is fully delegated to interaction.js.
// =========================================================================

import { BASIS, KIND_GLYPHS, cosineSim } from "./data.js";
import { isSpectra, supportsBasisSort } from "./layouts.js";

export function mountScene(dom, graph, reveal, actions) {
  const { domains, nodes, edges, inDeg, outDeg } = graph;
  dom.domainLayer.innerHTML = "";
  dom.nodesLayer.innerHTML = "";
  dom.edgeLabelsLayer.innerHTML = "";

  const domainEls = new Map();
  const nodeEls = new Map();
  const relPillEls = [];

  for (const d of domains) {
    const el = document.createElement("div");
    el.className = "domain-anchor mono";
    el.innerHTML = `<span class="dot"></span><span>${d.short}</span>`;
    dom.domainLayer.appendChild(el);
    domainEls.set(d.id, el);
  }

  for (const n of nodes) {
    const el = document.createElement("article");
    el.className = "sem-node" + (n.tension ? " is-tension" : "");
    el.dataset.id = n.id;

    const microBars = n.v
      .map((val, idx) => `<i class="${idx === n.domIdx ? "is-dom" : ""}" style="height:${Math.max(2, Math.round(val * 10))}px"></i>`)
      .join("");

    const basisCols = n.v
      .map(
        (val, idx) => `
        <div class="b-col ${idx === n.domIdx ? "is-dom" : ""}" data-bidx="${idx}">
          <div class="b-track"><i style="width:${Math.round(val * 100)}%"></i></div>
          <div class="b-lbl mono"><span>${BASIS[idx].sym}</span><span>${val.toFixed(1)}</span></div>
        </div>`,
      )
      .join("");

    const fullBasisRows = n.v
      .map(
        (val, idx) => `
        <div class="fb-row ${idx === n.domIdx ? "is-dom" : ""}">
          <span class="fb-sym mono">${BASIS[idx].sym}</span>
          <span class="fb-name">${BASIS[idx].name}</span>
          <span class="fb-track"><i style="width:${Math.round(val * 100)}%"></i></span>
          <span class="fb-val mono">${val.toFixed(2)}</span>
        </div>`,
      )
      .join("");

    const factorRows = n.factors
      .map(
        ([fname, wt]) => `
        <div class="f-row">
          <span class="f-name">${fname}</span>
          <span class="f-bar"><i style="width:${Math.round(wt * 100)}%"></i></span>
          <span class="f-wt mono">${wt.toFixed(2)}</span>
        </div>`,
      )
      .join("");

    const fullFactorRows = n.factors
      .map(
        ([fname, wt]) => `
        <div class="f-row">
          <span class="f-name">${fname}</span>
          <span class="f-bar"><i style="width:${Math.round(wt * 100)}%"></i></span>
          <span class="f-wt mono">${Math.round(wt * 100)}%</span>
        </div>`,
      )
      .join("");

    const normMag = Math.hypot(...n.v).toFixed(2);
    const deckLabel = domains[n.deck] ? domains[n.deck].label : "";

    el.innerHTML = `
      <span class="att-bar"></span>
      <span class="surge-ring"></span>
      <div class="layer-tag">
        ${KIND_GLYPHS[n.kind]}
        <span class="tag-code mono">${n.id}</span>
        <span class="tag-short">${n.short}</span>
        <span class="tag-full-title">${n.title}</span>
        <span class="tag-kind mono">${n.kind}</span>
        <span class="tag-eq mono">${n.basisEq}</span>
        <span class="tag-score mono" data-bind="score">σ ${n.sigma.toFixed(2)}</span>
        <span class="micro-basis" aria-hidden="true">${microBars}</span>
      </div>
      <div class="layer-card">
        <div class="c-head mono">
          <span class="c-meta-left">
            ${KIND_GLYPHS[n.kind]}
            <span class="c-code">${n.id}</span>
            <span class="c-kind">${n.kind}</span>
            <span class="c-full-deck">· ${deckLabel}</span>
          </span>
          <span class="c-meta-right">
            <span class="c-sigma">σ ${n.sigma.toFixed(2)}</span>
            <button type="button" class="c-exit-btn" data-exit-full>← FIELD [ESC]</button>
          </span>
        </div>
        <h3 class="c-title">${n.title}</h3>
        <div class="c-dom-axis mono">${BASIS[n.domIdx].sym} ${BASIS[n.domIdx].code} · ${n.v[n.domIdx].toFixed(2)}</div>
        <p class="c-claim">${n.claim}</p>
        <div class="basis-panel">
          <div class="basis-head mono">
            <span>BASIS DECOMPOSITION</span>
            <span class="basis-eq">${n.basisEq}</span>
          </div>
          <div class="basis-bars">${basisCols}</div>
        </div>
        <div class="c-deep">
          <div class="factor-list">${factorRows}</div>
          <div class="c-conduits-mid">
            <div class="cm-head mono">
              <span>CAUSAL CONDUITS</span>
              <span>←${inDeg.get(n.id)} IN · ${outDeg.get(n.id)}→ OUT</span>
            </div>
            ${buildMidConduitsHtml(n, graph)}
          </div>
          <div class="c-peers-mid">
            <div class="cm-head mono">
              <span>5D BASIS PEERS</span>
              <span>‖v‖ ${normMag}</span>
            </div>
            <div class="c-peers-list">${buildBasisPeersHtml(n, graph, 2)}</div>
          </div>
          <div class="c-foot mono">
            <span>${n.precedent}</span>
            <span class="c-deg">←${inDeg.get(n.id)} · ${outDeg.get(n.id)}→</span>
          </div>
        </div>
        <div class="c-full">
          <div class="full-body">
            <div class="full-col">
              <div class="full-section">
                <div class="full-sec-head mono">
                  <span>5D ORTHOGONAL BASIS PROJECTION</span>
                  <span>${n.basisEq} · ‖v‖ ${normMag}</span>
                </div>
                <div class="full-vec-grid">
                  ${buildRadarSvg(n)}
                  <div class="full-basis-rows">${fullBasisRows}</div>
                </div>
              </div>
              <div class="full-section">
                <div class="full-sec-head mono">
                  <span>WEIGHTED CAUSAL FACTORS</span>
                  <span>Σ WEIGHT = 1.00</span>
                </div>
                <div class="full-factors">${fullFactorRows}</div>
              </div>
              <div class="full-section full-peers-section">
                <div class="full-sec-head mono">
                  <span>5D VECTOR PEERS · TOP COSINE</span>
                  <span>CLICK OR PINCH TO TRAVERSE</span>
                </div>
                <div class="c-peers-list">${buildBasisPeersHtml(n, graph, 3)}</div>
              </div>
            </div>
            <div class="full-col">
              <div class="full-section">
                <div class="full-sec-head mono">
                  <span>CAUSAL CONDUITS · TRAVERSE</span>
                  <span>←${inDeg.get(n.id)} IN · ${outDeg.get(n.id)}→ OUT</span>
                </div>
                <div class="conduit-list">${buildFullConduitsHtml(n, graph)}</div>
              </div>
              <div class="full-section full-2hop-section">
                <div class="full-sec-head mono">
                  <span>SECOND-ORDER REACH · 2-HOP</span>
                  <span>INDIRECT COUPLING</span>
                </div>
                <div class="c-peers-list">${buildTwoHopHtml(n, graph)}</div>
              </div>
            </div>
          </div>
          <div class="full-foot mono">
            <span>Precedent: ${n.precedent}</span>
            <span>SCROLL OR CLOSE ZOOM CALIPER TO RETURN</span>
          </div>
        </div>
      </div>
    `;

    reveal.initCard(el, n);
    dom.nodesLayer.appendChild(el);
    nodeEls.set(n.id, el);
  }

  for (let i = 0; i < edges.length; i++) {
    const pill = document.createElement("div");
    pill.className = "rel-pill mono";
    pill.style.display = "none";
    dom.edgeLabelsLayer.appendChild(pill);
    relPillEls.push(pill);
  }

  // Single delegated handler for all L3.5/L4 interactive traversal & exit buttons
  dom.nodesLayer.addEventListener("click", (e) => {
    const exitBtn = e.target.closest("[data-exit-full]");
    if (exitBtn) {
      e.stopPropagation();
      actions.exitFullPanel();
      return;
    }
    const jumpBtn = e.target.closest("[data-jump-id]");
    if (jumpBtn) {
      e.stopPropagation();
      actions.jumpToFullNode(jumpBtn.dataset.jumpId);
    }
  });

  return { domainEls, nodeEls, relPillEls };
}

export function syncBasisHighlights(dom, state, graph, nodeEls) {
  const sortActive = supportsBasisSort(state.layout);
  const isCustom =
    (state.layout === "grid" && Boolean(state.gridCustomOrder)) ||
    (isSpectra(state.layout) && Boolean(state.spectraCustomOrder));

  dom.basisGroup.classList.toggle("is-disabled", !sortActive);
  dom.basisHint.textContent = sortActive ? (isCustom ? "Custom order" : "") : "Matrix & Spectra";
  dom.basisBtns.forEach((b) => {
    b.disabled = !sortActive;
    b.setAttribute("aria-pressed", String(!isCustom && parseInt(b.dataset.basis, 10) === state.activeBasis));
  });

  for (const n of graph.nodes) {
    const el = nodeEls.get(n.id);
    const sc = el.querySelector('[data-bind="score"]');
    sc.textContent =
      !sortActive || state.activeBasis < 0
        ? `σ ${n.sigma.toFixed(2)}`
        : `${BASIS[state.activeBasis].sym} ${n.v[state.activeBasis].toFixed(2)}`;
    el.querySelectorAll(".b-col").forEach((col) => {
      col.classList.toggle("is-active-sort", sortActive && !isCustom && parseInt(col.dataset.bidx, 10) === state.activeBasis);
    });
  }
}

// ---- Low-level Pure HTML/SVG Builders ----

function buildRadarSvg(n) {
  const cx = 60, cy = 60, R = 41;
  const pt = (idx, mag) => {
    const ang = -Math.PI / 2 + (idx * Math.PI * 2) / 5;
    return [cx + Math.cos(ang) * R * mag, cy + Math.sin(ang) * R * mag];
  };
  const ringPoly = (m) => Array.from({ length: 5 }, (_, i) => pt(i, m).map((v) => v.toFixed(1)).join(",")).join(" ");
  const spokes = Array.from({ length: 5 }, (_, i) => {
    const [x, y] = pt(i, 1);
    return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--border-strong)" stroke-width="0.75" opacity="0.75"/>`;
  }).join("");
  const dataPts = n.v.map((val, i) => pt(i, val));
  const dataPoly = dataPts.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ");
  const strokeCol = n.tension ? "var(--tension)" : "var(--accent)";
  const fillCol = n.tension ? "rgba(var(--tension-rgb), 0.18)" : "rgba(var(--accent-rgb), 0.18)";
  const dots = dataPts
    .map(([x, y], i) => `<circle class="radar-dot" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${i === n.domIdx ? 2.8 : 1.9}" fill="${i === n.domIdx ? strokeCol : "var(--fg)"}"/>`)
    .join("");
  const labels = BASIS.map((b, i) => {
    const [x, y] = pt(i, 1.24);
    return `<text x="${x.toFixed(1)}" y="${(y + 3).toFixed(1)}" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="8" fill="${i === n.domIdx ? strokeCol : "var(--fg-muted)"}">${b.sym}</text>`;
  }).join("");

  return `<svg class="radar-svg" viewBox="0 0 120 120" aria-hidden="true">
    <polygon points="${ringPoly(0.33)}" fill="none" stroke="var(--border)" stroke-width="0.75"/>
    <polygon points="${ringPoly(0.66)}" fill="none" stroke="var(--border)" stroke-width="0.75"/>
    <polygon points="${ringPoly(1.0)}" fill="none" stroke="var(--border-strong)" stroke-width="0.85"/>
    ${spokes}
    <polygon class="radar-poly" points="${dataPoly}" fill="${fillCol}" stroke="${strokeCol}" stroke-width="1.4"/>
    ${dots}
    ${labels}
  </svg>`;
}

function buildFullConduitsHtml(n, { edges, nodeMap, edgeCosines }) {
  const rows = [];
  for (let i = 0; i < edges.length; i++) {
    const [fromId, toId, verb, weight, mechNote] = edges[i];
    if (fromId !== n.id && toId !== n.id) continue;
    const isOut = fromId === n.id;
    const peer = nodeMap.get(isOut ? toId : fromId);
    const wtSign = weight >= 0 ? `+${weight.toFixed(2)}` : `${weight.toFixed(2)}`;
    const isTens = (isOut && n.tension) || (!isOut && peer.tension);
    const cls = `conduit-jump ${isTens ? "is-tens" : isOut ? "is-out" : "is-in"}`;
    rows.push(`
      <button type="button" class="${cls}" data-jump-id="${peer.id}">
        <span class="cj-top">
          <span class="cj-title">
            <span class="cj-dir mono">${isOut ? `→ ${verb}` : `← ${verb}`}</span>
            <span class="mono" style="color:var(--fg-muted);font-size:9px">${peer.id}</span>
            <span>${peer.title}</span>
          </span>
          <span class="cj-metrics mono">${wtSign} · cos ${edgeCosines[i].toFixed(2)}</span>
        </span>
        <span class="cj-mech">${mechNote}</span>
      </button>`);
  }
  return rows.join("");
}

function buildMidConduitsHtml(n, { edges, nodeMap, edgeCosines }) {
  const items = [];
  for (let i = 0; i < edges.length; i++) {
    const [fromId, toId, verb, weight, mechNote] = edges[i];
    if (fromId !== n.id && toId !== n.id) continue;
    const isOut = fromId === n.id;
    items.push({ isOut, peer: nodeMap.get(isOut ? toId : fromId), verb, weight, mechNote, cos: edgeCosines[i] });
  }
  items.sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));
  return items
    .slice(0, 5)
    .map((it, idx) => {
      const wtSign = it.weight >= 0 ? `+${it.weight.toFixed(2)}` : `${it.weight.toFixed(2)}`;
      const isTens = (it.isOut && n.tension) || (!it.isOut && it.peer.tension);
      const cls = `cm-row ${isTens ? "is-tens" : it.isOut ? "is-out" : "is-in"}${idx === 2 ? " is-rank-3" : idx >= 3 ? " is-extra" : ""}`;
      return `
        <button type="button" class="${cls}" data-jump-id="${it.peer.id}">
          <span class="cm-top">
            <span class="cm-left">
              <span class="cm-dir mono">${it.isOut ? `→ ${it.verb}` : `← ${it.verb}`}</span>
              <span class="mono" style="color:var(--fg-muted);font-size:8.5px">${it.peer.id}</span>
              <span>${it.peer.short}</span>
            </span>
            <span class="cm-wt mono">${wtSign}</span>
          </span>
          <span class="cm-mech">${it.mechNote}</span>
        </button>`;
    })
    .join("");
}

function buildBasisPeersHtml(n, { nodes }, limit = 3) {
  return nodes
    .filter((m) => m.id !== n.id)
    .map((m) => ({ m, cos: cosineSim(n.v, m.v) }))
    .sort((a, b) => b.cos - a.cos)
    .slice(0, limit)
    .map(
      ({ m, cos }) => `
      <button type="button" class="peer-row" data-jump-id="${m.id}">
        <span class="pr-left">
          <span class="mono" style="color:var(--fg-muted);font-size:8.5px">${m.id}</span>
          <span>${m.title}</span>
        </span>
        <span class="pr-cos mono">cos ${cos.toFixed(2)} · ${BASIS[m.domIdx].sym}</span>
      </button>`,
    )
    .join("");
}

function buildTwoHopHtml(n, { neighbors, nodeMap }) {
  const direct = neighbors.get(n.id) || new Set();
  const bestBridge = new Map();
  for (const midId of direct) {
    const midNode = nodeMap.get(midId);
    for (const farId of neighbors.get(midId) || []) {
      if (farId === n.id || direct.has(farId)) continue;
      const farNode = nodeMap.get(farId);
      const score = cosineSim(n.v, farNode.v);
      if (!bestBridge.has(farId) || score > bestBridge.get(farId).score) {
        bestBridge.set(farId, { farNode, midNode, score });
      }
    }
  }
  return [...bestBridge.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map(
      ({ farNode, midNode, score }) => `
      <button type="button" class="peer-row" data-jump-id="${farNode.id}">
        <span class="pr-left">
          <span class="mono" style="color:var(--fg-muted);font-size:8.5px">via ${midNode.id} →</span>
          <span>${farNode.title}</span>
        </span>
        <span class="pr-cos mono">cos ${score.toFixed(2)}</span>
      </button>`,
    )
    .join("");
}
