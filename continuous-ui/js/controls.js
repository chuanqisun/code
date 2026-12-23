// =========================================================================
// Studio Rail Controls, Pixel-Snapped Meter Sliders & Keyboard Shortcuts
// =========================================================================

import { SOUND_PACKS } from "./audio.js";
import { LAYOUTS } from "./data.js";
import { clamp, clamp01, supportsBasisSort } from "./layouts.js";

const MIN_ZOOM_SLIDER = 0.65;
const ZOOM_SLIDER_MAX = 300;

export function initControls({ state, dom, interaction, gesture, audio, onThemeChange, onUiSync }) {
  const sliderToZoom = (v) => MIN_ZOOM_SLIDER * Math.pow(2, v / 100);
  const zoomToSlider = (relZoom) => clamp(Math.round(Math.log2(Math.max(MIN_ZOOM_SLIDER, relZoom) / MIN_ZOOM_SLIDER) * 100), 0, ZOOM_SLIDER_MAX);
  const zoomWrap = dom.zoomSlider.closest("[data-meter]");

  function syncZoomUI(relZoom) {
    if (zoomWrap.classList.contains("is-dragging")) return;
    const sv = zoomToSlider(relZoom);
    if (dom.zoomSlider._sv !== sv) {
      dom.zoomSlider._sv = sv;
      dom.zoomSlider.value = String(sv);
      dom.zoomSlider.dispatchEvent(new Event("meter-sync"));
    }
    setText(dom.zoomVal, `${Math.round(relZoom * 100)}%`);
  }
  function syncAudioUI() {
    const live = audio.enabled && audio.unlocked && audio.ctx && audio.ctx.state === "running";
    const packSpec = SOUND_PACKS[audio.pack] || SOUND_PACKS.flight;
    dom.audioToggle.setAttribute("aria-pressed", String(audio.enabled));
    dom.audioIcon.textContent = audio.enabled ? "volume_up" : "volume_off";
    dom.audioLabel.textContent = !audio.enabled ? "Muted" : live ? "Live" : "Standby";

    dom.audioConfig.hidden = !live;
    dom.soundPackHint.hidden = !live;
    dom.packBtns.forEach((b) => setPressed(b, b.dataset.soundPack === audio.pack));
    setText(dom.soundPackHint, packSpec.hint);

    dom.hudPackPill.hidden = !live;
    dom.hudPackPill.classList.toggle("is-live", Boolean(live));
    dom.hudPackPill.classList.toggle("is-muted", !audio.enabled);
    setText(dom.hudPackTxt, packSpec.short);

    dom.hudAudioPill.classList.toggle("is-live", Boolean(live));
    dom.hudAudioPill.classList.toggle("is-standby", Boolean(audio.enabled && !live));
    dom.hudAudioTxt.textContent = !audio.enabled ? "SFX OFF" : live ? "SFX LIVE" : "SFX STANDBY";
  }

  function syncTourUI() {
    dom.tourToggle.setAttribute("aria-pressed", String(state.tourEnabled));
    dom.tourIcon.textContent = state.tourEnabled ? "pause" : "play_arrow";
    dom.tourLabel.textContent = state.tourEnabled ? "Auto pilot: ON" : "Auto pilot: OFF";
  }

  function syncLayoutButtons() {
    dom.layoutBtns.forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.layout === state.layout));
    });
  }

  function syncGestureUI() {
    const g = state.gesture;
    const ah = g.actHand;
    const zh = g.zoomHand;
    const zoomTag = g.zoomSide === "left" ? "L" : "R";
    const actTag = g.zoomSide === "left" ? "R" : "L";
    const zoomPct = Math.round(zh.committedOpen * 100);

    setPressed(dom.gestureToggle, g.running);
    setText(dom.gestureIcon, g.running ? "front_hand" : "pan_tool");
    setText(dom.gestureLabel, g.running ? "Hand: ON" : "Hand: OFF");
    setText(dom.gestureHint, g.running && g.fps > 0 ? `${g.fps}fps · ${g.latencyMs.toFixed(0)}ms` : "");

    dom.gestureTelemetry.hidden = !g.running && !g.error && g.status === "Standby";
    dom.gestureConfig.hidden = !g.running;
    dom.gestureTelemetry.classList.toggle("is-live", g.running && !g.error);
    dom.gestureTelemetry.classList.toggle("is-error", Boolean(g.error));
    setText(dom.gestureStatus, g.status);

    const actLabel = `${actTag} ${ah.pinched ? "PINCH" : "AIM"}`;
    const zoomLabel = `${zoomTag} ZOOM ${zoomPct}%`;
    const dualLabel = `${zoomTag} ${zoomPct}% · ${actLabel}`;

    const railReadout = !g.running
      ? "—"
      : !g.handPresent
        ? "NO HANDS"
        : zh.present && ah.present
          ? dualLabel
          : zh.present
            ? zoomLabel
            : ah.pinched
              ? `${actTag} PINCH ${ah.pinchRatio.toFixed(2)}`
              : `${actTag} AIM`;
    setText(dom.gestureReadout, railReadout);

    setPressed(dom.gestureSwap, g.zoomSide === "right");
    setText(dom.gestureSwap, `${zoomTag}:Zoom · ${actTag}:Drag`);
    setPressed(dom.gestureSkeleton, g.skeletonVisible);
    setText(dom.gestureSkeleton, `Skeleton: ${g.skeletonVisible ? "ON" : "OFF"}`);

    dom.hudGesturePill.classList.toggle("is-live", g.running && !ah.pinched);
    dom.hudGesturePill.classList.toggle("is-pinched", g.running && ah.pinched);
    setText(dom.hudGestureTxt, !g.running ? "HAND OFF" : !g.handPresent ? "HANDS LIVE" : zh.present && ah.present ? dualLabel : zh.present ? zoomLabel : actLabel);
  }

  function setTheme(name) {
    document.documentElement.dataset.theme = name;
    dom.themeBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.themeSet === name)));
    onThemeChange(name);
  }

  const mobileMq = window.matchMedia("(max-width: 820px)");

  function setMobileRailOpen(on) {
    const open = Boolean(on && mobileMq.matches);
    document.body.classList.toggle("is-mobile-rail-open", open);
    dom.railBackdrop.hidden = !open;
    dom.hudMenuPill.setAttribute("aria-expanded", String(open));
  }

  function toggleClean() {
    if (mobileMq.matches) {
      setMobileRailOpen(!document.body.classList.contains("is-mobile-rail-open"));
      audio.playUiTick();
      return;
    }
    document.body.classList.toggle("is-clean");
    audio.playUiTick();
    if (document.body.classList.contains("is-fullscreen")) {
      requestAnimationFrame(() => interaction.fitWorld(false));
    }
  }

  function toggleFullscreen() {
    const on = document.body.classList.toggle("is-fullscreen");
    dom.fullBtn.setAttribute("aria-pressed", String(on));
    audio.playUiTick();
    requestAnimationFrame(() => interaction.fitWorld(false));
  }

  function toggleAudio() {
    if (!audio.enabled) {
      audio.setEnabled(true);
      audio.playUiTick();
    } else if (!audio.unlocked || !audio.ctx || audio.ctx.state !== "running") {
      audio.ensureReady(true);
      setTimeout(() => audio.playPackPreview(), 30);
    } else {
      audio.setEnabled(false);
    }
  }

  // ---- First-Gesture Silent Audio Unlock (Desktop + iOS Safari / Android Chrome) ----
  const unlockAudio = (e) => {
    if (e.target?.closest?.("#audio-toggle, #hud-audio-pill")) return;
    if (audio.enabled && (!audio.ctx || audio.ctx.state !== "running")) audio.ensureReady(true);
  };
  window.addEventListener("pointerdown", unlockAudio, { capture: true, passive: true });
  window.addEventListener("pointerup", unlockAudio, { capture: true, passive: true });
  window.addEventListener("touchend", unlockAudio, { capture: true, passive: true });
  window.addEventListener("keydown", unlockAudio, { capture: true, passive: true });
  window.addEventListener("wheel", unlockAudio, { capture: true, passive: true });

  // ---- Hand Tracking Panel Bindings ----
  dom.gestureToggle.addEventListener("click", () => gesture.toggle());
  dom.hudGesturePill.addEventListener("click", () => gesture.toggle());

  dom.gestureSwap.addEventListener("click", () => {
    audio.playUiTick();
    gesture.swapHands();
  });

  dom.gestureSkeleton.addEventListener("click", () => {
    state.gesture.skeletonVisible = !state.gesture.skeletonVisible;
    audio.playUiTick();
    syncGestureUI();
  });

  bindSlider(dom.camDimSlider, dom.camDimVal, (v) => {
    document.documentElement.style.setProperty("--cam-opacity", (v / 100).toFixed(2));
    return `${v}%`;
  });

  // ---- HELIOS Studio Controls ----
  dom.layoutBtns.forEach((b) => b.addEventListener("click", () => interaction.setLayout(b.dataset.layout, true, true)));
  dom.basisBtns.forEach((b) => b.addEventListener("click", () => interaction.setBasis(parseInt(b.dataset.basis, 10))));
  dom.themeBtns.forEach((b) => b.addEventListener("click", () => setTheme(b.dataset.themeSet)));
  bindSlider(dom.zoomSlider, dom.zoomVal, (v) => {
    const mult = sliderToZoom(v);
    dom.zoomSlider._sv = v;
    interaction.zoomToMultiplier(mult);
    return `${Math.round(mult * 100)}%`;
  });

  dom.packBtns.forEach((b) => b.addEventListener("click", () => audio.setPack(b.dataset.soundPack, true)));
  dom.hudPackPill.addEventListener("click", () => audio.cyclePack(true));
  dom.audioToggle.addEventListener("click", toggleAudio);
  dom.hudAudioPill.addEventListener("click", toggleAudio);
  dom.sfxTestBtn.addEventListener("click", () => {
    if (!audio.enabled) audio.setEnabled(true);
    audio.ensureReady(true);
    setTimeout(() => audio.playSoundCheck(), 25);
  });

  dom.tourToggle.addEventListener("click", () => {
    state.tourEnabled = !state.tourEnabled;
    if (state.tourEnabled) state.lockedNodeId = null;
    audio.playUiTick();
    syncTourUI();
  });

  bindSlider(dom.volSlider, dom.volVal, (v) => {
    audio.setVolume(v / 100);
    return `${v}%`;
  });
  bindSlider(dom.radSlider, dom.radVal, (v) => `${(state.lensRadius = v)}px`);
  bindSlider(dom.dampSlider, dom.dampVal, (v) => ((state.attSpeed = v) < 13 ? "Smooth" : v < 22 ? "Crisp" : "Instant"));

  dom.resetBtn.addEventListener("click", () => interaction.resetScene());
  dom.cleanBtn.addEventListener("click", toggleClean);
  dom.restoreRailBtn.addEventListener("click", toggleClean);
  dom.fullBtn.addEventListener("click", toggleFullscreen);
  dom.hudMenuPill.addEventListener("click", () => {
    setMobileRailOpen(!document.body.classList.contains("is-mobile-rail-open"));
    audio.playUiTick();
  });
  dom.railBackdrop.addEventListener("click", () => {
    setMobileRailOpen(false);
    audio.playUiTick();
  });
  window.addEventListener("resize", () => {
    if (!mobileMq.matches && document.body.classList.contains("is-mobile-rail-open")) setMobileRailOpen(false);
  });

  // ---- Keyboard Shortcuts ----
  window.addEventListener("keydown", (e) => {
    if (e.target.closest("input, textarea, select")) return;
    const k = e.key.toLowerCase();
    if (k === "1") setTheme("oblivion");
    else if (k === "2") setTheme("elite");
    else if (k === "3") setTheme("nasapunk");
    else if (k === "4") audio.setPack("flight", true);
    else if (k === "5") audio.setPack("monolith", true);
    else if (k === "6") audio.setPack("aether", true);
    else if (k === "p") audio.cyclePack(true);
    else if (k === "v") {
      const nxt = LAYOUTS[(LAYOUTS.indexOf(state.layout) + 1) % LAYOUTS.length];
      interaction.setLayout(nxt, true, true);
    } else if (k === "s") {
      if (supportsBasisSort(state.layout)) interaction.setBasis(state.activeBasis >= 4 ? -1 : state.activeBasis + 1);
    } else if (k === "m") {
      audio.setEnabled(!audio.enabled);
      if (audio.enabled) audio.playUiTick();
    } else if (e.code === "Space" || e.key === " ") {
      e.preventDefault();
      if (e.repeat || state.spaceHeld) return;
      state.spaceHeld = true;
      state.spaceUsedForPan = false;
      dom.viewport.classList.add("is-space-pan");
      audio.playSpacePan(true);
    } else if (k === "r") {
      interaction.resetScene();
    } else if (k === "h") {
      toggleClean();
    } else if (k === "f") {
      toggleFullscreen();
    } else if (e.key === "Escape") {
      if (document.body.classList.contains("is-mobile-rail-open")) setMobileRailOpen(false);
      else if (state.fullBlend > 0.25 || state.immersionNodeId) interaction.exitFullPanel();
      else state.lockedNodeId = null;
    }
  });

  window.addEventListener("keyup", (e) => {
    if ((e.code !== "Space" && e.key !== " ") || !state.spaceHeld) return;
    e.preventDefault();
    state.spaceHeld = false;
    dom.viewport.classList.remove("is-space-pan");
    audio.playSpacePan(false);
    if (!state.spaceUsedForPan) {
      state.tourEnabled = !state.tourEnabled;
      if (state.tourEnabled) state.lockedNodeId = null;
      onUiSync();
    }
    state.spaceUsedForPan = false;
  });

  window.addEventListener("blur", () => {
    state.spaceHeld = false;
    state.spaceUsedForPan = false;
    dom.viewport.classList.remove("is-space-pan");
  });

  initMeterSliders(audio);

  return { syncAudioUI, syncTourUI, syncLayoutButtons, syncGestureUI, syncZoomUI };
}

