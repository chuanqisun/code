// =========================================================================
// Attention Field, Conserved-Height Spectra Fluid ODE & Spatial Parting
// Pure simulation step separated from top-level app orchestration.
// =========================================================================

import {
  SPECTRA_BASE_H,
  SPECTRA_GAP,
  clamp01,
  clampCardToViewport,
  computeBoundedPan,
  getSpectraRails,
  isSpectra,
  relZoomOf,
  sampleTour,
  smoothstep,
} from "./layouts.js";

export function stepPhysics({ dt, nowMs, viewW, viewH, targets, contentBounds, state, graph, interaction, audio }) {
  const { cam, lens } = state;
  const { nodes, nodeMap, neighbors } = graph;
  const inSpectra = isSpectra(state.layout);

  if (!state.panning && !state.dragNode) {
    const bounded = computeBoundedPan(
      cam.targetPanX,
      cam.targetPanY,
      cam.targetZoom,
      cam.baseScale,
      state.layout,
      viewW,
      viewH,
      contentBounds,
      nodes.length,
    );
    const relTargetZ = relZoomOf(cam, true);
    const pullAlpha = 1 - Math.exp(-(relTargetZ <= 1.03 ? 13.5 : 10.5) * dt);
    cam.targetPanX += (bounded.panX - cam.targetPanX) * pullAlpha;
    cam.targetPanY += (bounded.panY - cam.targetPanY) * pullAlpha;
  }

  const camLerp = 1 - Math.exp(-22 * dt);
  if (!state.panning) {
    cam.zoom += (cam.targetZoom - cam.zoom) * camLerp;
    cam.panX += (cam.targetPanX - cam.panX) * camLerp;
    cam.panY += (cam.targetPanY - cam.panY) * camLerp;
  } else if (Math.abs(cam.targetZoom - cam.zoom) > 1e-5) {
    const prevZ = cam.zoom;
    cam.zoom += (cam.targetZoom - cam.zoom) * camLerp;
    if (!inSpectra) {
      const ratio = cam.zoom / Math.max(1e-5, prevZ);
      cam.panX = state.zoomPivot.x - (state.zoomPivot.x - cam.panX) * ratio;
      cam.panY = state.zoomPivot.y - (state.zoomPivot.y - cam.panY) * ratio;
      cam.targetPanX = cam.panX;
      cam.targetPanY = cam.panY;
    }
  }
  if (inSpectra) cam.panX = cam.targetPanX = 0;

  const relZoom = relZoomOf(cam);
  const zoomLevel = smoothstep((relZoom - 1.15) / 2.05);
  const dockBloom = inSpectra ? clamp01((relZoom - 1.05) / 2.55) : 0;
  const growProgress = clamp01((relZoom - (inSpectra ? 2.15 : 1.08)) / (inSpectra ? 1.55 : 3.92));
  const sizeBlend = inSpectra ? smoothstep(growProgress) : Math.pow(growProgress, 1.18);
  const centerBlend = inSpectra ? smoothstep((relZoom - 2.65) / 0.95) : smoothstep((growProgress - 0.14) / 0.78);
  state.fullBlend = inSpectra ? smoothstep((relZoom - 2.15) / 1.15) : smoothstep((growProgress - 0.34) / 0.58);

  const listRails = inSpectra ? getSpectraRails(viewW, viewH, relZoom, state.fullBlend, cam.panY, nodes.length) : null;

  // Lens position update (Right/Drag hand or mouse owns pointer; solo Zoom hand gently aims lens)
  const zoomLensActive = !state.pointerInside && !state.panning && state.gesture.running && state.gesture.zoomHand.present;
  if (state.dragNode && state.dragMoved) {
    lens.targetStrength = 1;
  } else if (state.lockedNodeId) {
    if (listRails) {
      const ln = nodeMap.get(state.lockedNodeId);
      const lt = targets.get(state.lockedNodeId);
      lens.tx = listRails.colCenterX;
      lens.ty = ln && ln.inited ? ln.sy : listRails.listTop + ((lt.rank + 0.5) / nodes.length) * listRails.totalH;
    } else {
      const lt = targets.get(state.lockedNodeId);
      lens.tx = lt.wx * cam.zoom + cam.panX;
      lens.ty = lt.wy * cam.zoom + cam.panY;
    }
    lens.targetStrength = 1;
  } else if (zoomLensActive) {
    lens.tx = state.gesture.zoomHand.x;
    lens.ty = state.gesture.zoomHand.y;
    lens.targetStrength = 1;
  } else if (state.tourEnabled && !state.pointerInside && !state.panning) {
    const tp = sampleTour(nowMs, targets, cam, nodes.length, listRails);
    lens.tx = tp.x;
    lens.ty = tp.y;
    lens.targetStrength = 1;
  } else {
    lens.targetStrength = state.pointerInside && !state.panning ? 1 : 0;
  }

  if (((state.pointerInside || zoomLensActive) && !state.lockedNodeId && !state.panning) || (state.dragNode && state.dragMoved)) {
    lens.x = lens.tx;
    lens.y = lens.ty;
  } else {
    const la = 1 - Math.exp(-state.attSpeed * 1.4 * dt);
    lens.x += (lens.tx - lens.x) * la;
    lens.y += (lens.ty - lens.y) * la;
  }
  lens.strength += (lens.targetStrength - lens.strength) * (1 - Math.exp(-16 * dt));

  // Open-loop radial attention field measured on static baseline (zero feedback oscillation)
  const zoomGestureActive = Boolean(state.zoomFocusId && nowMs < state.zoomFocusUntil);
  if (state.hoveredNodeId && !interaction.isPointInNode(nodeMap.get(state.hoveredNodeId), lens.x, lens.y, 4)) {
    state.hoveredNodeId = null;
  }
  const directHoverId =
    !state.panning && !state.dragNode && state.pointerInside ? state.hoveredNodeId || interaction.findHoveredNodeAt(lens.x, lens.y) : null;
  const immOnZoom = inSpectra ? 2.22 : 1.24;
  const immOffZoom = inSpectra ? 2.08 : 1.16;

  const R = state.lensRadius;
  const rawProxs = new Array(nodes.length);
  let maxProx = 0;
  let sumExp = 0;
  let bestRadialId = null;
  let bestRadialProx = 0;
  let curImmRadialProx = 0;

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const tInfo = targets.get(n.id);
    const dRad = inSpectra ? Math.abs(n.sy - lens.y) * 1.25 : Math.hypot(tInfo.wx * cam.zoom + cam.panX - lens.x, tInfo.wy * cam.zoom + cam.panY - lens.y);
    const radialProx = smoothstep(1 - dRad / R) * lens.strength;
    if (radialProx > bestRadialProx) {
      bestRadialProx = radialProx;
      bestRadialId = n.id;
    }
    if (n.id === state.immersionNodeId) curImmRadialProx = radialProx;

    let prox;
    if (state.immersionNodeId && state.fullBlend > 0.2) prox = n.id === state.immersionNodeId ? 1 : 0;
    else if (state.dragNode && state.dragMoved) prox = n === state.dragNode ? 1 : 0;
    else if (zoomGestureActive) prox = n.id === state.zoomFocusId ? 1 : Math.max(0, 1 - dRad / (R * 1.05)) * 0.25;
    else if (state.lockedNodeId) prox = n.id === state.lockedNodeId ? 1 : Math.max(0, 1 - dRad / (R * 1.05)) * 0.35;
    else prox = radialProx;

    rawProxs[i] = prox;
    if (prox > maxProx) maxProx = prox;
    sumExp += Math.exp(prox * 10.5);
  }

  if (relZoom >= immOnZoom && !(state.dragNode && state.dragMoved)) {
    if (!state.immersionNodeId) {
      state.immersionNodeId =
        (zoomGestureActive && state.zoomFocusId) ||
        (state.gesture.zoomHand.present && state.gesture.zoomHand.targetNodeId) ||
        state.lockedNodeId ||
        (inSpectra && state.listActiveId) ||
        bestRadialId ||
        directHoverId ||
        state.lastActiveId ||
        nodes[0].id;
    } else if (state.fullBlend < 0.2 && !state.lockedNodeId && !zoomGestureActive && (state.pointerInside || zoomLensActive)) {
      if (bestRadialId && bestRadialProx > curImmRadialProx + 0.14 && bestRadialId !== state.immersionNodeId) {
        state.immersionNodeId = bestRadialId;
      }
    }
  } else if (relZoom < immOffZoom) {
    state.immersionNodeId = null;
  }

  const nowImmersed = inSpectra ? centerBlend >= 0.84 : sizeBlend >= 0.84;
  if (nowImmersed !== state.wasImmersed) {
    state.wasImmersed = nowImmersed;
    audio.playPanelDock(nowImmersed);
  }

  const attLerp = 1 - Math.exp(-state.attSpeed * dt);
  const posLerp = 1 - Math.exp(-state.attSpeed * 1.15 * dt);
  const surgeDecay = Math.exp(-5.5 * dt);

  if (inSpectra) updateSpectraActiveId(state, graph, nowMs, viewW, relZoom, dockBloom, listRails, targets, zoomGestureActive);

  let primaryNode = null;
  let bestAtt = 0;

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const isImmersing = state.immersionNodeId === n.id && (inSpectra ? centerBlend > 0.001 || growProgress > 0.001 : growProgress > 0.001);
    const share = Math.exp(rawProxs[i] * 10.5) / Math.max(1e-6, sumExp);
    const targetAtt = inSpectra
      ? n.id === state.listActiveId || isImmersing ? 1 : 0
      : isImmersing || (state.dragNode === n && state.dragMoved) || state.lockedNodeId === n.id || (zoomGestureActive && state.zoomFocusId === n.id)
        ? 1
        : Math.min(1, rawProxs[i] * 0.46 + share * maxProx * 0.74);

    n.att += (targetAtt - n.att) * attLerp;
    n.surge *= surgeDecay;
    if (n.surge < 0.01) n.surge = 0;
    n.detail = inSpectra ? n.att : 1 - (1 - zoomLevel) * (1 - n.att);

    if (!inSpectra) {
      const peerScale = 1 + Math.min(0.28, Math.max(0, relZoom - 1.05) * 0.16);
      let wBox = 106 + (282 * peerScale - 106) * Math.pow(n.detail, 0.9);
      let hBox = 26 + (238 * peerScale - 26) * Math.pow(n.detail, 1.1);
      if (isImmersing) {
        const baseW = Math.max(wBox, 106 + 176 * Math.pow(n.detail, 0.9));
        const baseH = Math.max(hBox, 26 + 212 * Math.pow(n.detail, 1.1));
        wBox = Math.max(wBox, baseW + (viewW - baseW) * sizeBlend);
        hBox = Math.max(hBox, baseH + (viewH - baseH) * sizeBlend);
      }
      n.curW = wBox;
      n.curH = hBox;
    }

    if (n.att > bestAtt) {
      bestAtt = n.att;
      primaryNode = n;
    }
  }

  if (inSpectra) {
    stepSpectraPositions(state, graph, dt, nowMs, viewW, viewH, dockBloom, centerBlend, posLerp, listRails, targets);
  } else {
    stepSpatialPositions(state, graph, viewW, viewH, growProgress, sizeBlend, centerBlend, posLerp, targets, primaryNode, neighbors);
  }

  return { relZoom, listRails, primaryNode, growProgress, sizeBlend, centerBlend };
}

