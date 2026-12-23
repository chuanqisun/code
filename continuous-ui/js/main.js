// =========================================================================
// HELIOS · Holistic Gesture Codex — High-Level Application Orchestrator
// =========================================================================

import { HeliosAudioEngine } from "./audio.js";
import { mountScene, syncBasisHighlights } from "./cards.js";
import { initControls } from "./controls.js";
import { LAYOUT_NAMES, createGraphData } from "./data.js";
import { createGestureController } from "./gesture.js";
import { createInteractionController } from "./interaction.js";
import { computeLayoutTargets, getContentWorldBounds, isSpectra, smoothstep } from "./layouts.js";
import { stepPhysics } from "./physics.js";
import { drawBackgroundAndGuides, readThemePalette, renderEdges } from "./renderer.js";
import { drawReticle } from "./reticle.js";
import { createRevealEngine } from "./reveal.js";

const dom = collectDom();
const bgCtx = dom.bgCanvas.getContext("2d", { alpha: true });
const retCtx = dom.retCanvas.getContext("2d", { alpha: true });

const graph = createGraphData();
const state = createInitialState(graph.edges.length);

let controls = null;
const audio = new HeliosAudioEngine({ onStateChange: () => controls?.syncAudioUI() });
const reveal = createRevealEngine();

let interaction = null;
const scene = mountScene(dom, graph, reveal, {
  exitFullPanel: () => interaction.exitFullPanel(),
  jumpToFullNode: (id) => interaction.jumpToFullNode(id),
});

function syncAllUi() {
  controls?.syncLayoutButtons();
  controls?.syncTourUI();
  syncBasisHighlights(dom, state, graph, scene.nodeEls);
}

interaction = createInteractionController({ state, dom, scene, graph, reveal, audio, onUiSync: syncAllUi });

const gesture = createGestureController({
  videoEl: dom.camBg,
  viewportEl: dom.viewport,
  state,
  interaction,
  audio,
  onTelemetry: () => controls?.syncGestureUI(),
});

controls = initControls({
  state,
  dom,
  interaction,
  gesture,
  audio,
  onThemeChange: (name) => {
    state.palette = readThemePalette();
    audio.setTheme(name, true);
  },
  onUiSync: syncAllUi,
});

// ---- Main Animation Frame Loop ----

let lastMs = 0;

function frame(nowMs) {
  const dt = Math.min(0.04, (nowMs - (lastMs || nowMs)) / 1000);
  lastMs = nowMs;

  const { width: viewW, height: viewH } = interaction.syncViewRect();
  const dpr = window.devicePixelRatio || 1;
  const targetW = Math.max(1, Math.round(viewW * dpr));
  const targetH = Math.max(1, Math.round(viewH * dpr));

  if (dom.bgCanvas.width !== targetW || dom.bgCanvas.height !== targetH) {
    dom.bgCanvas.width = dom.retCanvas.width = targetW;
    dom.bgCanvas.height = dom.retCanvas.height = targetH;
  }

  gesture.step(nowMs);

  const targets = computeLayoutTargets(state, graph);
  const contentBounds = getContentWorldBounds(targets);
  const { relZoom, listRails, primaryNode, growProgress, sizeBlend, centerBlend } = stepPhysics({
    dt,
    nowMs,
    viewW,
    viewH,
    targets,
    contentBounds,
    state,
    graph,
    interaction,
    audio,
  });

  if (state.dragNode && state.dragMoved) interaction.syncActiveDrag();

  const activeId = (state.dragNode && state.dragMoved ? state.dragNode.id : null) || (primaryNode && primaryNode.att > 0.48 ? primaryNode.id : null);
  if (activeId) interaction.triggerActivationWave(activeId, nowMs);
  else if (!primaryNode || primaryNode.att < 0.2) state.lastActiveId = null;

  bgCtx.setTransform(1, 0, 0, 1, 0, 0);
  bgCtx.clearRect(0, 0, targetW, targetH);
  drawBackgroundAndGuides(bgCtx, targetW, targetH, dpr, state, graph, targets);

  const showDomains = state.layout === "constellation";
  for (const d of graph.domains) {
    const el = scene.domainEls.get(d.id);
    el.style.display = showDomains ? "flex" : "none";
    if (showDomains) {
      el.style.left = `${Math.round(d.x * state.cam.zoom + state.cam.panX)}px`;
      el.style.top = `${Math.round(d.y * state.cam.zoom + state.cam.panY)}px`;
    }
  }

  renderEdges(dom, scene.relPillEls, state, graph, activeId, primaryNode, viewW, viewH, relZoom, listRails, nowMs, audio, interaction.panForX);

  const visibleCount = syncCardDom(activeId, viewW, viewH, growProgress, sizeBlend, centerBlend, nowMs);
  reveal.step(nowMs);

  drawReticle(retCtx, targetW, targetH, dpr, state, graph.nodeMap, primaryNode, relZoom, nowMs);
  syncHudTelemetry(primaryNode, relZoom, visibleCount);

  requestAnimationFrame(frame);
}

