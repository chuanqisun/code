// =========================================================================
// World Canvas & SVG Conduit Renderer
// Crosshair Grid, Layout Architecture Guides & Electricity-Over-Wire Edges.
// =========================================================================

import { BASIS, WORLD_H, WORLD_W } from "./data.js";
import {
  GRID_COLS,
  GRID_COL_W,
  GRID_ROW_H,
  GRID_START_X,
  GRID_START_Y,
  SPECTRA_BASE_H,
  SPECTRA_HEADER_H,
  SUNBURST_RINGS,
  clamp01,
  getSpectraRails,
  isSpectra,
  relZoomOf,
  smoothstep,
} from "./layouts.js";

const GRID_BASE = 18;
const GRID_RATIO = 4;
const GRID_MIN = 11;

export function readThemePalette() {
  const cs = getComputedStyle(document.documentElement);
  return {
    accentRgb: cs.getPropertyValue("--accent-rgb").trim(),
    tensionRgb: cs.getPropertyValue("--tension-rgb").trim(),
    inflowRgb: cs.getPropertyValue("--inflow-rgb").trim(),
    gridRgb: cs.getPropertyValue("--grid-rgb").trim(),
    border: cs.getPropertyValue("--border").trim(),
    borderStrong: cs.getPropertyValue("--border-strong").trim(),
  };
}