// ---- Low-level Spectra Fluid & Spatial Parting Solvers ----

function updateSpectraActiveId(state, graph, nowMs, viewW, relZoom, dockBloom, listRails, targets, zoomGestureActive) {
  const { nodes, nodeMap } = graph;
  const { lens } = state;

  if (state.immersionNodeId) state.listActiveId = state.immersionNodeId;
  else if (zoomGestureActive) state.listActiveId = state.zoomFocusId;
  else if (state.lockedNodeId) state.listActiveId = state.lockedNodeId;
  else if (nowMs - state.basisChangedMs < 480) return;
  else if ((state.pointerInside || (state.gesture.running && state.gesture.zoomHand.present)) && !state.panning) {
    const bloomHalf = (viewW - listRails.cardW) * Math.pow(dockBloom, 1.15) * 0.5;
    const inX =
      lens.x >= Math.min(listRails.leftRailX - 20, listRails.cardLeft - bloomHalf - 8) &&
      lens.x <= Math.max(listRails.rightEdgeX + 20, listRails.cardRight + bloomHalf + 8);
    const inY = lens.y >= listRails.listTop - 14 && lens.y <= listRails.listBottom + 14;
    if (!inX || !inY) {
      if (relZoom <= 1.05) state.listActiveId = null;
      return;
    }
    const cur = state.listActiveId ? nodeMap.get(state.listActiveId) : null;
    if (cur && cur.inited && lens.y >= cur.sy - cur.curH / 2 - 1.5 && lens.y <= cur.sy + cur.curH / 2 + 1.5) return;

    let picked = null;
    let bestDist = Infinity;
    for (const n of nodes) {
      const top = n.inited ? n.sy - n.curH / 2 : listRails.listTop + targets.get(n.id).rank * (SPECTRA_BASE_H + SPECTRA_GAP);
      const bot = n.inited ? n.sy + n.curH / 2 : top + SPECTRA_BASE_H;
      if (lens.y >= top - 2 && lens.y <= bot + 2) {
        picked = n.id;
        break;
      }
      const d = Math.abs(lens.y - (top + bot) / 2);
      if (d < bestDist) {
        bestDist = d;
        picked = n.id;
      }
    }
    state.listActiveId = picked;
  } else if (state.tourEnabled && !state.pointerInside && !state.panning) {
    let bestId = null;
    let bestD = Infinity;
    for (const n of nodes) {
      const ny = n.inited ? n.sy : listRails.listTop + ((targets.get(n.id).rank + 0.5) / nodes.length) * listRails.totalH;
      const d = Math.abs(ny - lens.y);
      if (d < bestD) {
        bestD = d;
        bestId = n.id;
      }
    }
    state.listActiveId = bestId;
  } else if (relZoom <= 1.05) {
    state.listActiveId = null;
  }
}

