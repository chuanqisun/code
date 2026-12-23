// =========================================================================
// Semantic Zoom Reveal Engine
// Zero-shift text print-out + number/bar/radar bloom per @container tier.
// =========================================================================

const REVEAL_HYST = 8;
const REVEAL_TIERS = [
  { key: "t1", w: 136, h: 54 },
  { key: "t15", w: 168, h: 88 },
  { key: "t2", w: 190, h: 124, hideInFull: true },
  { key: "t3", w: 244, h: 186, hideInFull: true },
  { key: "t35", w: 244, h: 256, hideInFull: true },
  { key: "t37", w: 244, h: 325, hideInFull: true },
  { key: "t38", w: 244, h: 362, hideInFull: true },
  { key: "t4", w: 295, h: 420 },
  { key: "t4p", w: 295, h: 680, altW: 680, altH: 520 },
];

export function createRevealEngine() {
  const reducedMotion = Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const activeNodes = new Set();

  function initCard(el, n) {
    const tracks = { t1: [], t15: [], t2: [], t3: [], t35: [], t37: [], t38: [], t4: [], t4p: [] };
    const push = (arr, tr) => {
      if (tr) arr.push(tr);
    };

    push(tracks.t1, makeTextTrack(el.querySelector(".c-title"), 0, 170));
    push(tracks.t1, makeNumTrack(el.querySelector(".c-sigma"), 0, 220));
    push(tracks.t1, makeNumTrack(el.querySelector(".c-dom-axis"), 20, 220));

    push(tracks.t15, makeTextTrack(el.querySelector(".c-claim"), 0, 260));

    push(tracks.t2, makeTextTrack(el.querySelector(".basis-head > span:first-child"), 0, 140));
    push(tracks.t2, makeNumTrack(el.querySelector(".basis-eq"), 15, 250));
    el.querySelectorAll(".basis-bars .b-col").forEach((col, i) => {
      const d = 15 + i * 24;
      push(tracks.t2, makeBarTrack(col.querySelector(".b-track > i"), d, 260));
      push(tracks.t2, makeNumTrack(col.querySelector(".b-lbl > span:last-child"), d, 260));
    });

    el.querySelectorAll(".factor-list .f-row").forEach((row, i) => {
      const d = i * 32;
      push(tracks.t3, makeTextTrack(row.querySelector(".f-name"), d, 165));
      push(tracks.t3, makeBarTrack(row.querySelector(".f-bar > i"), d + 15, 280));
      push(tracks.t3, makeNumTrack(row.querySelector(".f-wt"), d + 15, 280));
    });
    push(tracks.t3, makeTextTrack(el.querySelector(".c-foot > span:first-child"), 55, 165));
    push(tracks.t3, makeNumTrack(el.querySelector(".c-foot .c-deg"), 55, 230));

    push(tracks.t35, makeTextTrack(el.querySelector(".c-conduits-mid .cm-head > span:first-child"), 0, 130));
    push(tracks.t35, makeNumTrack(el.querySelector(".c-conduits-mid .cm-head > span:last-child"), 15, 220));
    el.querySelectorAll(".c-conduits-mid .cm-row").forEach((row, i) => {
      const d = i * 30;
      push(tracks.t35, makeFadeTrack(row, d, 90));
      push(tracks.t35, makeTextTrack(row.querySelector(".cm-left > span:last-child"), d + 10, 155));
      push(tracks.t35, makeNumTrack(row.querySelector(".cm-wt"), d + 15, 240));
    });

    el.querySelectorAll(".c-conduits-mid .cm-mech").forEach((mech, i) => {
      push(tracks.t37, makeTextTrack(mech, i * 26, 180));
    });

    push(tracks.t38, makeTextTrack(el.querySelector(".c-peers-mid .cm-head > span:first-child"), 0, 130));
    push(tracks.t38, makeNumTrack(el.querySelector(".c-peers-mid .cm-head > span:last-child"), 10, 230));
    el.querySelectorAll(".c-peers-mid .peer-row").forEach((row, i) => {
      const d = i * 34;
      push(tracks.t38, makeFadeTrack(row, d, 90));
      push(tracks.t38, makeTextTrack(row.querySelector(".pr-left > span:last-child"), d + 10, 160));
      push(tracks.t38, makeNumTrack(row.querySelector(".pr-cos"), d + 15, 240));
    });

    push(tracks.t4, makeTextTrack(el.querySelector(".c-full-deck"), 0, 155));
    el.querySelectorAll(".c-full .full-section:not(.full-peers-section):not(.full-2hop-section)").forEach((sec, s) => {
      const d = 10 + s * 35;
      push(tracks.t4, makeTextTrack(sec.querySelector(".full-sec-head > span:first-child"), d, 155));
      push(tracks.t4, makeNumTrack(sec.querySelector(".full-sec-head > span:last-child"), d + 15, 270));
    });
    push(tracks.t4, makeRadarTrack(el.querySelector(".radar-svg"), n, 20, 330));
    el.querySelectorAll(".full-basis-rows .fb-row").forEach((row, i) => {
      const d = 20 + i * 26;
      push(tracks.t4, makeTextTrack(row.querySelector(".fb-name"), d, 155));
      push(tracks.t4, makeBarTrack(row.querySelector(".fb-track > i"), d + 10, 310));
      push(tracks.t4, makeNumTrack(row.querySelector(".fb-val"), d + 10, 310));
    });
    el.querySelectorAll(".full-factors .f-row").forEach((row, i) => {
      const d = 55 + i * 34;
      push(tracks.t4, makeTextTrack(row.querySelector(".f-name"), d, 165));
      push(tracks.t4, makeBarTrack(row.querySelector(".f-bar > i"), d + 15, 310));
      push(tracks.t4, makeNumTrack(row.querySelector(".f-wt"), d + 15, 310));
    });
    el.querySelectorAll(".conduit-list .conduit-jump").forEach((row, i) => {
      const d = 40 + i * 28;
      push(tracks.t4, makeFadeTrack(row, d, 90));
      push(tracks.t4, makeTextTrack(row.querySelector(".cj-title > span:last-child"), d + 10, 160));
      push(tracks.t4, makeTextTrack(row.querySelector(".cj-mech"), d + 30, 185));
      push(tracks.t4, makeNumTrack(row.querySelector(".cj-metrics"), d + 15, 265));
    });
    push(tracks.t4, makeTextTrack(el.querySelector(".full-foot > span:first-child"), 100, 175));

    el.querySelectorAll(".full-peers-section, .full-2hop-section").forEach((sec, s) => {
      const base = s * 45;
      push(tracks.t4p, makeTextTrack(sec.querySelector(".full-sec-head > span:first-child"), base, 150));
      sec.querySelectorAll(".peer-row").forEach((row, i) => {
        const d = base + 15 + i * 26;
        push(tracks.t4p, makeFadeTrack(row, d, 90));
        push(tracks.t4p, makeTextTrack(row.querySelector(".pr-left > span:last-child"), d + 10, 160));
        push(tracks.t4p, makeNumTrack(row.querySelector(".pr-cos"), d + 15, 250));
      });
    });

    n._rev = { tracks, visible: {}, running: new Map() };
  }

  function resetCard(n) {
    if (!n || !n._rev) return;
    const rev = n._rev;
    for (const key of [...rev.running.keys()]) finishTier(rev, key);
    for (const spec of REVEAL_TIERS) rev.visible[spec.key] = false;
    activeNodes.delete(n);
  }

  function syncNode(n, w, h, nowMs) {
    if (reducedMotion || !n._rev) return;
    const rev = n._rev;
    const inFull = w >= 295 && h >= 420;
    for (let i = 0; i < REVEAL_TIERS.length; i++) {
      const spec = REVEAL_TIERS[i];
      const isVis = (w >= spec.w && h >= spec.h) || (spec.altW ? w >= spec.altW && h >= spec.altH : false);
      const wasVis = Boolean(rev.visible[spec.key]);
      if (isVis && !wasVis) {
        rev.visible[spec.key] = true;
        if (inFull && spec.hideInFull) continue;
        const list = rev.tracks[spec.key];
        if (list && list.length) {
          rev.running.set(spec.key, nowMs);
          for (let j = 0; j < list.length; j++) applyTrack(list[j], 0);
          activeNodes.add(n);
        }
      } else if (!isVis && wasVis) {
        const inHyst =
          (w >= spec.w - REVEAL_HYST && h >= spec.h - REVEAL_HYST) ||
          (spec.altW ? w >= spec.altW - REVEAL_HYST && h >= spec.altH - REVEAL_HYST : false);
        if (!inHyst) {
          rev.visible[spec.key] = false;
          if (rev.running.has(spec.key)) finishTier(rev, spec.key);
        }
      }
    }
  }

  function step(nowMs) {
    if (!activeNodes.size) return;
    for (const n of activeNodes) {
      const rev = n._rev;
      for (const [key, startMs] of [...rev.running.entries()]) {
        const elapsed = nowMs - startMs;
        const list = rev.tracks[key];
        let done = true;
        for (let i = 0; i < list.length; i++) {
          if (!applyTrack(list[i], elapsed)) done = false;
        }
        if (done) rev.running.delete(key);
      }
      if (!rev.running.size) activeNodes.delete(n);
    }
  }

  return { initCard, resetCard, syncNode, step };
}

