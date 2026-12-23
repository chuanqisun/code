// =========================================================================
// MediaPipe Dual-Mouse Hand Tracking Controller
// Lazy-loads @mediapipe/tasks-vision@1.5.0 on demand, runs synchronously in
// the main animation frame loop, and drives two independent hand mice:
//   - Zoom Mouse (default Left):  thumb–index caliper 0–100% absolute zoom
//                                 pivoting around its own thumb–index midpoint
//   - Drag Mouse (default Right): thumb–index midpoint cursor, pinch click,
//                                 pinch-hold drag / canvas pan
// =========================================================================

import { clamp, clamp01 } from "./layouts.js";

const VISION_BUNDLE_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/vision_bundle.mjs";
const WASM_PATH = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const MIN_GESTURE_ZOOM = 1.0;
const MIN_SPAN = 0.22;
const MAX_SPAN = 1.32;
const ZOOM_DEADBAND = 0.012;
const DEBOUNCE_FRAMES = 2;
const HAND_LOST_MS = 280;
const CONTINUITY_WINDOW_MS = 160;
const CONTINUITY_RADIUS_PX = 96;
const PALM_INDICES = [0, 5, 9, 13, 17];

export function createGestureController({ videoEl, viewportEl, state, interaction, audio, onTelemetry }) {
  const gState = state.gesture;

  let visionMod = null;
  let visionFileset = null;
  let handLandmarker = null;
  let mediaStream = null;
  let busy = false;
  let lastVideoTime = -1;
  let lastTimestampMs = -1;
  let latencyEma = 0;
  let zoomDirUntil = 0;

  const frameTimestamps = [];
  const trackers = new Map();

  async function initLandmarker() {
    emitStatus("Loading model…");
    if (!visionMod) visionMod = await import(VISION_BUNDLE_URL);
    if (handLandmarker) {
      handLandmarker.close();
      handLandmarker = null;
    }
    if (!visionFileset) visionFileset = await visionMod.FilesetResolver.forVisionTasks(WASM_PATH);

    const makeOptions = (delegate) => ({
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      runningMode: "VIDEO",
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });

    try {
      handLandmarker = await visionMod.HandLandmarker.createFromOptions(visionFileset, makeOptions("GPU"));
    } catch (err) {
      console.warn("GPU delegate failed, falling back to CPU:", err);
      handLandmarker = await visionMod.HandLandmarker.createFromOptions(visionFileset, makeOptions("CPU"));
    }
  }

  async function start() {
    if (gState.running || busy) return;
    busy = true;
    gState.error = null;
    onTelemetry();

    try {
      if (!handLandmarker) await initLandmarker();
      emitStatus("Requesting camera…");
      mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
        audio: false,
      });
      videoEl.srcObject = mediaStream;
      await videoEl.play();

      lastVideoTime = -1;
      latencyEma = 0;
      frameTimestamps.length = 0;
      trackers.clear();

      gState.running = true;
      gState.status = "LIVE";
      document.body.classList.add("is-cam-live");
      audio.playSpacePan(true);
      onTelemetry();
    } catch (err) {
      console.error("Hand tracking start failed:", err);
      gState.error = err.message || "Camera unavailable";
      gState.status = `ERR: ${gState.error}`;
      stopTracks();
      onTelemetry();
    } finally {
      busy = false;
    }
  }

  function stop() {
    gState.running = false;
    stopTracks();
    releaseActGesture();
    trackers.clear();
    clearHandPresence();
    gState.fps = 0;
    gState.latencyMs = 0;
    gState.status = "Standby";
    document.body.classList.remove("is-cam-live");
    viewportEl.classList.remove("is-gesture-active");
    audio.playSpacePan(false);
    onTelemetry();
  }

  async function toggle() {
    if (gState.running) stop();
    else await start();
  }

  function swapHands() {
    releaseActGesture();
    gState.zoomSide = gState.zoomSide === "left" ? "right" : "left";
    trackers.clear();
    clearHandPresence();
    viewportEl.classList.remove("is-gesture-active");
    onTelemetry();
  }

  // ---- Per-Frame Dual-Mouse Detection Step (called from main.js rAF) ----

  function step(nowMs) {
    if (gState.zoomHand.zoomDir !== 0 && nowMs > zoomDirUntil) gState.zoomHand.zoomDir = 0;
    if (!gState.running || !handLandmarker || videoEl.readyState < 2) return;
    if (videoEl.currentTime === lastVideoTime) return;
    lastVideoTime = videoEl.currentTime;

    const tsMs = Math.max(lastTimestampMs + 1, Math.round(nowMs));
    lastTimestampMs = tsMs;

    const t0 = performance.now();
    const result = handLandmarker.detectForVideo(videoEl, tsMs);
    const inferMs = performance.now() - t0;

    latencyEma = latencyEma === 0 ? inferMs : latencyEma * 0.85 + inferMs * 0.15;
    frameTimestamps.push(nowMs);
    while (frameTimestamps.length > 0 && nowMs - frameTimestamps[0] > 1000) frameTimestamps.shift();
    gState.fps = frameTimestamps.length;
    gState.latencyMs = latencyEma;

    const vw = videoEl.videoWidth || 640;
    const vh = videoEl.videoHeight || 480;
    const viewW = Math.max(1, state.view.width);
    const viewH = Math.max(1, state.view.height);
    const project = makeCoverProjector(vw, vh, viewW, viewH);

    const landmarksList = result.landmarks || [];
    const handednessList = result.handedness || [];
    const rawHands = landmarksList.map((norm, i) => {
      const cat = handednessList[i]?.[0];
      const palmNorm = computePalmCenter(norm);
      return { norm, rawLabel: cat?.categoryName || "", score: cat?.score ?? 0, palmScreen: project(palmNorm.x, palmNorm.y) };
    });

    const { left, right } = assignPhysicalHands(rawHands, trackers, nowMs, viewW);
    const zoomSide = gState.zoomSide;
    const actSide = zoomSide === "left" ? "right" : "left";
    const rawZoom = zoomSide === "left" ? left : right;
    const rawAct = actSide === "left" ? left : right;
    const minCut = gState.smoothing;
    const projectedHands = [];

    // 1. Zoom Mouse (default Left): 0–100% thumb–index caliper at its own midpoint
    if (rawZoom) {
      const tr = getOrCreateTracker(trackers, zoomSide, nowMs, rawZoom.palmScreen);
      const spanRatio = computeThumbIndexSpan(toImageCoords(rawZoom.norm, vw, vh));
      const rawOpen = clamp01((spanRatio - MIN_SPAN) / Math.max(0.1, MAX_SPAN - MIN_SPAN));
      const openness = clamp01(tr.openFilter(nowMs, rawOpen, Math.max(0.8, minCut * 0.8), 0.1, 1.0));

      const tipThumb = project(rawZoom.norm[4].x, rawZoom.norm[4].y);
      const tipIndex = project(rawZoom.norm[8].x, rawZoom.norm[8].y);
      const zx = clamp(tr.xFilter(nowMs, (tipThumb.x + tipIndex.x) * 0.5, minCut, 0.008, 1.0), 4, viewW - 4);
      const zy = clamp(tr.yFilter(nowMs, (tipThumb.y + tipIndex.y) * 0.5, minCut, 0.008, 1.0), 4, viewH - 4);

      const { changed, dir } = stepCommittedOpen(tr, openness);
      if (dir !== 0) {
        gState.zoomHand.zoomDir = dir;
        zoomDirUntil = nowMs + 180;
      }

      const zh = gState.zoomHand;
      zh.present = true;
      zh.x = zx;
      zh.y = zy;
      zh.tipThumb = tipThumb;
      zh.tipIndex = tipIndex;
      zh.committedOpen = tr.committedOpen;
      zh.targetNodeId = interaction.findHoveredNodeAt(zx, zy);

      state.zoomPivot.x = zx;
      state.zoomPivot.y = zy;

      if (changed) {
        interaction.zoomToAbsolute(zx, zy, MIN_GESTURE_ZOOM * Math.pow(gState.maxZoom / MIN_GESTURE_ZOOM, tr.committedOpen), "gesture");
      }
      if (gState.skeletonVisible) projectedHands.push({ pts: rawZoom.norm.map((lm) => project(lm.x, lm.y)), role: "zoom" });
    } else {
      expireTracker(zoomSide, nowMs, gState.zoomHand.present, clearZoomHand);
    }

    // 2. Click & Drag Mouse (default Right): thumb–index cursor + pinch click/drag/pan
    if (rawAct) {
      const tr = getOrCreateTracker(trackers, actSide, nowMs, rawAct.palmScreen);
      const ratio = tr.ratioFilter(nowMs, computePinchRatio(toImageCoords(rawAct.norm, vw, vh)), minCut, 0.12, 1.0);
      const rawMid = project((rawAct.norm[4].x + rawAct.norm[8].x) * 0.5, (rawAct.norm[4].y + rawAct.norm[8].y) * 0.5);

      const closing = !tr.pinched && ratio < gState.pinchDown + 0.14;
      const cursorCutoff = closing ? minCut * 0.45 : minCut;
      const ax = clamp(tr.xFilter(nowMs, rawMid.x, cursorCutoff, 0.007, 1.0), 4, viewW - 4);
      const ay = clamp(tr.yFilter(nowMs, rawMid.y, cursorCutoff, 0.007, 1.0), 4, viewH - 4);
      const transition = stepPinchHysteresis(tr, ratio, gState.pinchDown);

      const ah = gState.actHand;
      ah.present = true;
      ah.x = ax;
      ah.y = ay;
      ah.pinched = tr.pinched;
      ah.pinchRatio = ratio;

      interaction.movePointer(ax, ay, "gesture");
      if (transition === 1) interaction.beginPress(ax, ay, "gesture");
      else if (transition === -1) interaction.endPress("gesture");

      if (gState.skeletonVisible) {
        projectedHands.push({ pts: rawAct.norm.map((lm) => project(lm.x, lm.y)), role: "act", pinched: tr.pinched });
      }
    } else {
      expireTracker(actSide, nowMs, gState.actHand.present, (tr) => {
        if (tr?.pinched) interaction.endPress("gesture");
        clearActHand();
        interaction.leavePointer("gesture");
      });
    }

    // Only hide OS cursor while the Click/Drag hand drives the pointer (OS mouse works alongside Zoom hand)
    viewportEl.classList.toggle("is-gesture-active", gState.actHand.present);
    gState.handPresent = gState.zoomHand.present || gState.actHand.present;
    gState.projectedHands = gState.skeletonVisible ? projectedHands : [];
    onTelemetry();
  }

  function expireTracker(side, nowMs, wasPresent, onClear) {
    const tr = trackers.get(side);
    if (tr && nowMs - tr.lastSeenMs > HAND_LOST_MS) {
      trackers.delete(side);
      onClear(tr);
    } else if (!tr && wasPresent) {
      onClear(null);
    }
  }

  function releaseActGesture() {
    const actTr = trackers.get(gState.zoomSide === "left" ? "right" : "left");
    if (actTr?.pinched || state.activePressSource === "gesture") interaction.endPress("gesture");
    if (gState.actHand.present || state.pointerSource === "gesture") interaction.leavePointer("gesture");
  }

  function clearZoomHand() {
    const zh = gState.zoomHand;
    zh.present = false;
    zh.zoomDir = 0;
    zh.targetNodeId = null;
  }

  function clearActHand() {
    gState.actHand.present = false;
    gState.actHand.pinched = false;
  }

  function clearHandPresence() {
    gState.handPresent = false;
    clearZoomHand();
    clearActHand();
    gState.projectedHands = [];
  }

  function stopTracks() {
    if (mediaStream) {
      for (const track of mediaStream.getTracks()) track.stop();
      mediaStream = null;
    }
    videoEl.srcObject = null;
  }

  function emitStatus(text) {
    gState.status = text;
    onTelemetry();
  }

  videoEl.classList.add("is-mirrored");
  return { start, stop, toggle, swapHands, step };
}

