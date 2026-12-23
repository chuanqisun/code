// =========================================================================
// Unified Manipulation Controller (Mouse + Dual-Mouse Gesture Parity)
// Single source of truth for hover, press, click, view-native drag, pan,
// semantic zoom (wheel, presets & independent Zoom Mouse), and layout state.
// =========================================================================

import { WORLD_H, WORLD_W } from "./data.js";
import {
  GRID_COLS,
  GRID_COL_W,
  GRID_ROW_H,
  GRID_START_X,
  GRID_START_Y,
  SPECTRA_BASE_H,
  SPECTRA_GAP,
  SPECTRA_HEADER_H,
  SUNBURST_RINGS,
  clamp,
  clamp01,
  computeBoundedPan,
  computeLayoutTargets,
  getContentWorldBounds,
  getSpectraRails,
  isSpectra,
  nodeMetric,
  relZoomOf,
  supportsBasisSort,
} from "./layouts.js";

const MOUSE_DRAG_THRESHOLD = 5;
const TOUCH_DRAG_THRESHOLD = 11;
const GESTURE_DRAG_THRESHOLD = 13;
const GESTURE_PAN_THRESHOLD = 9;
const MOUSE_PRIORITY_MS = 1200;
const MIN_REL_ZOOM = 0.65;
const ZOOM_MAGNET_RADIUS = 56;