// ---- Low-level Pure Track Builders & Steppers ----

const easeOutQuad = (t) => 1 - (1 - t) * (1 - t);
const easeOutQuart = (t) => 1 - Math.pow(1 - t, 4);

function makeTextTrack(el, delay, dur) {
  if (!el) return null;
  const full = el.textContent || "";
  if (!full.trim()) return null;
  return { kind: "text", el, full, delay, dur, mounted: false, visNode: null, headNode: null, hideNode: null, lastK: -1 };
}

function makeNumTrack(el, delay, dur) {
  if (!el) return null;
  const full = el.textContent || "";
  const parts = [];
  const re = /([+-]?)(\d+(?:\.\d+)?)/g;
  let lastIdx = 0;
  let hasNum = false;
  let m;
  while ((m = re.exec(full)) !== null) {
    if (m.index > lastIdx) parts.push(full.slice(lastIdx, m.index));
    const dotIdx = m[2].indexOf(".");
    const mag = parseFloat(m[2]);
    parts.push({ val: m[1] === "-" ? -mag : mag, dec: dotIdx >= 0 ? m[2].length - dotIdx - 1 : 0, showPlus: m[1] === "+" });
    hasNum = true;
    lastIdx = re.lastIndex;
  }
  if (!hasNum) return null;
  if (lastIdx < full.length) parts.push(full.slice(lastIdx));
  return { kind: "num", el, full, parts, delay, dur, lastStr: full };
}