function stepSpectraPositions(state, graph, dt, nowMs, viewW, viewH, dockBloom, centerBlend, posLerp, listRails, targets) {
  const ordered = [...graph.nodes].sort((a, b) => targets.get(a.id).rank - targets.get(b.id).rank);
  const N = ordered.length;
  const activeRank = state.listActiveId ? ordered.findIndex((m) => m.id === state.listActiveId) : -1;
  const sortElapsed = nowMs - state.basisChangedMs;
  const morphBlend =
    state.dragNode && state.dragMoved
      ? 0
      : Math.min(smoothstep((nowMs - state.layoutChangedMs - 140) / 280), smoothstep((sortElapsed - 360) / 200));
  const glideLerp = sortElapsed < 560 || (state.dragNode && state.dragMoved) ? 1 - Math.exp(-11.5 * dt) : posLerp;
  const scoreLerp = 1 - Math.exp(-10 * dt);
  const activeExtraW = (viewW - listRails.cardW) * Math.pow(dockBloom, 1.15);

  const T = new Float64Array(N);
  if (activeRank >= 0) T[activeRank] = 1.0;
  else T.fill(1 / N);

  for (let i = 0; i < N; i++) {
    if (typeof ordered[i].fluidMass !== "number") ordered[i].fluidMass = 1 / N;
  }

  if (!(state.dragNode && state.dragMoved) && activeRank >= 0 && state.prevFluidRank >= 0 && Math.abs(activeRank - state.prevFluidRank) > 1) {
    const lo = Math.min(activeRank, state.prevFluidRank);
    const hi = Math.max(activeRank, state.prevFluidRank);
    const span = hi - lo;
    const wake = Math.min(0.055, 0.16 / span);
    for (let i = lo + 1; i < hi; i++) {
      const prog = (i - lo) / span;
      ordered[i].fluidMass += wake * (0.45 + 0.55 * (activeRank > state.prevFluidRank ? prog : 1 - prog));
    }
  }
  state.prevFluidRank = activeRank;

  const fluidLerp = 1 - Math.exp(-Math.max(6.5, state.attSpeed * 0.56) * dt);
  let mSum = 0;
  for (let i = 0; i < N; i++) {
    const m = ordered[i].fluidMass + (T[i] - ordered[i].fluidMass) * fluidLerp;
    ordered[i].fluidMass = m < 1e-5 ? 0 : m;
    mSum += ordered[i].fluidMass;
  }
  if (mSum <= 1e-9) {
    for (let i = 0; i < N; i++) ordered[i].fluidMass = T[i];
    mSum = 1;
  }

  const activeNbrSet = state.listActiveId ? graph.neighbors.get(state.listActiveId) : null;
  let accY = listRails.listTop;
  for (let i = 0; i < N; i++) {
    const n = ordered[i];
    const mass = n.fluidMass / mSum;
    n.fluidMass = mass;
    const isImmersing = state.immersionNodeId === n.id && centerBlend > 0.001;
    const exactH = SPECTRA_BASE_H + listRails.budget * mass;
    const pxTop = Math.round(accY);
    const baseH = Math.max(SPECTRA_BASE_H, Math.round(accY + exactH) - pxTop);
    accY += exactH + SPECTRA_GAP;

    const rowBloom = activeExtraW * smoothstep((mass - 0.12) / 0.88);
    let hBox = baseH;
    let ty = pxTop + baseH / 2;
    if (isImmersing) {
      hBox += (viewH - hBox) * centerBlend;
      ty = ty * (1 - centerBlend) + (viewH / 2) * centerBlend;
    }

    n.curW = listRails.cardW + rowBloom;
    n.curH = hBox;
    n.isBlooming = rowBloom > 4 && centerBlend < 0.92;
    n.listDepthT = !state.listActiveId || n.id === state.listActiveId || (activeNbrSet && activeNbrSet.has(n.id)) ? 0 : 0.65;
    const targetScore = targets.get(n.id).score;
    n.dispScore = typeof n.dispScore === "number" ? n.dispScore + (targetScore - n.dispScore) * scoreLerp : targetScore;

    if (!(state.dragNode === n && state.dragMoved)) {
      if (!n.inited) {
        n.sx = listRails.colCenterX;
        n.sy = ty;
        n.sortVel = 0;
        n.inited = true;
      } else if (morphBlend < 0.99) {
        const a = glideLerp + (1 - glideLerp) * morphBlend;
        n.sortVel = ty - n.sy;
        n.sx += (listRails.colCenterX - n.sx) * a;
        n.sy += (ty - n.sy) * a;
      } else {
        n.sx = listRails.colCenterX;
        n.sy = ty;
        n.sortVel = 0;
      }
    }
  }
}