function syncCardDom(activeId, viewW, viewH, growProgress, sizeBlend, centerBlend, nowMs) {
  const inSpectra = isSpectra(state.layout);
  const activeNbrs = activeId ? graph.neighbors.get(activeId) : null;
  const bgNodeOpacity = 1 - smoothstep((state.fullBlend - 0.12) / 0.65);
  let visibleCount = 0;

  for (const n of graph.nodes) {
    const el = scene.nodeEls.get(n.id);
    const isImmersing = state.immersionNodeId === n.id && growProgress > 0.001;
    const w = Math.round(n.curW);
    const h = Math.round(n.curH);
    const x = Math.round(n.sx - w / 2);
    const y = Math.round(n.sy - h / 2);

    if (!isImmersing && (bgNodeOpacity < 0.02 || x + w < -50 || x > viewW + 50 || y + h < -50 || y > viewH + 50)) {
      if (el._vis !== false) {
        el.style.display = "none";
        el._vis = false;
        reveal.resetCard(n);
      }
      continue;
    }

    visibleCount++;
    if (el._vis !== true) {
      el.style.display = "block";
      el._vis = true;
    }

    const geoKey = `${x},${y},${w},${h}`;
    if (el._geo !== geoKey) {
      el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      if (el._w !== w) el.style.width = `${(el._w = w)}px`;
      if (el._h !== h) el.style.height = `${(el._h = h)}px`;
      el._geo = geoKey;
    }

    const depthFade = inSpectra && !isImmersing ? 0.66 + 0.34 * (1 - (n.listDepthT || 0) * 0.65) : 1;
    const opStr = isImmersing ? "1" : (bgNodeOpacity * depthFade).toFixed(3);
    if (el._op !== opStr) el.style.opacity = el._op = opStr;

    const peStr = !isImmersing && state.fullBlend > 0.35 ? "none" : "auto";
    if (el._pe !== peStr) el.style.pointerEvents = el._pe = peStr;

    const zSortBoost = n.sortVel && n.sortVel < -4 ? 14 : 0;
    const zStr = isImmersing ? "109" : state.dragNode === n && state.dragMoved ? "108" : n.isBlooming ? "96" : String(Math.round(10 + n.att * 82 + zSortBoost));
    if (el._z !== zStr) el.style.zIndex = el._z = zStr;

    const attStr = n.att.toFixed(3);
    if (el._att !== attStr) el.style.setProperty("--att", (el._att = attStr));

    const surgeStr = n.surge.toFixed(3);
    if (el._surge !== surgeStr) el.style.setProperty("--surge", (el._surge = surgeStr));

    const isPrim = n.id === activeId || isImmersing;
    if (el._prim !== isPrim) el.classList.toggle("is-primary", (el._prim = isPrim));
    const isNbr = Boolean(activeNbrs && activeNbrs.has(n.id));
    if (el._nbr !== isNbr) el.classList.toggle("is-neighbor", (el._nbr = isNbr));
    const isBloom = Boolean(n.isBlooming);
    if (el._bloom !== isBloom) el.classList.toggle("is-bloom", (el._bloom = isBloom));
    const isFull = isImmersing && (inSpectra ? centerBlend > 0.92 : sizeBlend > 0.92);
    if (el._full !== isFull) el.classList.toggle("is-fullscreen-panel", (el._full = isFull));

    reveal.syncNode(n, w, h, nowMs);
  }
  return visibleCount;
}