function makeBarTrack(el, delay, dur) {
  return el ? { kind: "bar", el, delay, dur, active: false } : null;
}

function makeFadeTrack(el, delay, dur) {
  return el ? { kind: "fade", el, delay, dur, active: false } : null;
}

function makeRadarTrack(svgEl, n, delay, dur) {
  if (!svgEl) return null;
  const poly = svgEl.querySelector(".radar-poly");
  const dots = [...svgEl.querySelectorAll(".radar-dot")];
  if (!poly || dots.length !== 5) return null;
  const pts = n.v.map((val, idx) => {
    const ang = -Math.PI / 2 + (idx * Math.PI * 2) / 5;
    return [60 + Math.cos(ang) * 41 * val, 60 + Math.sin(ang) * 41 * val];
  });
  const finalPoly = pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  return { kind: "radar", poly, dots, pts, finalPoly, delay, dur, stagger: 18, active: false };
}

function finishTier(rev, key) {
  const list = rev.tracks[key];
  if (!list) return;
  for (let i = 0; i < list.length; i++) applyTrack(list[i], 1e9);
  rev.running.delete(key);
}

function applyTrack(tr, elapsed) {
  if (tr.kind === "radar") {
    const totalDur = tr.delay + tr.stagger * 4 + tr.dur;
    if (elapsed >= totalDur) {
      if (tr.active) {
        tr.poly.setAttribute("points", tr.finalPoly);
        for (let i = 0; i < 5; i++) {
          tr.dots[i].setAttribute("cx", tr.pts[i][0].toFixed(1));
          tr.dots[i].setAttribute("cy", tr.pts[i][1].toFixed(1));
        }
        tr.active = false;
      }
      return true;
    }
    const curPts = [];
    for (let i = 0; i < 5; i++) {
      const e = easeOutQuart(Math.max(0, Math.min(1, (elapsed - tr.delay - i * tr.stagger) / tr.dur)));
      const px = 60 + (tr.pts[i][0] - 60) * e;
      const py = 60 + (tr.pts[i][1] - 60) * e;
      curPts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
      tr.dots[i].setAttribute("cx", px.toFixed(1));
      tr.dots[i].setAttribute("cy", py.toFixed(1));
    }
    tr.poly.setAttribute("points", curPts.join(" "));
    tr.active = true;
    return false;
  }

  const p = Math.max(0, Math.min(1, (elapsed - tr.delay) / tr.dur));

  if (tr.kind === "text") {
    if (p >= 1) {
      if (tr.mounted) {
        tr.el.textContent = tr.full;
        tr.mounted = false;
        tr.visNode = tr.headNode = tr.hideNode = null;
        tr.lastK = -1;
      }
      return true;
    }
    const len = tr.full.length;
    const k = p <= 0 ? 0 : Math.min(len, Math.max(1, Math.ceil(easeOutQuad(p) * len)));
    if (!tr.mounted) {
      tr.el.textContent = "";
      tr.visNode = document.createTextNode("");
      const headSpan = document.createElement("span");
      headSpan.className = "pr-head";
      tr.headNode = document.createTextNode("");
      headSpan.appendChild(tr.headNode);
      const hideSpan = document.createElement("span");
      hideSpan.className = "pr-hide";
      tr.hideNode = document.createTextNode(tr.full);
      hideSpan.appendChild(tr.hideNode);
      tr.el.append(tr.visNode, headSpan, hideSpan);
      tr.mounted = true;
      tr.lastK = -1;
    }
    if (k !== tr.lastK) {
      const headLen = k <= 0 ? 0 : len <= 10 ? 1 : Math.min(2, k);
      tr.visNode.nodeValue = tr.full.slice(0, k - headLen);
      tr.headNode.nodeValue = tr.full.slice(k - headLen, k);
      tr.hideNode.nodeValue = tr.full.slice(k);
      tr.lastK = k;
    }
    return false;
  }

  if (tr.kind === "num") {
    if (p >= 1) {
      if (tr.lastStr !== tr.full) {
        tr.el.textContent = tr.full;
        tr.lastStr = tr.full;
      }
      return true;
    }
    const e = p <= 0 ? 0 : easeOutQuart(p);
    let out = "";
    for (let i = 0; i < tr.parts.length; i++) {
      const part = tr.parts[i];
      if (typeof part === "string") {
        out += part;
      } else {
        const cur = part.val * e;
        const magStr = part.dec > 0 ? Math.abs(cur).toFixed(part.dec) : String(Math.round(Math.abs(cur)));
        out += (part.val < 0 ? "-" : part.showPlus ? "+" : "") + magStr;
      }
    }
    if (out !== tr.lastStr) {
      tr.el.textContent = out;
      tr.lastStr = out;
    }
    return false;
  }

  if (tr.kind === "bar") {
    if (p >= 1) {
      if (tr.active) {
        tr.el.style.transform = "";
        tr.active = false;
      }
      return true;
    }
    tr.el.style.transform = `scaleX(${(p <= 0 ? 0 : easeOutQuart(p)).toFixed(4)})`;
    tr.active = true;
    return false;
  }

  if (tr.kind === "fade") {
    if (p >= 1) {
      if (tr.active) {
        tr.el.style.opacity = "";
        tr.active = false;
      }
      return true;
    }
    tr.el.style.opacity = (p <= 0 ? 0 : easeOutQuad(p)).toFixed(3);
    tr.active = true;
    return false;
  }

  return true;
}