export function createInteractionController({ state, dom, scene, graph, reveal, audio, onUiSync }) {
  const { nodes, nodeMap, inDeg, outDeg } = graph;
  const { nodeEls } = scene;
  const viewport = dom.viewport;

  let pressedButton = null;
  let hoveredGestureBtn = null;
  let panPending = false;
  let panStartPtr = { x: 0, y: 0 };
  let dragLastPtr = { x: 0, y: 0 };
  let activeDragThreshold = MOUSE_DRAG_THRESHOLD;
  let lastDetentZoom = 1;
  let lastMouseMoveMs = 0;

  function syncViewRect() {
    const r = viewport.getBoundingClientRect();
    state.view.left = r.left;
    state.view.top = r.top;
    state.view.width = Math.max(1, r.width);
    state.view.height = Math.max(1, r.height);
    return state.view;
  }

  function clearZoomFocus() {
    state.zoomFocusId = null;
    state.zoomFocusUntil = 0;
  }

  function setGestureHoverBtn(btn) {
    if (hoveredGestureBtn === btn) return;
    if (hoveredGestureBtn) hoveredGestureBtn.classList.remove("is-gesture-hover");
    hoveredGestureBtn = btn;
    if (hoveredGestureBtn) hoveredGestureBtn.classList.add("is-gesture-hover");
  }

  function panForX(screenX) {
    const w = state.view.width;
    return w > 0 ? clamp(((screenX / w) * 2 - 1) * 0.72, -0.78, 0.78) : 0;
  }

  function isNodeVisible(n) {
    if (!n || !n.inited) return false;
    const el = nodeEls.get(n.id);
    return !(el && el._vis === false);
  }

  function isPointInNode(n, px, py, pad = 2) {
    return isNodeVisible(n) && Math.abs(px - n.sx) <= n.curW * 0.5 + pad && Math.abs(py - n.sy) <= n.curH * 0.5 + pad;
  }

  function findHoveredNodeAt(px, py) {
    let bestId = null;
    let bestZ = -Infinity;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (!isPointInNode(n, px, py, 2)) continue;
      const el = nodeEls.get(n.id);
      const z = el && el._z ? parseFloat(el._z) : n.att * 100;
      if (z > bestZ) {
        bestZ = z;
        bestId = n.id;
      }
    }
    return bestId;
  }

  function findNearestNodeNear(px, py, maxDist) {
    let bestId = null;
    let bestDist = maxDist;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (!isNodeVisible(n)) continue;
      const d = Math.hypot(Math.max(0, Math.abs(px - n.sx) - n.curW * 0.5), Math.max(0, Math.abs(py - n.sy) - n.curH * 0.5));
      if (d < bestDist) {
        bestDist = d;
        bestId = n.id;
      }
    }
    return bestId;
  }

  function findSpectraRowAtY(ay, rails, targets) {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const top = n.inited ? n.sy - n.curH / 2 : rails.listTop + targets.get(n.id).rank * (SPECTRA_BASE_H + SPECTRA_GAP);
      const bot = n.inited ? n.sy + n.curH / 2 : top + SPECTRA_BASE_H;
      if (ay >= top - 2 && ay <= bot + 2) return n.id;
    }
    return null;
  }

  function fitWorld(immediate = false) {
    const v = syncViewRect();
    const s = Math.min((v.width - 36) / WORLD_W, (v.height - 36) / WORLD_H);
    state.cam.baseScale = s;
    state.cam.targetZoom = s;
    state.cam.targetPanX = isSpectra(state.layout) ? 0 : (v.width - WORLD_W * s) / 2;
    state.cam.targetPanY = isSpectra(state.layout) ? 0 : (v.height - WORLD_H * s) / 2;
    if (immediate) {
      state.cam.zoom = state.cam.targetZoom;
      state.cam.panX = state.cam.targetPanX;
      state.cam.panY = state.cam.targetPanY;
    }
  }

  function triggerActivationWave(nodeId, nowMs, playFocus = true) {
    if (!nodeId || nodeId === state.lastActiveId) return;
    state.lastActiveId = nodeId;
    state.activeSinceMs = nowMs;
    state.edgeFlashed.fill(0);
    const node = nodeMap.get(nodeId);
    if (node) {
      const isAuto = state.tourEnabled && !state.pointerInside && !state.lockedNodeId && !state.dragNode;
      const pan = panForX(node.sx);
      if (playFocus) audio.playFocusLock(node, pan, isAuto);
      audio.playElectricSurge(node, outDeg.get(nodeId), inDeg.get(nodeId), pan, isAuto);
    }
  }

  function setLayout(name, recenter = true, withSfx = true) {
    const changed = state.layout !== name;
    state.layout = name;
    if (changed) {
      state.layoutChangedMs = performance.now();
      state.listActiveId = null;
      state.hoveredNodeId = null;
      clearZoomFocus();
      state.prevFluidRank = -1;
      if (name === "spectra") {
        const invN = 1 / nodes.length;
        for (const n of nodes) n.fluidMass = invN;
      }
    }
    if (recenter) {
      state.immersionNodeId = null;
      fitWorld(false);
    }
    onUiSync();
    if (changed && withSfx) audio.playLayoutMorph(name);
  }

  function setBasis(idx) {
    if (!supportsBasisSort(state.layout)) return;
    const hadCustom =
      (state.layout === "grid" && Boolean(state.gridCustomOrder)) ||
      (isSpectra(state.layout) && Boolean(state.spectraCustomOrder));
    const changed = state.activeBasis !== idx || hadCustom;
    state.activeBasis = idx;
    if (state.layout === "grid") state.gridCustomOrder = null;
    if (isSpectra(state.layout)) state.spectraCustomOrder = null;
    if (changed) {
      state.basisChangedMs = performance.now();
      state.prevFluidRank = -1;
    }
    onUiSync();
    if (changed) audio.playBasisSwitch(idx);
  }

  function resetScene() {
    state.lockedNodeId = null;
    state.immersionNodeId = null;
    state.hoveredNodeId = null;
    clearZoomFocus();
    state.gridCustomOrder = null;
    state.spectraCustomOrder = null;
    state.sunburstOrbits.clear();
    state.basisChangedMs = performance.now();
    for (const n of nodes) {
      n.customX = n.homeX;
      n.customY = n.homeY;
    }
    onUiSync();
    fitWorld(false);
    audio.playReset();
  }

  function jumpToFullNode(targetId) {
    const target = nodeMap.get(targetId);
    if (!target) return;
    state.tourEnabled = false;
    if (state.layout === "sunburst") {
      state.sunburstCenterId = targetId;
      state.sunburstOrbits.clear();
    }
    onUiSync();

    const { width: viewW, height: viewH } = state.view;
    const z = state.cam.targetZoom;
    const isFullyImmersed = state.fullBlend > 0.85;
    const targets = computeLayoutTargets(state, graph);
    const tInfo = targets.get(targetId);

    reveal.resetCard(target);
    state.lockedNodeId = targetId;
    if (state.immersionNodeId || state.fullBlend > 0.15) state.immersionNodeId = targetId;

    if (isSpectra(state.layout)) {
      state.listActiveId = targetId;
      state.cam.targetPanX = 0;
      if (isFullyImmersed) {
        state.cam.targetPanY = 0;
      } else {
        const sr = getSpectraRails(viewW, viewH, relZoomOf(state.cam, true), 0, 0, nodes.length);
        const rawPanY = viewH / 2 - (sr.listTop + tInfo.rank * (SPECTRA_BASE_H + SPECTRA_GAP) + (SPECTRA_BASE_H + sr.budget) / 2);
        state.cam.targetPanY = computeBoundedPan(0, rawPanY, z, state.cam.baseScale, state.layout, viewW, viewH, null, nodes.length).panY;
      }
    } else {
      const rawX = viewW / 2 - tInfo.wx * z;
      const rawY = viewH / 2 - tInfo.wy * z;
      const p = isFullyImmersed
        ? { panX: rawX, panY: rawY }
        : computeBoundedPan(rawX, rawY, z, state.cam.baseScale, state.layout, viewW, viewH, getContentWorldBounds(targets), nodes.length);
      state.cam.targetPanX = p.panX;
      state.cam.targetPanY = p.panY;
    }

    triggerActivationWave(targetId, performance.now(), !isFullyImmersed);
    if (isFullyImmersed) audio.playPanelDock(true);
  }

  function exitFullPanel() {
    clearZoomFocus();
    const targetId = state.immersionNodeId || state.lockedNodeId;
    const { width: viewW, height: viewH } = state.view;

    if (isSpectra(state.layout)) {
      state.immersionNodeId = null;
      state.cam.targetZoom = state.cam.baseScale;
      state.cam.targetPanX = state.cam.targetPanY = 0;
      lastDetentZoom = 1.0;
      return;
    }

    const targets = computeLayoutTargets(state, graph);
    const nextZ = state.cam.baseScale * 1.15;
    if (targetId && targets.has(targetId)) {
      const tInfo = targets.get(targetId);
      state.cam.targetZoom = nextZ;
      state.cam.targetPanX = viewW / 2 - tInfo.wx * nextZ;
      state.cam.targetPanY = viewH / 2 - tInfo.wy * nextZ;
    } else {
      fitWorld(false);
    }
    lastDetentZoom = relZoomOf(state.cam, true);
  }

  function zoomToMultiplier(mult) {
    const { width: viewW, height: viewH } = state.view;
    applyZoom(viewW / 2, viewH / 2, mult, "preset", { preservePointer: true, forceDetent: false });
  }

  // =========================================================================
  // Unified Pointer + Dual-Mouse Gesture Manipulation Verbs
  // =========================================================================

  function movePointer(x, y, source, explicitHitNodeId = undefined) {
    const nowMs = performance.now();
    if (source === "mouse") lastMouseMoveMs = nowMs;
    if (state.activePressSource && state.activePressSource !== source) return;
    if (source === "gesture" && state.pointerSource === "mouse" && nowMs - lastMouseMoveMs < MOUSE_PRIORITY_MS) return;

    state.pointerSource = source;
    state.pointerInside = true;
    state.hoveredNodeId = explicitHitNodeId !== undefined ? explicitHitNodeId : findHoveredNodeAt(x, y);

    if (source === "gesture") {
      const elAt = document.elementFromPoint(state.view.left + x, state.view.top + y);
      const btn = elAt ? elAt.closest("button") : null;
      setGestureHoverBtn(btn && viewport.contains(btn) ? btn : null);
    } else if (hoveredGestureBtn) {
      setGestureHoverBtn(null);
    }

    const unlockRadius = source === "gesture" ? 58 : 36;
    if (state.zoomFocusId && !state.gesture.zoomHand.present && Math.hypot(x - state.zoomPtr.x, y - state.zoomPtr.y) > unlockRadius) {
      clearZoomFocus();
    }

    if (state.activePressSource === source) {
      if (pressedButton) {
        if (Math.hypot(x - state.dragStartPtr.x, y - state.dragStartPtr.y) > 28) pressedButton = null;
        return;
      }
      if (state.dragNode) return updateNodeDrag(x, y, source);

      if (panPending && Math.hypot(x - panStartPtr.x, y - panStartPtr.y) >= (source === "gesture" ? GESTURE_PAN_THRESHOLD : 0)) {
        panPending = false;
        state.panning = true;
        state.lockedNodeId = null;
        state.panLast.x = x;
        state.panLast.y = y;
        viewport.classList.add("is-panning");
      }

      if (state.panning) {
        state.cam.panX = isSpectra(state.layout) ? 0 : state.cam.panX + (x - state.panLast.x);
        state.cam.panY += y - state.panLast.y;
        state.cam.targetPanX = state.cam.panX;
        state.cam.targetPanY = state.cam.panY;
        state.panLast.x = x;
        state.panLast.y = y;
        return;
      }
    }

    if (!state.lockedNodeId && !state.dragNode) {
      state.lens.tx = x;
      state.lens.ty = y;
    }
  }

  function beginPress(x, y, source, { targetEl = null, forcePan = false, isTouch = false } = {}) {
    if (state.activePressSource && state.activePressSource !== source) return false;
    activeDragThreshold = source === "gesture" ? GESTURE_DRAG_THRESHOLD : isTouch ? TOUCH_DRAG_THRESHOLD : MOUSE_DRAG_THRESHOLD;

    const hitEl = targetEl || document.elementFromPoint(state.view.left + x, state.view.top + y);
    const hitBtn = hitEl ? hitEl.closest("button") : null;
    if (source === "mouse" && hitBtn) return false;
    if (source === "gesture" && hitBtn && viewport.contains(hitBtn)) {
      state.activePressSource = state.pointerSource = source;
      state.pointerInside = true;
      state.dragStartPtr = { x, y };
      pressedButton = hitBtn;
      return true;
    }

    const hitNodeEl = !forcePan && hitEl ? hitEl.closest(".sem-node") : null;
    const nodeId = !forcePan ? (hitNodeEl && hitNodeEl.dataset.id) || findHoveredNodeAt(x, y) : null;
    const node = nodeId ? nodeMap.get(nodeId) : null;
    if (node && state.immersionNodeId === node.id && state.fullBlend > 0.35) return false;

    state.pointerSource = state.activePressSource = source;
    state.pointerInside = true;

    if (node) {
      state.tourEnabled = false;
      onUiSync();
      state.dragNode = node;
      state.dragMoved = false;
      state.dragStartPtr = { x, y };
      dragLastPtr = { x, y };
      state.dragOffset = { x: node.sx - x, y: node.sy - y };
      return true;
    }

    panStartPtr = { x, y };
    state.panLast = { x, y };
    if (source === "mouse") {
      state.lockedNodeId = null;
      state.panning = true;
      panPending = false;
      viewport.classList.add("is-panning");
    } else {
      panPending = true;
    }
    return true;
  }

  function endPress(source) {
    if (state.activePressSource !== source) return;
    state.activePressSource = null;

    if (pressedButton) {
      const btn = pressedButton;
      pressedButton = null;
      btn.click();
      return;
    }

    if (state.dragNode) {
      const n = state.dragNode;
      nodeEls.get(n.id)?.classList.remove("is-dragging");

      if (!state.dragMoved) {
        if (state.layout === "sunburst") {
          state.sunburstCenterId = state.lockedNodeId = n.id;
          state.sunburstOrbits.clear();
          onUiSync();
          audio.playSunburstRecenter(n, panForX(n.sx));
        } else {
          const willPin = state.lockedNodeId !== n.id;
          state.lockedNodeId = willPin ? n.id : null;
          audio.playPinToggle(willPin, n, panForX(n.sx));
        }
        triggerActivationWave(n.id, performance.now(), false);
      } else {
        if (state.layout === "sunburst" && state.dragSunburstSnap?.isHub && n.id !== state.sunburstCenterId) {
          state.sunburstCenterId = n.id;
          state.sunburstOrbits.clear();
          onUiSync();
          audio.playSunburstRecenter(n, panForX(n.sx));
        } else {
          if (isSpectra(state.layout)) state.basisChangedMs = performance.now();
          audio.playDragDrop(n, panForX(n.sx));
        }
        state.lockedNodeId = null;
      }

      state.dragGridSlot = state.dragSunburstSnap = state.dragNode = null;
      state.dragSpectraSlot = -1;
      state.dragMoved = false;
      return;
    }

    if (panPending) {
      panPending = false;
      if (state.lockedNodeId) {
        state.lockedNodeId = null;
        audio.playPinToggle(false, null, 0);
      }
    }

    if (state.panning) {
      state.panning = false;
      viewport.classList.remove("is-panning");
    }
  }

  function cancelSinglePress() {
    if (state.activePressSource !== "mouse") return;
    state.activePressSource = null;
    pressedButton = null;
    panPending = false;
    if (state.dragNode) {
      nodeEls.get(state.dragNode.id)?.classList.remove("is-dragging");
      state.dragGridSlot = state.dragSunburstSnap = state.dragNode = null;
      state.dragSpectraSlot = -1;
      state.dragMoved = false;
    }
    if (state.panning) {
      state.panning = false;
      viewport.classList.remove("is-panning");
    }
  }

  function leavePointer(source) {
    if (source === "gesture") setGestureHoverBtn(null);
    if (state.activePressSource === source) endPress(source);
    if (state.pointerSource === source) {
      state.pointerInside = false;
      state.hoveredNodeId = null;
      state.pointerSource = null;
    }
  }

  function zoomAt(ax, ay, factor, source, explicitHitNodeId = undefined) {
    if (!Number.isFinite(factor) || Math.abs(factor - 1) < 1e-4) return;
    applyZoom(ax, ay, relZoomOf(state.cam, true) * factor, source, { explicitHitNodeId });
  }

  function zoomToAbsolute(ax, ay, targetRel, source) {
    if (Number.isFinite(targetRel)) applyZoom(ax, ay, targetRel, source, { preservePointer: true });
  }

  function resolveZoomFocalId({ isGesture, inSpectra, zoomingIn, aimId, directHoverId, nowMs, draggingNode, spectraFallback }) {
    const imm = state.fullBlend >= 0.35 && state.immersionNodeId;
    const activeFocus = nowMs < state.zoomFocusUntil ? state.zoomFocusId : null;
    if (isGesture) {
      return imm || (draggingNode && state.dragNode.id) || (zoomingIn && aimId) || activeFocus || state.immersionNodeId || spectraFallback;
    }
    return imm || (draggingNode && state.dragNode.id) || (zoomingIn && directHoverId) || activeFocus || state.immersionNodeId || state.lockedNodeId || (inSpectra ? state.listActiveId : state.lastActiveId);
  }

  function applyZoom(ax, ay, rawNextRel, source, { explicitHitNodeId = undefined, preservePointer = false, forceDetent = false } = {}) {
    const nowW = performance.now();
    const { width: viewW, height: viewH } = state.view;
    const prevRel = relZoomOf(state.cam, true);
    const nextRel = clamp(rawNextRel, MIN_REL_ZOOM, Math.max(5.2, state.gesture.maxZoom));
    if (Math.abs(nextRel - prevRel) < 1e-4) return;

    const nextZ = state.cam.baseScale * nextRel;
    const zoomingIn = nextRel > prevRel;
    const isGesture = source === "gesture";

    state.zoomPivot.x = ax;
    state.zoomPivot.y = ay;

    if (source === "mouse") lastMouseMoveMs = nowW;
    if (!preservePointer) {
      state.pointerSource = source;
      state.pointerInside = true;
      if (!state.lockedNodeId && !state.dragNode) {
        state.lens.tx = ax;
        state.lens.ty = ay;
      }
    }

    if (state.panning) {
      state.cam.targetZoom = nextZ;
      emitZoomDetent(prevRel, nextRel, forceDetent);
      return;
    }

    if (state.zoomFocusId && Math.hypot(ax - state.zoomPtr.x, ay - state.zoomPtr.y) > (isGesture ? 58 : 36)) {
      clearZoomFocus();
    }

    const targets = computeLayoutTargets(state, graph);
    const bounds = getContentWorldBounds(targets);
    const inSpectra = isSpectra(state.layout);
    const directHoverId = explicitHitNodeId || findHoveredNodeAt(ax, ay);
    if (directHoverId && !preservePointer) state.hoveredNodeId = directHoverId;

    const aimId = directHoverId || (isGesture && zoomingIn && !inSpectra ? findNearestNodeNear(ax, ay, ZOOM_MAGNET_RADIUS) : null);
    const oldR = inSpectra ? getSpectraRails(viewW, viewH, prevRel, 0, state.cam.targetPanY, nodes.length) : null;
    const spectraRowId = inSpectra && (isGesture || (ax >= oldR.leftRailX - 20 && ax <= oldR.rightEdgeX + 20)) ? findSpectraRowAtY(ay, oldR, targets) : null;

    const immOn = inSpectra ? 2.22 : 1.24;
    const immOff = inSpectra ? 2.08 : 1.16;
    const continuing = Boolean(state.zoomFocusId && nowW < state.zoomFocusUntil);
    const draggingNode = Boolean(state.dragNode && state.dragMoved);

    if (source !== "preset") {
      if (zoomingIn) {
        if (continuing) {
          state.zoomFocusUntil = nowW + 650;
          if (!draggingNode && (nextRel >= immOn || state.immersionNodeId)) state.immersionNodeId = state.zoomFocusId;
        } else {
          const startId = resolveZoomFocalId({ isGesture, inSpectra, zoomingIn: true, aimId, directHoverId, nowMs: nowW, draggingNode, spectraFallback: spectraRowId });
          if (startId) {
            state.zoomFocusId = startId;
            state.zoomFocusUntil = nowW + 650;
            state.zoomPtr.x = ax;
            state.zoomPtr.y = ay;
            if (!isGesture && !draggingNode && state.lockedNodeId && state.lockedNodeId !== startId) state.lockedNodeId = null;
            if (inSpectra) state.listActiveId = startId;
            if (!draggingNode && (nextRel >= immOn || state.immersionNodeId)) state.immersionNodeId = startId;
          }
        }
      } else if (nextRel < immOff) {
        clearZoomFocus();
      } else if (continuing || state.immersionNodeId) {
        state.zoomFocusId = state.zoomFocusId || state.immersionNodeId;
        state.zoomFocusUntil = nowW + 500;
        state.zoomPtr.x = ax;
        state.zoomPtr.y = ay;
      }
    }

    const focalId = resolveZoomFocalId({ isGesture, inSpectra, zoomingIn, aimId, directHoverId, nowMs: nowW, draggingNode: false, spectraFallback: spectraRowId });

    if (inSpectra) {
      const newR = getSpectraRails(viewW, viewH, nextRel, 0, state.cam.targetPanY, nodes.length);
      if (focalId && focalId === spectraRowId) state.listActiveId = focalId;

      let nextPanY;
      if (source === "preset" && nextRel <= 1.05) {
        nextPanY = 0;
      } else if (focalId && targets.has(focalId)) {
        const oldTopK = oldR.listTop + targets.get(focalId).rank * (SPECTRA_BASE_H + SPECTRA_GAP);
        const anchorY = source === "preset" ? clamp(oldTopK + (SPECTRA_BASE_H + oldR.budget) * 0.5, SPECTRA_HEADER_H + 8, viewH - 8) : ay;
        const localFrac = source === "preset" ? 0.5 : clamp01((ay - oldTopK) / Math.max(1, SPECTRA_BASE_H + oldR.budget));
        nextPanY = anchorSpectraRowPanY(focalId, anchorY, localFrac, newR, targets);
      } else {
        const anchorY = clamp(ay, oldR.listTop, oldR.listBottom);
        const targetScreenY = zoomingIn && source !== "preset" ? ay * 0.55 + (viewH / 2) * 0.45 : ay;
        nextPanY = targetScreenY - ((anchorY - oldR.listTop) / Math.max(1, oldR.totalH)) * newR.totalH - newR.centeredTop;
      }

      state.cam.targetZoom = nextZ;
      const bounded = computeBoundedPan(0, nextPanY, nextZ, state.cam.baseScale, state.layout, viewW, viewH, bounds, nodes.length);
      state.cam.targetPanX = 0;
      state.cam.targetPanY = !zoomingIn && nextRel <= 1.05 ? nextPanY * 0.55 + bounded.idealY * 0.45 : bounded.panY;
    } else {
      const focalCard = focalId ? nodeMap.get(focalId) : null;
      const focalTarget = focalId ? targets.get(focalId) : null;

      let wx = (ax - state.cam.targetPanX) / state.cam.targetZoom;
      let wy = (ay - state.cam.targetPanY) / state.cam.targetZoom;

      if (zoomingIn && source !== "preset") {
        const clampedWX = clamp(wx, bounds.minX, bounds.maxX);
        const clampedWY = clamp(wy, bounds.minY, bounds.maxY);
        const hasFocalMatch =
          focalTarget &&
          (aimId === focalId || (nowW < state.zoomFocusUntil && state.zoomFocusId === focalId) || (!isGesture && focalCard && focalCard.att > 0.4));
        if (hasFocalMatch) {
          wx = wx * 0.52 + focalTarget.wx * 0.48;
          wy = wy * 0.52 + focalTarget.wy * 0.48;
          ax = ax * 0.82 + (viewW / 2) * 0.18;
          ay = ay * 0.82 + (viewH / 2) * 0.18;
        } else if (clampedWX !== wx || clampedWY !== wy) {
          wx = wx * 0.35 + clampedWX * 0.65;
          wy = wy * 0.35 + clampedWY * 0.65;
          ax = ax * 0.65 + (viewW / 2) * 0.35;
          ay = ay * 0.65 + (viewH / 2) * 0.35;
        }
      }

      state.cam.targetZoom = nextZ;
      let nextPanX = ax - wx * nextZ;
      let nextPanY = ay - wy * nextZ;
      if (source !== "preset") {
        const bounded = computeBoundedPan(nextPanX, nextPanY, nextZ, state.cam.baseScale, state.layout, viewW, viewH, bounds, nodes.length);
        const pull = !zoomingIn && nextRel <= 1.05;
        nextPanX = pull ? nextPanX * 0.58 + bounded.idealX * 0.42 : nextPanX * 0.45 + bounded.panX * 0.55;
        nextPanY = pull ? nextPanY * 0.58 + bounded.idealY * 0.42 : nextPanY * 0.45 + bounded.panY * 0.55;
      }
      state.cam.targetPanX = nextPanX;
      state.cam.targetPanY = nextPanY;
    }

    emitZoomDetent(prevRel, nextRel, forceDetent);
  }

  function emitZoomDetent(prevRel, nextRel, force = false) {
    const crossed = zoomLayerIndex(prevRel) !== zoomLayerIndex(nextRel);
    if (force || crossed || Math.abs(Math.log(nextRel / Math.max(0.01, lastDetentZoom))) >= 0.068) {
      audio.playZoomDetent(nextRel >= prevRel ? 1 : -1, nextRel, force || crossed);
      lastDetentZoom = nextRel;
    }
  }

  // ---- View-Native Drag Update (shared by Mouse & Pinch-Hold Drag) ----

  function updateNodeDrag(x, y, source) {
    const n = state.dragNode;
    const thresh = source === "gesture" ? GESTURE_DRAG_THRESHOLD : activeDragThreshold;
    dragLastPtr.x = x;
    dragLastPtr.y = y;

    if (!state.dragMoved && Math.hypot(x - state.dragStartPtr.x, y - state.dragStartPtr.y) >= thresh) {
      state.dragMoved = true;
      nodeEls.get(n.id)?.classList.add("is-dragging");
      state.lockedNodeId = n.id;
      audio.playDragPickup(n, panForX(n.sx));

      if (state.layout === "grid") {
        state.gridCustomOrder ||= [...nodes]
          .sort((a, b) => nodeMetric(b, state.activeBasis) - nodeMetric(a, state.activeBasis) || b.sigma - a.sigma)
          .map((m) => m.id);
        onUiSync();
      } else if (isSpectra(state.layout)) {
        state.spectraCustomOrder ||= [...nodes]
          .sort((a, b) => nodeMetric(b, state.activeBasis) - nodeMetric(a, state.activeBasis))
          .map((m) => m.id);
        state.listActiveId = n.id;
        onUiSync();
      }
    }

    if (state.dragMoved) applyDraggedNodePosition(x, y, true);
  }

  function syncActiveDrag() {
    if (!state.dragNode || !state.dragMoved) return;
    const useGesture = state.activePressSource === "gesture" && state.gesture.actHand.present;
    applyDraggedNodePosition(useGesture ? state.gesture.actHand.x : dragLastPtr.x, useGesture ? state.gesture.actHand.y : dragLastPtr.y, false);
  }

  function applyDraggedNodePosition(x, y, withAudio) {
    const n = state.dragNode;
    const { width: viewW, height: viewH } = state.view;
    const nx = x + state.dragOffset.x;
    const ny = y + state.dragOffset.y;
    const speed = Math.hypot(nx - n.sx, ny - n.sy);
    const { cam, lens } = state;

    if (state.layout === "constellation") {
      n.sx = nx;
      n.sy = ny;
      n.customX = (nx - cam.panX) / cam.zoom;
      n.customY = (ny - cam.panY) / cam.zoom;
    } else if (state.layout === "grid") {
      n.sx = nx;
      n.sy = ny;
      const wx = (nx - cam.panX) / cam.zoom;
      const wy = (ny - cam.panY) / cam.zoom;
      const col = clamp(Math.round((wx - GRID_START_X) / GRID_COL_W), 0, GRID_COLS - 1);
      const row = clamp(Math.round((wy - GRID_START_Y) / GRID_ROW_H), 0, Math.ceil(nodes.length / GRID_COLS) - 1);
      const targetIdx = Math.min(nodes.length - 1, row * GRID_COLS + col);
      state.dragGridSlot = { col, row, idx: targetIdx };
      if (reorderCustomList(state.gridCustomOrder, n.id, targetIdx)) audio.playUiTick();
    } else if (isSpectra(state.layout)) {
      const sr = getSpectraRails(viewW, viewH, relZoomOf(cam), state.fullBlend, cam.panY, nodes.length);
      const clampedY = clamp(ny, sr.listTop + n.curH / 2, sr.listBottom - n.curH / 2);
      n.sx = sr.colCenterX;
      n.sy = clampedY;
      const targetIdx = clamp(Math.round((clampedY - n.curH / 2 - sr.listTop) / (SPECTRA_BASE_H + SPECTRA_GAP)), 0, nodes.length - 1);
      state.dragSpectraSlot = targetIdx;
      if (reorderCustomList(state.spectraCustomOrder, n.id, targetIdx)) {
        state.basisChangedMs = performance.now();
        audio.playUiTick();
      }
    } else if (state.layout === "sunburst") {
      const cx = WORLD_W / 2;
      const cy = WORLD_H / 2;
      const dxC = (nx - cam.panX) / cam.zoom - cx;
      const dyC = (ny - cam.panY) / cam.zoom - cy;

      if (n.id === state.sunburstCenterId || Math.hypot(dxC, dyC) < 52) {
        const pull = n.id === state.sunburstCenterId ? 0.16 : 0.25;
        n.sx = (cx + dxC * pull) * cam.zoom + cam.panX;
        n.sy = (cy + dyC * pull) * cam.zoom + cam.panY;
        if (n.id !== state.sunburstCenterId && !state.dragSunburstSnap?.isHub) audio.playUiTick();
        state.dragSunburstSnap = { ring: 0, angle: 0, isHub: true };
      } else {
        let bestRing = 1;
        let bestErr = Infinity;
        for (let ri = 0; ri < SUNBURST_RINGS.length; ri++) {
          const [rx, ry] = SUNBURST_RINGS[ri];
          const err = Math.abs(Math.hypot(dxC / rx, dyC / ry) - 1);
          if (err < bestErr) {
            bestErr = err;
            bestRing = ri + 1;
          }
        }
        const [rx, ry] = SUNBURST_RINGS[bestRing - 1];
        const angle = Math.atan2(dyC / ry, dxC / rx);
        if (state.dragSunburstSnap?.ring > 0 && state.dragSunburstSnap.ring !== bestRing) audio.playUiTick();
        state.sunburstOrbits.set(n.id, { ring: bestRing, angle });
        state.dragSunburstSnap = { ring: bestRing, angle, isHub: false };
        n.sx = (cx + Math.cos(angle) * rx) * cam.zoom + cam.panX;
        n.sy = (cy + Math.sin(angle) * ry) * cam.zoom + cam.panY;
      }
    }

    lens.x = lens.tx = n.sx;
    lens.y = lens.ty = n.sy;
    if (withAudio) audio.playDragMove(speed, panForX(n.sx));
  }

  // ---- Delegated Mouse, Multi-Touch Pinch & Wheel Listeners on Viewport ----

  const activeTouches = new Map();
  let primaryTouchId = null;
  let touchPinch = null;
  let suppressTouchUntilAllUp = false;

  const safeCapture = (pointerId) => {
    try {
      viewport.setPointerCapture(pointerId);
    } catch {
      // iOS Safari may reject capture on already-cancelled pointers
    }
  };

  const getTouchPair = () => {
    const it = activeTouches.values();
    const p1 = it.next().value;
    const p2 = it.next().value;
    return {
      dist: Math.max(12, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
      midX: (p1.x + p2.x) * 0.5,
      midY: (p1.y + p2.y) * 0.5,
    };
  };

  viewport.addEventListener("pointerdown", (e) => {
    const x = e.clientX - state.view.left;
    const y = e.clientY - state.view.top;

    if (e.pointerType === "touch") {
      if (activeTouches.size === 0 && e.target?.closest?.("button")) return;
      activeTouches.set(e.pointerId, { x, y });

      if (activeTouches.size === 1) {
        suppressTouchUntilAllUp = false;
        primaryTouchId = e.pointerId;
        const hitNode = e.target?.closest ? e.target.closest(".sem-node") : null;
        movePointer(x, y, "mouse", hitNode ? hitNode.dataset.id : null);
        if (beginPress(x, y, "mouse", { targetEl: e.target, forcePan: state.spaceHeld, isTouch: true })) {
          e.preventDefault();
          safeCapture(e.pointerId);
        }
      } else {
        e.preventDefault();
        cancelSinglePress();
        primaryTouchId = null;
        suppressTouchUntilAllUp = false;
        const { dist, midX, midY } = getTouchPair();
        const anchorNodeId = state.immersionNodeId || findHoveredNodeAt(midX, midY) || findNearestNodeNear(midX, midY, ZOOM_MAGNET_RADIUS);
        touchPinch = { lastDist: dist, lastMidX: midX, lastMidY: midY, anchorNodeId };
        safeCapture(e.pointerId);
      }
      return;
    }

    if (state.spaceHeld) state.spaceUsedForPan = true;
    if (beginPress(x, y, "mouse", { targetEl: e.target, forcePan: state.spaceHeld })) {
      e.preventDefault();
      safeCapture(e.pointerId);
    }
  });

  viewport.addEventListener("pointermove", (e) => {
    const x = e.clientX - state.view.left;
    const y = e.clientY - state.view.top;

    if (e.pointerType === "touch") {
      if (!activeTouches.has(e.pointerId)) return;
      activeTouches.set(e.pointerId, { x, y });

      if (touchPinch && activeTouches.size >= 2) {
        e.preventDefault();
        const { dist, midX, midY } = getTouchPair();
        const dx = midX - touchPinch.lastMidX;
        const dy = midY - touchPinch.lastMidY;
        if (state.fullBlend < 0.75) {
          if (!isSpectra(state.layout)) {
            state.cam.panX += dx;
            state.cam.targetPanX += dx;
          }
          state.cam.panY += dy;
          state.cam.targetPanY += dy;
        }
        if (state.zoomFocusId) {
          state.zoomPtr.x = midX;
          state.zoomPtr.y = midY;
        }
        const factor = clamp(dist / Math.max(12, touchPinch.lastDist), 0.72, 1.38);
        if (Math.abs(factor - 1) >= 0.002) {
          zoomAt(midX, midY, factor, "mouse", touchPinch.anchorNodeId);
        }
        touchPinch.lastDist = dist;
        touchPinch.lastMidX = midX;
        touchPinch.lastMidY = midY;
        return;
      }

      if (suppressTouchUntilAllUp || e.pointerId !== primaryTouchId) return;
      e.preventDefault();
      const hitNode = e.target?.closest ? e.target.closest(".sem-node") : null;
      movePointer(x, y, "mouse", hitNode ? hitNode.dataset.id : null);
      return;
    }

    const hitNode = e.target?.closest ? e.target.closest(".sem-node") : null;
    movePointer(x, y, "mouse", hitNode ? hitNode.dataset.id : null);
  });

  const handlePointerEnd = (e) => {
    if (e.pointerType !== "touch") {
      endPress("mouse");
      return;
    }
    activeTouches.delete(e.pointerId);
    if (touchPinch) {
      if (activeTouches.size >= 2) {
        const { dist, midX, midY } = getTouchPair();
        touchPinch.lastDist = dist;
        touchPinch.lastMidX = midX;
        touchPinch.lastMidY = midY;
      } else {
        touchPinch = null;
        suppressTouchUntilAllUp = activeTouches.size > 0;
        primaryTouchId = null;
      }
      return;
    }
    if (suppressTouchUntilAllUp) {
      if (activeTouches.size === 0) suppressTouchUntilAllUp = false;
      return;
    }
    if (e.pointerId === primaryTouchId) {
      primaryTouchId = null;
      endPress("mouse");
    }
  };

  viewport.addEventListener("pointerup", handlePointerEnd);
  viewport.addEventListener("pointercancel", handlePointerEnd);
  viewport.addEventListener("pointerleave", (e) => {
    if (e.pointerType !== "touch") leavePointer("mouse");
  });

  // Block iOS Safari native pinch-zoom on the interactive stage so our multi-touch zoom owns the gesture
  const blockNativePinch = (e) => e.preventDefault();
  viewport.addEventListener("gesturestart", blockNativePinch, { passive: false });
  viewport.addEventListener("gesturechange", blockNativePinch, { passive: false });
  viewport.addEventListener("gestureend", blockNativePinch, { passive: false });
  viewport.addEventListener(
    "touchmove",
    (e) => {
      if (e.touches.length >= 2) e.preventDefault();
    },
    { passive: false },
  );

  viewport.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.008 : 0.0017));
      const hitNode = e.target.closest ? e.target.closest(".sem-node") : null;
      zoomAt(e.clientX - state.view.left, e.clientY - state.view.top, factor, "mouse", hitNode ? hitNode.dataset.id : null);
    },
    { passive: false },
  );

  return {
    syncViewRect,
    panForX,
    isPointInNode,
    findHoveredNodeAt,
    fitWorld,
    triggerActivationWave,
    setLayout,
    setBasis,
    resetScene,
    jumpToFullNode,
    exitFullPanel,
    zoomToMultiplier,
    movePointer,
    beginPress,
    endPress,
    leavePointer,
    zoomAt,
    zoomToAbsolute,
    syncActiveDrag,
  };
}

// ---- Low-level Pure Helpers ----

function reorderCustomList(list, id, targetIdx) {
  const curIdx = list.indexOf(id);
  if (curIdx < 0 || targetIdx === curIdx) return false;
  list.splice(curIdx, 1);
  list.splice(targetIdx, 0, id);
  return true;
}

function anchorSpectraRowPanY(focalId, anchorY, localFrac, newR, targets) {
  const k = targets.get(focalId).rank;
  return anchorY - localFrac * (SPECTRA_BASE_H + newR.budget) - k * (SPECTRA_BASE_H + SPECTRA_GAP) - newR.centeredTop;
}

function zoomLayerIndex(rz) {
  return rz < 1.15 ? 0 : rz < 1.65 ? 1 : rz < 2.25 ? 2 : rz < 3.05 ? 3 : 4;
}