export function drawBackgroundAndGuides(ctx, w, h, dpr, state, graph, targets) {
  const { cam, lens, palette, layout, dragNode, dragMoved, dragGridSlot, dragSunburstSnap, activeBasis, fullBlend } = state;
  const { panX, panY, zoom } = cam;

  const k = Math.ceil(Math.log(GRID_MIN / (GRID_BASE * zoom)) / Math.log(GRID_RATIO));
  const minorWorld = GRID_BASE * Math.pow(GRID_RATIO, k);
  const majorWorld = minorWorld * GRID_RATIO;
  const linT = clamp01(Math.log((minorWorld * zoom) / GRID_MIN) / Math.log(GRID_RATIO));
  const t = Math.sqrt(linT);

  const px1 = Math.max(1, Math.round(dpr));
  const arm = Math.round(2 * dpr);
  const span = arm * 2 + px1;

  const invZ = 1 / zoom;
  const wL = -panX * invZ;
  const wT = -panY * invZ;
  const wR = (w / dpr - panX) * invZ;
  const wB = (h / dpr - panY) * invZ;

  const lx = lens.x;
  const ly = lens.y;
  const R = state.lensRadius;
  const R2 = R * R;
  const lStr = lens.strength;

  function refract(sx, sy) {
    if (lStr < 0.02) return { rx: sx, ry: sy, glow: 0 };
    const dx = sx - lx;
    const dy = sy - ly;
    const d2 = dx * dx + dy * dy;
    if (d2 >= R2 || d2 < 1) return { rx: sx, ry: sy, glow: d2 < R2 ? lStr : 0 };
    const d = Math.sqrt(d2);
    const u = 1 - d / R;
    const push = Math.sin(u * Math.PI) * 10 * lStr;
    return { rx: sx + (dx / d) * push, ry: sy + (dy / d) * push, glow: u * u * (3 - 2 * u) * lStr };
  }

  // Minor 1px dots
  const aMin = 0.11 * t;
  if (aMin > 0.01) {
    const sIx = Math.floor(wL / minorWorld), eIx = Math.ceil(wR / minorWorld);
    const sIy = Math.floor(wT / minorWorld), eIy = Math.ceil(wB / minorWorld);
    const baseFill = `rgba(${palette.gridRgb}, ${aMin.toFixed(3)})`;
    ctx.fillStyle = baseFill;
    for (let ix = sIx; ix <= eIx; ix++) {
      const xMaj = ix % GRID_RATIO === 0;
      const sx = ix * minorWorld * zoom + panX;
      for (let iy = sIy; iy <= eIy; iy++) {
        if (xMaj && iy % GRID_RATIO === 0) continue;
        const p = refract(sx, iy * minorWorld * zoom + panY);
        if (p.glow > 0.14) {
          ctx.fillStyle = `rgba(${palette.accentRgb}, ${(aMin + p.glow * 0.22).toFixed(3)})`;
          ctx.fillRect(Math.round(p.rx * dpr), Math.round(p.ry * dpr), px1, px1);
          ctx.fillStyle = baseFill;
        } else {
          ctx.fillRect(Math.round(p.rx * dpr), Math.round(p.ry * dpr), px1, px1);
        }
      }
    }
  }

  // Uniform 5px major (+) crosshairs
  const mSIx = Math.floor(wL / majorWorld), mEIx = Math.ceil(wR / majorWorld);
  const mSIy = Math.floor(wT / majorWorld), mEIy = Math.ceil(wB / majorWorld);
  const aMaj = 0.12 + 0.09 * t;
  const majFill = `rgba(${palette.gridRgb}, ${aMaj.toFixed(3)})`;
  ctx.fillStyle = majFill;
  for (let ix = mSIx; ix <= mEIx; ix++) {
    const sx = ix * majorWorld * zoom + panX;
    for (let iy = mSIy; iy <= mEIy; iy++) {
      const p = refract(sx, iy * majorWorld * zoom + panY);
      const px = Math.round(p.rx * dpr);
      const py = Math.round(p.ry * dpr);
      if (p.glow > 0.08) {
        ctx.fillStyle = `rgba(${palette.accentRgb}, ${(aMaj + p.glow * 0.28).toFixed(3)})`;
        ctx.fillRect(px - arm, py, span, px1);
        ctx.fillRect(px, py - arm, px1, span);
        ctx.fillStyle = majFill;
      } else {
        ctx.fillRect(px - arm, py, span, px1);
        ctx.fillRect(px, py - arm, px1, span);
      }
    }
  }

  // Layout-specific architectural guides
  ctx.save();
  ctx.lineWidth = px1;
  ctx.font = `500 ${Math.round(8.5 * dpr)}px "IBM Plex Mono", monospace`;

  if (layout === "sunburst") {
    const cx = Math.round(((WORLD_W / 2) * zoom + panX) * dpr);
    const cy = Math.round(((WORLD_H / 2) * zoom + panY) * dpr);
    for (let ri = 0; ri < SUNBURST_RINGS.length; ri++) {
      const [rx, ry, lbl] = SUNBURST_RINGS[ri];
      const isTarget = dragNode && dragMoved && dragSunburstSnap && !dragSunburstSnap.isHub && dragSunburstSnap.ring === ri + 1;
      ctx.strokeStyle = isTarget ? `rgba(${palette.accentRgb}, 0.72)` : `rgba(${palette.gridRgb}, 0.16)`;
      ctx.lineWidth = isTarget ? Math.max(1, Math.round(1.5 * dpr)) : px1;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * zoom * dpr, ry * zoom * dpr, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = isTarget ? `rgba(${palette.accentRgb}, 0.92)` : `rgba(${palette.gridRgb}, 0.42)`;
      ctx.fillText(lbl, cx + 6 * dpr, cy - ry * zoom * dpr - 4 * dpr);
    }
    ctx.lineWidth = px1;

    if (dragNode && dragMoved && dragSunburstSnap) {
      if (dragSunburstSnap.isHub) {
        ctx.strokeStyle = `rgba(${palette.accentRgb}, 0.85)`;
        ctx.setLineDash([4 * dpr, 3 * dpr]);
        ctx.beginPath();
        ctx.arc(cx, cy, Math.round(48 * zoom * dpr), 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = `rgba(${palette.accentRgb}, 0.92)`;
        ctx.fillText("DROP TO SET HUB", cx - 42 * dpr, cy - 54 * zoom * dpr);
      } else {
        ctx.strokeStyle = `rgba(${palette.accentRgb}, 0.5)`;
        ctx.setLineDash([3 * dpr, 3 * dpr]);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(Math.round(dragNode.sx * dpr), Math.round(dragNode.sy * dpr));
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    ctx.strokeStyle = `rgba(${palette.gridRgb}, 0.08)`;
    for (let a = 0; a < 12; a++) {
      const ang = (a / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang) * 212 * zoom * dpr, cy + Math.sin(ang) * 352 * zoom * dpr);
      ctx.stroke();
    }
    ctx.fillStyle = `rgba(${palette.gridRgb}, 0.34)`;
    ctx.fillText(
      `HUB: ${state.sunburstCenterId} · DRAG TO ADJUST ORBIT · CLICK/PINCH TO RE-CENTER`,
      Math.round((24 * zoom + panX) * dpr),
      Math.round((768 * zoom + panY) * dpr),
    );
  } else if (layout === "grid") {
    ctx.strokeStyle = `rgba(${palette.gridRgb}, 0.12)`;
    for (let c = 0; c < GRID_COLS; c++) {
      const gx = Math.round(((GRID_START_X + c * GRID_COL_W) * zoom + panX) * dpr);
      ctx.beginPath();
      ctx.moveTo(gx, Math.round((28 * zoom + panY) * dpr));
      ctx.lineTo(gx, Math.round((756 * zoom + panY) * dpr));
      ctx.stroke();
    }
    if (dragNode && dragMoved && dragGridSlot) {
      const sx = ((GRID_START_X + dragGridSlot.col * GRID_COL_W) * zoom + panX) * dpr;
      const sy = ((GRID_START_Y + dragGridSlot.row * GRID_ROW_H) * zoom + panY) * dpr;
      const sw = Math.round(Math.max(106, dragNode.curW) * dpr);
      const sh = Math.round(Math.max(26, dragNode.curH) * dpr);
      ctx.save();
      ctx.strokeStyle = `rgba(${palette.accentRgb}, 0.78)`;
      ctx.fillStyle = `rgba(${palette.accentRgb}, 0.08)`;
      ctx.setLineDash([4 * dpr, 3 * dpr]);
      ctx.fillRect(Math.round(sx - sw / 2), Math.round(sy - sh / 2), sw, sh);
      ctx.strokeRect(Math.round(sx - sw / 2), Math.round(sy - sh / 2), sw, sh);
      ctx.restore();
    }
  } else if (isSpectra(layout)) {
    const viewW = w / dpr;
    const viewH = h / dpr;
    const relZ = relZoomOf(cam);
    const rails = getSpectraRails(viewW, viewH, relZ, fullBlend, panY, graph.nodes.length);
    if (rails.vis > 0.02) {
      const vOp = rails.vis;
      const leftX0 = Math.round(rails.leftRailX * dpr);
      const leftPx = Math.round(rails.leftSpineX * dpr);
      const leftWpx = leftPx - leftX0;
      const rightPx = Math.round(rails.rightX * dpr);
      const rightX1 = Math.round(rails.rightEdgeX * dpr);
      const rightWpx = rightX1 - rightPx;

      const hdrTopPx = Math.round(rails.headerTop * dpr);
      const railTopPx = hdrTopPx + Math.round(SPECTRA_HEADER_H * dpr);
      const railBotPx = Math.min(h, Math.round((rails.listBottom + 8) * dpr));
      const panelH = Math.max(0, railBotPx - hdrTopPx);

      ctx.fillStyle = `rgba(6, 5, 4, ${(0.44 * vOp).toFixed(3)})`;
      ctx.fillRect(leftX0, hdrTopPx, leftWpx, panelH);
      ctx.fillRect(rightPx, hdrTopPx, rightWpx, panelH);

      ctx.strokeStyle = `rgba(${palette.gridRgb}, ${(0.24 * vOp).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(leftPx, hdrTopPx);
      ctx.lineTo(leftPx, railBotPx);
      ctx.moveTo(rightPx, hdrTopPx);
      ctx.lineTo(rightPx, railBotPx);
      ctx.stroke();

      ctx.strokeStyle = `rgba(${palette.gridRgb}, ${(0.12 * vOp).toFixed(3)})`;
      ctx.strokeRect(leftX0, hdrTopPx, leftWpx, panelH);
      ctx.strokeRect(rightPx, hdrTopPx, rightWpx, panelH);

      ctx.strokeStyle = `rgba(${palette.gridRgb}, ${(0.18 * vOp).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(leftX0, railTopPx);
      ctx.lineTo(leftPx, railTopPx);
      ctx.moveTo(rightPx, railTopPx);
      ctx.lineTo(rightX1, railTopPx);
      ctx.stroke();

      const basisTag =
        rails.leftW < 104
          ? activeBasis < 0 ? "σ" : BASIS[activeBasis].sym
          : activeBasis < 0 ? "σ RANK" : `${BASIS[activeBasis].sym} ${BASIS[activeBasis].code}`;
      ctx.fillStyle = `rgba(${palette.accentRgb}, ${(0.76 * vOp).toFixed(3)})`;
      ctx.fillText(`RANK · ${basisTag}`, leftX0 + Math.round(7 * dpr), hdrTopPx + Math.round(16 * dpr));

      const rankNumW = Math.round(20 * dpr);
      const scoreTxtW = rails.leftW >= 104 ? Math.round(26 * dpr) : 0;
      const barZoneRight = leftPx - Math.round(7 * dpr) - scoreTxtW;
      const barZoneLeft = leftX0 + rankNumW + Math.round(6 * dpr);
      const barMax = Math.max(Math.round(22 * dpr), barZoneRight - barZoneLeft);

      for (let s = 0; s <= 4; s++) {
        const gx = Math.round(barZoneRight - (s / 4) * barMax);
        ctx.strokeStyle = `rgba(${palette.gridRgb}, ${((s % 2 === 0 ? 0.14 : 0.07) * vOp).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(gx, railTopPx);
        ctx.lineTo(gx, railBotPx);
        ctx.stroke();
      }

      const modeLabel = rails.rightW < 104 ? `ΣΔH ${Math.round(rails.budget)}` : `ΣΔH ${Math.round(rails.budget)}px`;
      ctx.fillStyle = `rgba(${palette.accentRgb}, ${(0.76 * vOp).toFixed(3)})`;
      ctx.fillText(modeLabel, rightPx + Math.round(7 * dpr), hdrTopPx + Math.round(16 * dpr));

      const rightInnerW = Math.max(Math.round(40 * dpr), rightWpx - Math.round(12 * dpr));
      for (let l = 1; l <= 3; l++) {
        const lxRail = rightPx + Math.round((l / 4) * rightInnerW);
        ctx.strokeStyle = `rgba(${palette.gridRgb}, ${(0.08 * vOp).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(lxRail, railTopPx);
        ctx.lineTo(lxRail, railBotPx);
        ctx.stroke();
      }

      ctx.save();
      ctx.beginPath();
      ctx.rect(leftX0 - Math.round(4 * dpr), railTopPx, rightX1 - leftX0 + Math.round(8 * dpr), Math.max(0, railBotPx - railTopPx));
      ctx.clip();

      const activeNodeId = (dragNode && dragMoved ? dragNode.id : null) || state.listActiveId || state.lastActiveId;
      const activeNbrSet = activeNodeId ? graph.neighbors.get(activeNodeId) : null;
      for (const n of graph.nodes) {
        if (n.sy + n.curH / 2 < rails.headerTop + SPECTRA_HEADER_H - 4 || n.sy - n.curH / 2 > viewH + 4) continue;
        const tInfo = targets.get(n.id);
        const py = Math.round(n.sy * dpr);
        const isHi = n.att > 0.45;
        const isNbr = Boolean(activeNbrSet && activeNbrSet.has(n.id));
        const rowAlpha = (isHi ? 0.94 : isNbr ? 0.68 : 0.36) * vOp;
        const rgb = n.tension ? palette.tensionRgb : palette.accentRgb;

        if (n.curH > SPECTRA_BASE_H + 3) {
          const topPx = Math.round((n.sy - n.curH / 2 + 1) * dpr);
          const hPx = Math.max(px1 * 2, Math.round((n.curH - 2) * dpr));
          const gAlpha = Math.min(0.88, 0.25 + ((n.curH - SPECTRA_BASE_H) / Math.max(1, rails.budget)) * 0.63) * vOp;
          ctx.fillStyle = `rgba(${rgb}, ${gAlpha.toFixed(3)})`;
          ctx.fillRect(leftPx - Math.round(2.5 * dpr), topPx, Math.round(2.5 * dpr), hPx);
        }

        const scoreVal = typeof n.dispScore === "number" ? n.dispScore : tInfo.score;
        const barW = Math.max(Math.round(3 * dpr), Math.round(scoreVal * barMax));
        const barH = Math.round((isHi ? 3.5 : 2) * dpr);
        ctx.fillStyle = isHi || isNbr ? `rgba(${rgb}, ${rowAlpha.toFixed(3)})` : `rgba(${palette.gridRgb}, ${(0.32 * vOp).toFixed(3)})`;
        ctx.fillRect(barZoneRight - barW, py - Math.round(barH / 2), barW, barH);

        ctx.fillStyle = isHi ? `rgba(${rgb}, ${(0.95 * vOp).toFixed(3)})` : `rgba(${palette.gridRgb}, ${(0.5 * vOp).toFixed(3)})`;
        ctx.fillText(String(tInfo.rank + 1).padStart(2, "0"), leftX0 + Math.round(6 * dpr), py + Math.round(3 * dpr));

        if (scoreTxtW > 0) {
          ctx.fillStyle = isHi ? `rgba(${rgb}, ${(0.92 * vOp).toFixed(3)})` : `rgba(${palette.gridRgb}, ${(0.42 * vOp).toFixed(3)})`;
          ctx.fillText(scoreVal.toFixed(2), barZoneRight + Math.round(4 * dpr), py + Math.round(3 * dpr));
        }

        const cardLeftPx = Math.round((n.sx - n.curW / 2) * dpr);
        const cardRightPx = Math.round((n.sx + n.curW / 2) * dpr);
        ctx.strokeStyle = `rgba(${isHi ? rgb : palette.gridRgb}, ${((isHi ? 0.52 : 0.14) * vOp).toFixed(3)})`;
        ctx.beginPath();
        if (cardLeftPx > leftPx + px1) {
          ctx.moveTo(leftPx, py);
          ctx.lineTo(cardLeftPx - px1, py);
        }
        if (rightPx > cardRightPx + px1) {
          ctx.moveTo(cardRightPx + px1, py);
          ctx.lineTo(rightPx, py);
        }
        ctx.stroke();

        ctx.fillStyle = isHi || isNbr ? `rgba(${rgb}, ${rowAlpha.toFixed(3)})` : `rgba(${palette.gridRgb}, ${(0.34 * vOp).toFixed(3)})`;
        ctx.fillRect(rightPx + Math.round(4 * dpr), py - Math.round(1.5 * dpr), Math.round((isHi ? 7 : 4) * dpr), Math.round(3 * dpr));
      }
      ctx.restore();
    }
  }
  ctx.restore();
}

export function renderEdges(dom, relPillEls, state, graph, activeId, primaryNode, viewW, viewH, relZoom, listRails, nowMs, audio, panForX) {
  const { edges, nodeMap, edgeCosines } = graph;
  const { palette, fullBlend, dragNode, activeSinceMs, edgeFlashed } = state;
  const inSpectra = isSpectra(state.layout);
  const activeAtt = activeId ? (dragNode ? 1 : smoothstep((primaryNode.att - 0.48) / 0.32)) : 0;
  const waveProgress = Math.min(1, (nowMs - activeSinceMs) / 420);

  const dimPaths = [];
  const glowPaths = [];
  const wirePaths = [];
  const sparks = [];

  for (let i = 0; i < edges.length; i++) {
    const [fromId, toId, verb, weight, mechNote] = edges[i];
    const a = nodeMap.get(fromId);
    const b = nodeMap.get(toId);
    const pill = relPillEls[i];

    if (
      Math.max(a.sx, b.sx) < -180 ||
      Math.min(a.sx, b.sx) > viewW + 180 ||
      Math.max(a.sy, b.sy) < -180 ||
      Math.min(a.sy, b.sy) > viewH + 180
    ) {
      pill.style.display = "none";
      continue;
    }

    const dx = b.sx - a.sx;
    const dy = b.sy - a.sy;
    const len = Math.max(1, Math.hypot(dx, dy));

    let mx, my;
    if (inSpectra) {
      const busStart = listRails.rightX + 6;
      const busMax = listRails.rightEdgeX - 8;
      const spanFrac = Math.min(1, Math.abs(dy) / Math.max(120, viewH * 0.82));
      mx = busStart + (busMax - busStart) * (0.28 + 0.68 * spanFrac);
      my = (a.sy + b.sy) / 2;
    } else {
      const bend = Math.min(34, len * 0.13) * (i % 2 === 0 ? 1 : -1);
      mx = (a.sx + b.sx) / 2 - (dy / len) * bend;
      my = (a.sy + b.sy) / 2 + (dx / len) * bend;
    }

    const startX = inSpectra ? listRails.rightX : a.sx;
    const endX = inSpectra ? listRails.rightX : b.sx;
    const dStr = `M ${startX.toFixed(1)} ${a.sy.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)}, ${endX.toFixed(1)} ${b.sy.toFixed(1)}`;
    const isOut = activeId === fromId;
    const isIn = activeId === toId;

    if ((isOut || isIn) && activeAtt > 0.02) {
      const isTens = (isOut && a.tension) || (isIn && b.tension) || (weight < -0.75 && (a.tension || b.tension));
      const rgbStr = isTens ? palette.tensionRgb : isOut ? palette.accentRgb : palette.inflowRgb;
      const stroke = isTens ? "var(--tension)" : isOut ? "var(--accent)" : "var(--inflow)";

      dimPaths.push(`<path d="${dStr}" fill="none" stroke="${stroke}" stroke-width="1" opacity="${(0.24 * activeAtt).toFixed(3)}" />`);
      const dashAttr = `pathLength="100" stroke-dasharray="${Math.max(2, waveProgress * 100).toFixed(1)} 102" stroke-dashoffset="0"`;
      glowPaths.push(`<path d="${dStr}" fill="none" stroke="rgba(${rgbStr}, ${(0.24 * activeAtt).toFixed(3)})" stroke-width="4.5" ${dashAttr} />`);
      wirePaths.push(`<path d="${dStr}" fill="none" stroke="${stroke}" stroke-width="1.6" opacity="${(0.95 * activeAtt).toFixed(3)}" ${dashAttr} />`);

      if (waveProgress >= 0.94 && !edgeFlashed[i]) {
        edgeFlashed[i] = 1;
        if (isOut) {
          b.surge = 0.95;
          const isAuto = state.tourEnabled && !state.pointerInside && !state.lockedNodeId && !dragNode;
          audio.playCapacitiveArrival(b, panForX(b.sx), isAuto);
        } else {
          b.surge = Math.max(b.surge, 0.55);
        }
      }

      const evalBez = (u) => {
        const inv = 1 - u;
        return [inv * inv * startX + 2 * inv * u * mx + u * u * endX, inv * inv * a.sy + 2 * inv * u * my + u * u * b.sy];
      };
      const evalTan = (u) => {
        const tx = 2 * (1 - u) * (mx - startX) + 2 * u * (endX - mx);
        const ty = 2 * (1 - u) * (my - a.sy) + 2 * u * (b.sy - my);
        return (Math.atan2(ty, tx) * 180) / Math.PI;
      };

      if (waveProgress > 0.66 && len >= 60) {
        const [cxp, cyp] = evalBez(0.68);
        sparks.push(
          `<path d="M -4 -3 L 1.5 0 L -4 3" fill="none" stroke="${stroke}" stroke-width="1.5" opacity="${(0.9 * activeAtt).toFixed(3)}" transform="translate(${cxp.toFixed(1)},${cyp.toFixed(1)}) rotate(${evalTan(0.68).toFixed(1)})" />`,
        );
      }

      if (waveProgress < 0.99) {
        const [sx, sy] = evalBez(waveProgress);
        sparks.push(`<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="5" fill="rgba(${rgbStr}, 0.35)" />`);
        sparks.push(`<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="2.5" fill="#ffffff" />`);
      } else {
        for (let pIdx = 0; pIdx < 2; pIdx++) {
          const [sx, sy] = evalBez((nowMs * 0.00058 + i * 0.17 + pIdx * 0.5) % 1);
          sparks.push(`<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="4.2" fill="rgba(${rgbStr}, ${(0.28 * activeAtt).toFixed(3)})" />`);
          sparks.push(`<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="1.9" fill="#ffffff" opacity="${activeAtt.toFixed(3)}" />`);
        }
      }

      if (len >= 84 && !inSpectra) {
        const [lx, ly] = evalBez(0.46);
        const wtSign = weight >= 0 ? `+${weight.toFixed(2)}` : `${weight.toFixed(2)}`;
        let html = `<span class="r-top"><span>${isOut ? "→" : "←"} ${verb}</span>`;
        if (relZoom >= 1.3 || len >= 165) html += `<span class="r-wt">${wtSign}</span>`;
        if (relZoom >= 1.75 && len >= 180) html += `<span class="r-cos">cos ${edgeCosines[i].toFixed(2)}</span>`;
        html += "</span>";
        if (relZoom >= 1.85 && len >= 180) html += `<span class="r-note">${mechNote}</span>`;
        syncEdgePill(pill, html, `rel-pill mono ${isTens ? "is-tension" : isOut ? "is-out" : "is-in"}`, lx, ly, activeAtt.toFixed(3));
      } else {
        pill.style.display = "none";
      }
    } else {
      dimPaths.push(`<path d="${dStr}" fill="none" stroke="var(--edge-dim)" stroke-width="1" opacity="${inSpectra ? 0.35 : 0.85}" />`);
      if (relZoom >= 1.7 && len >= 160 && !inSpectra) {
        const lx = 0.25 * startX + 0.5 * mx + 0.25 * endX;
        const ly = 0.25 * a.sy + 0.5 * my + 0.25 * b.sy;
        const wtSign = weight >= 0 ? `+${weight.toFixed(2)}` : `${weight.toFixed(2)}`;
        const html = `<span class="r-top"><span>${verb}</span><span class="r-wt">${wtSign}</span></span>${relZoom >= 2.05 ? `<span class="r-note">${mechNote}</span>` : ""}`;
        syncEdgePill(pill, html, "rel-pill mono", lx, ly, "0.72");
      } else {
        pill.style.display = "none";
      }
    }
  }

  const svgHtml = fullBlend > 0.96 ? "" : dimPaths.join("") + glowPaths.join("") + wirePaths.join("") + sparks.join("");
  if (dom.edgesSvg._html !== svgHtml) dom.edgesSvg.innerHTML = dom.edgesSvg._html = svgHtml;
  const edgeOp = (1 - smoothstep((fullBlend - 0.15) / 0.7)).toFixed(3);
  if (dom.edgesSvg._op !== edgeOp) dom.edgesSvg.style.opacity = dom.edgesSvg._op = edgeOp;
  const lblOp = (1 - smoothstep((fullBlend - 0.05) / 0.45)).toFixed(3);
  if (dom.edgeLabelsLayer._op !== lblOp) dom.edgeLabelsLayer.style.opacity = dom.edgeLabelsLayer._op = lblOp;
}

// ---- Low-level Edge Callout Sync ----

function syncEdgePill(pill, html, cls, lx, ly, opacity) {
  if (pill._html !== html) pill.innerHTML = pill._html = html;
  if (pill._cls !== cls) pill.className = pill._cls = cls;
  pill.style.display = "flex";
  pill.style.left = `${Math.round(lx)}px`;
  pill.style.top = `${Math.round(ly)}px`;
  pill.style.opacity = opacity;
}