// ---- Low-Level Pure Handedness, Caliper/Pinch Geometry & 1€ Filter ----

function stepCommittedOpen(tr, openness) {
  const prev = tr.committedOpen;
  if (prev === null) {
    tr.committedOpen = openness;
    return { changed: true, dir: 0 };
  }
  if (openness <= 0.008) {
    tr.committedOpen = 0;
    return { changed: prev > 0, dir: prev > 0 ? -1 : 0 };
  }
  if (openness >= 0.992) {
    tr.committedOpen = 1;
    return { changed: prev < 1, dir: prev < 1 ? 1 : 0 };
  }
  const diff = openness - prev;
  if (Math.abs(diff) > ZOOM_DEADBAND) {
    tr.committedOpen = clamp01(openness - Math.sign(diff) * ZOOM_DEADBAND);
    return { changed: true, dir: diff > 0 ? 1 : -1 };
  }
  return { changed: false, dir: 0 };
}

function stepPinchHysteresis(tr, ratio, pinchDown) {
  const pinchUp = Math.min(1.05, pinchDown + 0.17);
  const trigger = tr.pinched ? ratio > pinchUp : ratio < pinchDown;
  if (!trigger) {
    tr.pendingFrames = 0;
    return 0;
  }
  tr.pendingFrames += 1;
  if (tr.pendingFrames < DEBOUNCE_FRAMES) return 0;
  tr.pinched = !tr.pinched;
  tr.pendingFrames = 0;
  return tr.pinched ? 1 : -1;
}