function syncHudTelemetry(primaryNode, relZoom, visibleCount) {
  const hudTxt = state.fullBlend > 0.65 ? `FULL · ${Math.round(relZoom * 100)}%` : `${LAYOUT_NAMES[state.layout]} · ${Math.round(relZoom * 100)}%`;
  if (dom.hudLayoutPill._txt !== hudTxt) dom.hudLayoutPill.textContent = dom.hudLayoutPill._txt = hudTxt;
  controls?.syncZoomUI(relZoom);

  const focusNode = (state.dragNode && state.dragMoved ? state.dragNode : null) || (primaryNode && primaryNode.att > 0.42 ? primaryNode : null);
  const nextFocusHtml = focusNode
    ? `<span ${focusNode.tension ? 'style="color:var(--tension);font-weight:600"' : 'class="k"'}>${state.dragNode === focusNode && state.dragMoved ? "DRAG" : state.lockedNodeId === focusNode.id ? "PIN" : focusNode.kind} · ${focusNode.id}</span><span>${focusNode.title}</span><span style="color:var(--fg-muted)">${focusNode.basisEq}</span>`
    : `<span class="k">${LAYOUT_NAMES[state.layout]}</span><span style="color:var(--fg-muted)">${visibleCount} / ${graph.nodes.length} CONCEPTS IN VIEW</span>`;
  if (dom.focusLine._html !== nextFocusHtml) dom.focusLine.innerHTML = dom.focusLine._html = nextFocusHtml;

  const vu = audio.getVuLevels();
  for (let b = 0; b < dom.hudVuBars.length; b++) {
    dom.hudVuBars[b].style.height = `${Math.max(2, Math.round(2 + vu[b] * 7))}px`;
  }
}

// ---- Boot ----

syncAllUi();
controls.syncAudioUI();
controls.syncGestureUI();
new ResizeObserver(() => interaction.fitWorld(true)).observe(dom.viewport);
interaction.fitWorld(true);
requestAnimationFrame(frame);

// ---- State & DOM Factories ----

function createInitialState(edgeCount) {
  return {
    layout: "constellation",
    activeBasis: -1,
    sunburstCenterId: "HF-02",
    lensRadius: 162,
    attSpeed: 17,
    tourEnabled: false,

    view: { left: 0, top: 0, width: 480, height: 780 },
    cam: { panX: 0, panY: 0, zoom: 1, baseScale: 1, targetZoom: 1, targetPanX: 0, targetPanY: 0 },
    lens: { x: 240, y: 320, tx: 240, ty: 320, strength: 0, targetStrength: 0 },
    zoomPivot: { x: 240, y: 320 },
    palette: readThemePalette(),

    pointerInside: false,
    pointerSource: null,
    activePressSource: null,
    panning: false,
    panLast: { x: 0, y: 0 },
    spaceHeld: false,
    spaceUsedForPan: false,

    lockedNodeId: null,
    listActiveId: null,
    immersionNodeId: null,
    hoveredNodeId: null,
    zoomFocusId: null,
    zoomFocusUntil: 0,
    zoomPtr: { x: 0, y: 0 },
    fullBlend: 0,
    wasImmersed: false,

    lastActiveId: null,
    activeSinceMs: 0,
    edgeFlashed: new Uint8Array(edgeCount),

    prevFluidRank: -1,
    layoutChangedMs: 0,
    basisChangedMs: 0,

    dragNode: null,
    dragStartPtr: { x: 0, y: 0 },
    dragOffset: { x: 0, y: 0 },
    dragMoved: false,
    gridCustomOrder: null,
    spectraCustomOrder: null,
    sunburstOrbits: new Map(),
    dragGridSlot: null,
    dragSpectraSlot: -1,
    dragSunburstSnap: null,

    gesture: {
      running: false,
      zoomSide: "left",
      skeletonVisible: false,
      maxZoom: 5.2,
      pinchDown: 0.5,
      smoothing: 3.0,
      status: "Standby",
      error: null,
      fps: 0,
      latencyMs: 0,
      handPresent: false,
      zoomHand: {
        present: false,
        x: 160,
        y: 320,
        tipThumb: { x: 145, y: 330 },
        tipIndex: { x: 175, y: 310 },
        committedOpen: 0,
        zoomDir: 0,
        targetNodeId: null,
      },
      actHand: {
        present: false,
        x: 320,
        y: 320,
        pinched: false,
        pinchRatio: 1.2,
      },
      projectedHands: [],
    },
  };
}