// ---- Pixel-Snapped Vertical Bar-Graph Meter Sliders ----

function initMeterSliders(audio) {
  const BAR_W = 1;
  const BAR_GAP = 2;
  const PITCH = BAR_W + BAR_GAP;
  const MIN_PAD_X = 4;
  const relayoutAll = [];

  document.querySelectorAll("[data-meter]").forEach((wrap) => {
    const input = wrap.querySelector('input[type="range"]');
    const barsBox = wrap.querySelector(".meter-bars");
    const min = parseFloat(input.min);
    const max = parseFloat(input.max);
    const step = parseFloat(input.step) || 1;

    let bars = [];
    let barCount = 0;
    let hoverIdx = -1;
    let dragging = false;
    let lastTickBucket = -1;

    const render = () => {
      if (!barCount) return;
      const frac = clamp01((parseFloat(input.value) - min) / Math.max(1e-6, max - min));
      const headIdx = Math.round(frac * (barCount - 1));
      for (let i = 0; i < barCount; i++) {
        const bar = bars[i];
        const isHead = i === headIdx;
        bar.classList.toggle("is-head", isHead);
        bar.classList.toggle("is-lit", i < headIdx);
        bar.classList.toggle("is-hover-head", !dragging && hoverIdx >= 0 && i === hoverIdx && !isHead);
        bar.classList.toggle("is-hover", !dragging && hoverIdx >= 0 && i > headIdx && i < hoverIdx);
      }
    };

    const layoutBars = () => {
      const innerW = wrap.clientWidth;
      if (innerW < 24) return;
      const nextCount = Math.max(8, Math.floor((Math.max(BAR_W, innerW - MIN_PAD_X * 2) + BAR_GAP) / PITCH));
      const trackW = nextCount * BAR_W + (nextCount - 1) * BAR_GAP;
      const padL = Math.floor((innerW - trackW) / 2);

      if (nextCount !== barCount) {
        barCount = nextCount;
        barsBox.textContent = "";
        bars = [];
        const frag = document.createDocumentFragment();
        for (let i = 0; i < barCount; i++) {
          const bar = document.createElement("i");
          frag.appendChild(bar);
          bars.push(bar);
        }
        barsBox.appendChild(frag);
        if (hoverIdx >= barCount) hoverIdx = barCount - 1;
      }

      barsBox.style.width = `${trackW}px`;
      const rawLeft = wrap.getBoundingClientRect().left + wrap.clientLeft + padL;
      const dpr = window.devicePixelRatio || 1;
      const snappedLeft = Number.isInteger(dpr) ? Math.round(rawLeft) : Math.round(rawLeft * dpr) / dpr;
      barsBox.style.marginLeft = `${padL + (snappedLeft - rawLeft)}px`;
      render();
    };

    const setFromClientX = (clientX, playDetent = false) => {
      const r = barsBox.getBoundingClientRect();
      const frac = clamp01((clientX - r.left) / Math.max(1, r.width));
      const snapped = clamp(Math.round((frac * (max - min)) / step) * step + min, min, max);
      if (parseFloat(input.value) !== snapped) {
        input.value = String(snapped);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        const bucket = Math.floor(frac * 8);
        if (playDetent && wrap.dataset.meter !== "zoom" && bucket !== lastTickBucket) {
          lastTickBucket = bucket;
          audio.playUiTick();
        }
      }
      render();
    };

    wrap.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      dragging = true;
      wrap.classList.add("is-dragging");
      try {
        wrap.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure on cancelled touch pointers
      }
      input.focus({ preventScroll: true });
      lastTickBucket = -1;
      setFromClientX(e.clientX, true);
    });

    wrap.addEventListener("pointermove", (e) => {
      const r = barsBox.getBoundingClientRect();
      const frac = clamp01((e.clientX - r.left) / Math.max(1, r.width));
      if (dragging) {
        setFromClientX(e.clientX, true);
      } else if (barCount > 1) {
        const nextHover = Math.round(frac * (barCount - 1));
        if (nextHover !== hoverIdx) {
          hoverIdx = nextHover;
          render();
        }
      }
    });

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      wrap.classList.remove("is-dragging");
      render();
    };
    wrap.addEventListener("pointerup", endDrag);
    wrap.addEventListener("pointercancel", endDrag);
    wrap.addEventListener("pointerleave", () => {
      if (hoverIdx !== -1) {
        hoverIdx = -1;
        render();
      }
    });

    input.addEventListener("input", render);
    input.addEventListener("meter-sync", render);
    new ResizeObserver(layoutBars).observe(wrap);
    relayoutAll.push(layoutBars);
    layoutBars();
  });

  window.addEventListener("resize", () => {
    for (const fn of relayoutAll) fn();
  });
}

function bindSlider(input, valEl, onValue) {
  input.addEventListener("input", () => {
    valEl.textContent = onValue(parseFloat(input.value));
  });
}

function setText(el, txt) {
  if (el._txt !== txt) el.textContent = el._txt = txt;
}

function setPressed(el, on) {
  const val = String(Boolean(on));
  if (el._pressed !== val) el.setAttribute("aria-pressed", (el._pressed = val));
}