function stepSpatialPositions(state, graph, viewW, viewH, growProgress, sizeBlend, centerBlend, posLerp, targets, primaryNode, neighbors) {
  const { nodes, nodeMap } = graph;
  const { cam, dragNode, dragMoved } = state;

  const focalNode =
    (dragNode && dragMoved ? dragNode : null) ||
    (state.immersionNodeId && growProgress > 0.001 ? nodeMap.get(state.immersionNodeId) : null) ||
    (primaryNode && primaryNode.att > 0.35 ? primaryNode : null);

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    n.listDepthT = 0;
    n.isBlooming = false;
    n.sortVel = 0;
    const tInfo = targets.get(n.id);
    const isImmersing = state.immersionNodeId === n.id && growProgress > 0.001;

    if (dragNode === n && dragMoved) {
      n._tx = n.sx;
      n._ty = n.sy;
      continue;
    }

    const bx = tInfo.wx * cam.zoom + cam.panX;
    const by = tInfo.wy * cam.zoom + cam.panY;
    let tx = bx;
    let ty = by;

    if (dragNode && dragMoved && neighbors.get(dragNode.id).has(n.id)) {
      tx += (dragNode.sx - bx) * 0.14;
      ty += (dragNode.sy - by) * 0.14;
    }

    if (n.att > 0.32 || isImmersing) {
      const pad = Math.round(14 * (1 - sizeBlend));
      const [cx, cy] = clampCardToViewport(tx, ty, n.curW, n.curH, pad, viewW - pad, pad, viewH - pad);
      const visPull = isImmersing ? 1 : smoothstep((n.att - 0.32) / 0.36);
      tx = tx * (1 - visPull) + cx * visPull;
      ty = ty * (1 - visPull) + cy * visPull;
    }

    if (isImmersing) {
      tx = tx * (1 - centerBlend) + (viewW / 2) * centerBlend;
      ty = ty * (1 - centerBlend) + (viewH / 2) * centerBlend;
    }

    n._tx = tx;
    n._ty = ty;
  }

  const sepFade = 1 - smoothstep((state.fullBlend - 0.05) / 0.65);
  if (focalNode && sepFade > 0.01) {
    const fx = focalNode._tx;
    const fy = focalNode._ty;
    const strength = (state.immersionNodeId === focalNode.id && growProgress > 0.001 ? 1 : smoothstep((focalNode.att - 0.2) / 0.55)) * sepFade;
    if (strength > 0.005) {
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (n === focalNode || (dragNode === n && dragMoved)) continue;
        let dx = n._tx - fx;
        let dy = n._ty - fy;
        if (Math.hypot(dx, dy) < 1) {
          const ang = i * 2.39996;
          dx = Math.cos(ang);
          dy = Math.sin(ang);
        }
        const reqX = (focalNode.curW + n.curW) * 0.5 + 10;
        const reqY = (focalNode.curH + n.curH) * 0.5 + 10;
        const u = Math.max(Math.abs(dx) / reqX, Math.abs(dy) / reqY);
        if (u < 1.32) {
          const rayLen = Math.max(1, Math.hypot(dx, dy));
          const pushPx = u < 1.0 ? Math.min(280, rayLen / Math.max(0.05, u) - rayLen + 4) : 6 * smoothstep(1 - (u - 1.0) / 0.32);
          const k = (pushPx / rayLen) * strength;
          n._tx += dx * k;
          n._ty += dy * k;
        }
      }
    }
  }

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (dragNode === n && dragMoved) continue;
    if (!n.inited) {
      n.sx = n._tx;
      n.sy = n._ty;
      n.inited = true;
    } else {
      n.sx += (n._tx - n.sx) * posLerp;
      n.sy += (n._ty - n.sy) * posLerp;
    }
  }
}