function resolvePhysicalSide(rawLabel) {
  // MediaPipe HandLandmarker assumes a mirrored (selfie) frame; raw <video> buffers are unmirrored.
  if (rawLabel === "Left") return "right";
  if (rawLabel === "Right") return "left";
  return null;
}

function assignPhysicalHands(rawHands, map, nowMs, viewW) {
  if (rawHands.length === 0) return { left: null, right: null };

  if (rawHands.length === 1) {
    const h = rawHands[0];
    let side = resolvePhysicalSide(h.rawLabel);
    if (!side) {
      side = h.palmScreen.x >= viewW * 0.5 ? "right" : "left";
    }
    const other = side === "left" ? "right" : "left";
    const otherTr = map.get(other);
    const sameTr = map.get(side);
    const otherRecent = Boolean(otherTr && nowMs - otherTr.lastSeenMs < CONTINUITY_WINDOW_MS);
    const sameRecent = Boolean(sameTr && nowMs - sameTr.lastSeenMs < CONTINUITY_WINDOW_MS);
    if (otherRecent && !sameRecent) {
      const d = Math.hypot(h.palmScreen.x - otherTr.lastPalm.x, h.palmScreen.y - otherTr.lastPalm.y);
      if (d < CONTINUITY_RADIUS_PX && h.score < (otherTr.pinched ? 0.78 : 0.65)) side = other;
    }
    return side === "left" ? { left: h, right: null } : { left: null, right: h };
  }

  const [a, b] = rawHands;
  const sideA = resolvePhysicalSide(a.rawLabel);
  const sideB = resolvePhysicalSide(b.rawLabel);
  if (sideA && sideB && sideA !== sideB) return sideA === "left" ? { left: a, right: b } : { left: b, right: a };
  if (sideA && a.score - b.score > 0.12) return sideA === "left" ? { left: a, right: b } : { left: b, right: a };
  if (sideB && b.score - a.score > 0.12) return sideB === "left" ? { left: b, right: a } : { left: a, right: b };

  return a.palmScreen.x <= b.palmScreen.x ? { left: a, right: b } : { left: b, right: a };
}