function collectDom() {
  const byId = (id) => document.getElementById(id);
  return {
    viewport: byId("viewport"),
    camBg: byId("cam-bg"),
    bgCanvas: byId("bg-canvas"),
    retCanvas: byId("reticle-canvas"),
    domainLayer: byId("domain-layer"),
    edgesSvg: byId("edges-svg"),
    edgeLabelsLayer: byId("edge-labels-layer"),
    nodesLayer: byId("nodes-layer"),

    hudLayoutPill: byId("hud-layout-pill"),
    hudMenuPill: byId("hud-menu-pill"),
    railBackdrop: byId("rail-backdrop"),
    focusLine: byId("focus-line"),
    hudGesturePill: byId("hud-gesture-pill"),
    hudGestureTxt: byId("hud-gesture-txt"),
    hudPackPill: byId("hud-pack-pill"),
    hudPackTxt: byId("hud-pack-txt"),
    hudAudioPill: byId("hud-audio-pill"),
    hudAudioTxt: byId("hud-audio-txt"),
    hudVuBars: [...document.querySelectorAll("#hud-vu i")],

    gestureToggle: byId("gesture-toggle"),
    gestureIcon: byId("gesture-icon"),
    gestureLabel: byId("gesture-label"),
    gestureHint: byId("gesture-hint"),
    gestureTelemetry: byId("gesture-telemetry"),
    gestureConfig: byId("gesture-config"),
    gestureStatus: byId("gesture-status"),
    gestureReadout: byId("gesture-readout"),
    gestureSwap: byId("gesture-swap"),
    gestureSkeleton: byId("gesture-skeleton"),
    camDimSlider: byId("cam-dim-slider"),
    camDimVal: byId("cam-dim-val"),

    basisGroup: byId("basis-group"),
    basisHint: byId("basis-hint"),
    layoutBtns: [...document.querySelectorAll("[data-layout]")],
    basisBtns: [...document.querySelectorAll("[data-basis]")],
    themeBtns: [...document.querySelectorAll("[data-theme-set]")],
    zoomSlider: byId("zoom-slider"),
    zoomVal: byId("zoom-val"),

    soundPackHint: byId("sound-pack-hint"),
    audioConfig: byId("audio-config"),
    packBtns: [...document.querySelectorAll("[data-sound-pack]")],
    audioToggle: byId("audio-toggle"),
    audioIcon: byId("audio-icon"),
    audioLabel: byId("audio-label"),
    sfxTestBtn: byId("sfx-test-btn"),
    volSlider: byId("vol-slider"),
    volVal: byId("vol-val"),

    tourToggle: byId("tour-toggle"),
    tourIcon: byId("tour-icon"),
    tourLabel: byId("tour-label"),
    radSlider: byId("rad-slider"),
    radVal: byId("rad-val"),
    dampSlider: byId("damp-slider"),
    dampVal: byId("damp-val"),

    resetBtn: byId("reset-btn"),
    cleanBtn: byId("clean-btn"),
    restoreRailBtn: byId("restore-rail"),
    fullBtn: byId("full-btn"),
  };
}