function computePalmCenter(norm) {
  let x = 0;
  let y = 0;
  for (let i = 0; i < PALM_INDICES.length; i++) {
    x += norm[PALM_INDICES[i]].x;
    y += norm[PALM_INDICES[i]].y;
  }
  return { x: x / PALM_INDICES.length, y: y / PALM_INDICES.length };
}

function computeThumbIndexSpan(pts) {
  const indexBone = dist3D(pts[5], pts[6]) + dist3D(pts[6], pts[7]) + dist3D(pts[7], pts[8]);
  const thumbBone = dist3D(pts[1], pts[2]) + dist3D(pts[2], pts[3]) + dist3D(pts[3], pts[4]);
  return dist3D(pts[4], pts[8]) / (0.5 * (indexBone + thumbBone) || 1e-6);
}

function computePinchRatio(pts) {
  return dist3D(pts[4], pts[8]) / (Math.max(dist3D(pts[2], pts[6]), dist3D(pts[3], pts[7])) || 1e-6);
}

function dist3D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function toImageCoords(norm, w, h) {
  return norm.map((lm) => ({ x: lm.x * w, y: lm.y * h, z: lm.z * w }));
}

function makeCoverProjector(videoW, videoH, viewW, viewH) {
  const scale = Math.max(viewW / videoW, viewH / videoH);
  const drawnW = videoW * scale;
  const drawnH = videoH * scale;
  const offsetX = (viewW - drawnW) * 0.5;
  const offsetY = (viewH - drawnH) * 0.5;
  return (nx, ny) => ({ x: (1 - nx) * drawnW + offsetX, y: ny * drawnH + offsetY });
}

function createOneEuroFilter() {
  let prevX = null;
  let prevDx = 0;
  let prevTs = null;
  const alpha = (dt, cutoff) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));

  return (tsMs, x, minCutoff, beta, dCutoff) => {
    if (prevX === null || prevTs === null) {
      prevX = x;
      prevTs = tsMs;
      return x;
    }
    const dt = Math.max(1e-3, (tsMs - prevTs) / 1000);
    prevTs = tsMs;
    const dx = (x - prevX) / dt;
    prevDx += alpha(dt, dCutoff) * (dx - prevDx);
    prevX += alpha(dt, minCutoff + beta * Math.abs(prevDx)) * (x - prevX);
    return prevX;
  };
}

function getOrCreateTracker(map, key, nowMs, palmScreen) {
  let tr = map.get(key);
  if (!tr) {
    tr = {
      pinched: false,
      pendingFrames: 0,
      lastSeenMs: nowMs,
      lastPalm: { x: palmScreen.x, y: palmScreen.y },
      committedOpen: null,
      openFilter: createOneEuroFilter(),
      ratioFilter: createOneEuroFilter(),
      xFilter: createOneEuroFilter(),
      yFilter: createOneEuroFilter(),
    };
    map.set(key, tr);
  } else {
    tr.lastSeenMs = nowMs;
    tr.lastPalm.x = palmScreen.x;
    tr.lastPalm.y = palmScreen.y;
  }
  return tr;
}
