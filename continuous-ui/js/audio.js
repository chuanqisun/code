// =========================================================================
// HELIOS Multi-Pack Studio Audio Engine (Monolith · Aether · Flight)
// Three procedural Web Audio soundpacks with dedicated mastering buses,
// zero external assets, and fixed-pitch hover/click ergonomics.
// =========================================================================

export const SOUND_PACK_ORDER = ["flight", "monolith", "aether"];

export const SOUND_PACKS = {
  flight: { id: "flight", label: "Flight", short: "FLIGHT", hint: "HOTAS · Quartz" },
  monolith: { id: "monolith", label: "Monolith", short: "MONOLITH", hint: "Lab · Velvet Bass" },
  aether: { id: "aether", label: "Aether", short: "AETHER", hint: "Lydian · Silk" },
};

const LYDIAN = {
  D3: 146.83,
  D4: 293.66,
  E4: 329.63,
  Fs4: 369.99,
  A4: 440.0,
  B4: 493.88,
  Cs5: 554.37,
  D5: 587.33,
  E5: 659.25,
  Fs5: 739.99,
  A5: 880.0,
  B5: 987.77,
  D6: 1174.66,
};

const AETHER_ZOOM_SCALE = [LYDIAN.D4, LYDIAN.E4, LYDIAN.Fs4, LYDIAN.A4, LYDIAN.B4, LYDIAN.D5, LYDIAN.E5, LYDIAN.Fs5, LYDIAN.A5, LYDIAN.D6];

export class HeliosAudioEngine {
  constructor({ defaultPack = "flight", onStateChange = () => {} } = {}) {
    this.ctx = null;
    this.enabled = true;
    this.volume = 0.75;
    this.pack = SOUND_PACKS[defaultPack] ? defaultPack : "flight";
    this.theme = "oblivion";
    this.unlocked = false;
    this.onStateChange = onStateChange;

    this.zoomStep = 2;
    this.lastFocusMs = 0;
    this.lastFocusNodeId = null;
    this.lastSurgeMs = 0;
    this.lastSurgeNodeId = null;
    this.lastZoomMs = 0;
    this.lastDragMs = 0;
    this.lastArrivalMs = 0;
    this.arrivalStreak = 0;
    this.vuData = null;
  }

  ensureReady(fromUserGesture = false) {
    if (!this.enabled) return false;
    if (!this.ctx) {
      if (!fromUserGesture) return false;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      const ctx = new AC();
      this.ctx = ctx;

      this.bufs = {
        white: makeWhiteNoise(ctx, 2.0),
        pink: makePinkNoise(ctx, 3.0),
      };
      this.irs = {
        monolith: makeDarkStageIR(ctx, 1.6),
        aether: makeSilkChamberIR(ctx, 1.55),
        flight: makeBulkheadIR(ctx, 0.16),
      };

      // Shared Brickwall Limiter → VU Analyser → Master Volume → Destination
      this.limiter = ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -2.0;
      this.limiter.knee.value = 3.0;
      this.limiter.ratio.value = 18.0;
      this.limiter.attack.value = 0.001;
      this.limiter.release.value = 0.08;

      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.smoothingTimeConstant = 0.68;
      this.vuData = new Uint8Array(this.analyser.frequencyBinCount);

      this.masterGain = ctx.createGain();
      this.masterGain.gain.value = this.enabled ? this.volume : 0;

      this.limiter.connect(this.analyser);
      this.analyser.connect(this.masterGain);
      this.masterGain.connect(ctx.destination);

      this.monoBus = this._buildMonolithBus(ctx);
      this.aethBus = this._buildAetherBus(ctx);
      this.flightBus = this._buildFlightBus(ctx);
    }

    if (this.ctx.state === "suspended" || this.ctx.state === "interrupted") {
      if (fromUserGesture) {
        this.ctx
          .resume()
          .then(() => {
            this.unlocked = true;
            this.onStateChange();
          })
          .catch(() => {});
        return true;
      }
      return false;
    }
    if (this.ctx.state === "running" && !this.unlocked) {
      this.unlocked = true;
      this.onStateChange();
    }
    return this.ctx.state === "running";
  }

  setPack(name, playPreview = true) {
    if (!SOUND_PACKS[name]) return;
    this.pack = name;
    if (playPreview && !this.enabled) {
      this.setEnabled(true);
    } else {
      this.onStateChange();
    }
    if (playPreview && this.enabled && this.ensureReady(true)) {
      this.playPackPreview();
    }
  }

  cyclePack(playPreview = true) {
    const idx = SOUND_PACK_ORDER.indexOf(this.pack);
    const next = SOUND_PACK_ORDER[(idx + 1) % SOUND_PACK_ORDER.length];
    this.setPack(next, playPreview);
    return next;
  }

  setTheme(name, playTransfer = true) {
    const prev = this.theme;
    this.theme = name;
    if (!this.enabled) return;
    if (!this.ctx && playTransfer) this.ensureReady(true);
    if (!this.ctx) return;
    if (playTransfer && prev !== name) this.playThemeTransfer(name);
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    if (this.enabled) this.ensureReady(true);
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.enabled ? this.volume : 0, this.ctx.currentTime, 0.025);
    }
    this.onStateChange();
  }

  setVolume(v) {
    this.volume = clamp01(v);
    if (this.ctx && this.masterGain && this.enabled) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  getVuLevels() {
    if (!this.ctx || !this.analyser || !this.enabled || this.ctx.state !== "running") {
      return [0.08, 0.08, 0.08, 0.08];
    }
    this.analyser.getByteFrequencyData(this.vuData);
    const d = this.vuData;
    return [
      Math.min(1, (d[1] + d[2]) / 320),
      Math.min(1, (d[4] + d[5] + d[6]) / 380),
      Math.min(1, (d[9] + d[11] + d[13]) / 340),
      Math.min(1, (d[16] + d[20] + d[24]) / 290),
    ];
  }

  // ---- Semantic Interaction Cues ----

  playPackPreview() {
    if (!this.ensureReady(true)) return;
    this._triggerCue("click", { pan: 0, scale: 1.0 });
    if (this.pack === "monolith") {
      const t = this.ctx.currentTime + 0.024;
      this._subImpact(this.monoBus, { t, dur: 0.24, f0: 102, f1: 36.71, gain: 0.24, pan: 0, wet: 0.26, satHarmonic: 0.28 });
    }
  }

  playFocusLock(node, pan = 0, isAuto = false) {
    if (!this.ensureReady(!isAuto)) return;
    const nowMs = performance.now();
    const nodeId = node?.id ?? null;
    // Only debounce rapid re-triggers on the exact same node; always allow overlapping switches to another card
    if (nodeId && nodeId === this.lastFocusNodeId && nowMs - this.lastFocusMs < 45) return;
    this.lastFocusNodeId = nodeId;
    this.lastFocusMs = nowMs;
    this.arrivalStreak = 0;

    this._triggerCue("hover", { pan, scale: isAuto ? 0.48 : 1.0 });
  }

  playElectricSurge(node, outCount = 1, inCount = 0, pan = 0, isAuto = false) {
    if (!this.ensureReady(!isAuto)) return;
    const nowMs = performance.now();
    const nodeId = node?.id ?? null;
    if (nodeId && nodeId === this.lastSurgeNodeId && nowMs - this.lastSurgeMs < 45) return;
    this.lastSurgeNodeId = nodeId;
    this.lastSurgeMs = nowMs;
    this.arrivalStreak = 0;

    const t = this.ctx.currentTime + 0.003;
    const energy = Math.min(1.15, 0.65 + (outCount + inCount) * 0.08) * (isAuto ? 0.4 : 0.85);
    const outgoing = outCount >= inCount;

    if (this.pack === "monolith") {
      this._shapedNoise(this.monoBus, {
        t,
        dur: 0.14,
        buf: "pink",
        fType: "bandpass",
        f0: outgoing ? 260 : 520,
        f1: outgoing ? 520 : 240,
        Q: 1.3,
        gain: 0.036 * energy,
        pan,
        wet: 0.22,
        atk: 0.014,
      });
    } else if (this.pack === "aether") {
      this._shapedNoise(this.aethBus, {
        t,
        dur: 0.18,
        buf: "pink",
        fType: "bandpass",
        f0: outgoing ? 2400 : 3400,
        f1: outgoing ? 3400 : 2200,
        Q: 2.0,
        gain: 0.015 * energy,
        pan,
        wet: 0.4,
        atk: 0.02,
      });
    } else {
      this._shapedNoise(this.flightBus, {
        t,
        dur: 0.11,
        buf: "pink",
        fType: "bandpass",
        f0: outgoing ? 860 : 1240,
        f1: outgoing ? 1240 : 780,
        Q: 1.6,
        gain: 0.032 * energy,
        pan,
        wet: 0.18,
        atk: 0.01,
      });
    }
  }

  playCapacitiveArrival(node, pan = 0, isAuto = false) {
    if (!this.ensureReady(!isAuto)) return;
    const nowMs = performance.now();
    this.arrivalStreak = nowMs - this.lastArrivalMs < 130 ? Math.min(3, this.arrivalStreak + 1) : 0;
    if (this.arrivalStreak > 2) return;
    this.lastArrivalMs = nowMs;

    const t = this.ctx.currentTime + 0.003 + this.arrivalStreak * 0.024;
    const atten = (isAuto ? 0.4 : 0.78) * (1 - this.arrivalStreak * 0.16);

    if (this.pack === "monolith") {
      this._dryClick(this.monoBus, {
        t,
        freq: 1680,
        Q: 2.1,
        dur: 0.0055,
        gain: 0.036 * atten,
        bodyF0: 96,
        bodyF1: 56,
        bodyDur: 0.016,
        bodyGain: 0.042 * atten,
        pan,
        wet: 0.05,
      });
    } else if (this.pack === "aether") {
      this._slenderTone(this.aethBus, {
        t,
        dur: 0.24,
        freq: LYDIAN.A5,
        gain: 0.028 * atten,
        atk: 0.004,
        pan,
        wet: 0.3,
        air: 0.004,
        warmth: 0.1,
      });
    } else {
      this._flightDetent(this.flightBus, t, 2900, 152, pan, 0.36 * atten);
    }
  }

  playZoomDetent(dir, relZoom = 1, layerCrossed = false) {
    if (!this.ensureReady(true)) return;
    const nowMs = performance.now();
    if (!layerCrossed && nowMs - this.lastZoomMs < 16) return;
    this.lastZoomMs = nowMs;

    const norm = (Math.log(Math.max(0.55, relZoom)) - Math.log(0.65)) / (Math.log(5.5) - Math.log(0.65));
    const step = clamp(Math.round(norm * 9), 0, 9);
    this.zoomStep = step;

    this._triggerCue(dir > 0 ? "zoomIn" : "zoomOut", { pan: 0, step, tierHit: layerCrossed });
  }

  playDragPickup(node, pan = 0) {
    if (!this.ensureReady(true)) return;
    this._triggerCue("drag", { pan, engaged: true });
  }

  playDragMove(speedPx, pan = 0) {
    if (!this.ensureReady(true)) return;
    const nowMs = performance.now();
    if (nowMs - this.lastDragMs < 62 || speedPx < 6) return;
    this.lastDragMs = nowMs;

    const v = Math.min(1, speedPx / 50);
    const bus = this._activeBus();
    const f0 = this.pack === "aether" ? 1800 + v * 1600 : this.pack === "monolith" ? 540 + v * 920 : 820 + v * 1500;
    const gain = (this.pack === "aether" ? 0.01 : 0.018) + v * (this.pack === "aether" ? 0.016 : 0.028);
    this._shapedNoise(bus, {
      t: this.ctx.currentTime + 0.002,
      dur: 0.056,
      buf: "pink",
      fType: "bandpass",
      f0,
      Q: 3.2,
      gain,
      pan,
      wet: this.pack === "aether" ? 0.28 : 0.12,
      atk: 0.012,
    });
  }

  playDragDrop(node, pan = 0) {
    if (!this.ensureReady(true)) return;
    this._triggerCue("drag", { pan, engaged: false });
  }

  playPinToggle(pinned, node, pan = 0) {
    if (!this.ensureReady(true)) return;
    if (pinned) {
      this._triggerCue("click", { pan });
      return;
    }

    const t = this.ctx.currentTime + 0.003;
    if (this.pack === "monolith") {
      this._labPulse(this.monoBus, { t, freq: 880.0, dur: 0.03, gain: 0.056, harmonic: 0.2, pan, wet: 0.14 });
      this._labPulse(this.monoBus, { t: t + 0.022, freq: 587.33, dur: 0.044, gain: 0.052, harmonic: 0.16, pan, wet: 0.18 });
      this._dryClick(this.monoBus, { t: t + 0.022, freq: 1460, Q: 1.9, dur: 0.006, gain: 0.1, bodyF0: 98, bodyF1: 48, bodyDur: 0.024, bodyGain: 0.12, pan, wet: 0.05 });
    } else if (this.pack === "aether") {
      this._triggerCue("close", { pan, scale: 0.72 });
    } else {
      this._flightHotas(this.flightBus, t, pan, 0.72, false);
      this._shapedNoise(this.flightBus, { t: t + 0.01, dur: 0.068, buf: "pink", fType: "bandpass", f0: 1200, f1: 520, Q: 1.6, gain: 0.06, pan, wet: 0.18, atk: 0.008 });
    }
  }

  playLayoutMorph() {
    if (!this.ensureReady(true)) return;
    this._triggerCue("navSwitch", { pan: 0 });
  }

  playSunburstRecenter(node, pan = 0) {
    if (!this.ensureReady(true)) return;
    this._triggerCue("navForward", { pan });
  }

  playBasisSwitch(idx) {
    if (!this.ensureReady(true)) return;
    const pan = idx < 0 ? 0 : (idx - 2) * 0.22;
    this._triggerCue(idx < 0 ? "navBack" : "navForward", { pan });
  }

  playThemeTransfer() {
    if (!this.ensureReady(true)) return;
    this._triggerCue("navSwitch", { pan: 0, scale: 0.85 });
  }

  playSpacePan(engaged) {
    if (!this.ensureReady(true)) return;
    const t = this.ctx.currentTime + 0.002;
    if (this.pack === "monolith") {
      this._dryClick(this.monoBus, {
        t,
        freq: engaged ? 2100 : 1550,
        Q: 2.1,
        dur: 0.006,
        gain: engaged ? 0.11 : 0.085,
        bodyF0: engaged ? 114 : 94,
        bodyF1: 50,
        bodyDur: 0.024,
        bodyGain: engaged ? 0.14 : 0.1,
        pan: 0,
        wet: 0.05,
      });
    } else if (this.pack === "aether") {
      this._slenderTone(this.aethBus, {
        t,
        dur: 0.24,
        freq: engaged ? LYDIAN.A5 : LYDIAN.E5,
        gain: engaged ? 0.068 : 0.056,
        atk: 0.0025,
        pan: 0,
        wet: 0.26,
        air: 0.008,
        warmth: 0.12,
      });
    } else {
      this._flightHotas(this.flightBus, t, 0, engaged ? 0.8 : 0.62, engaged);
    }
  }

  playUiTick() {
    if (!this.ensureReady(true)) return;
    const t = this.ctx.currentTime + 0.002;
    if (this.pack === "monolith") {
      this._dryClick(this.monoBus, { t, freq: 1960, Q: 2.2, dur: 0.0055, gain: 0.095, bodyF0: 112, bodyF1: 52, bodyDur: 0.02, bodyGain: 0.11, pan: 0, wet: 0.04 });
    } else if (this.pack === "aether") {
      this._slenderTone(this.aethBus, { t, dur: 0.18, freq: LYDIAN.E5, gain: 0.058, atk: 0.002, pan: 0, wet: 0.22, air: 0.008, warmth: 0.12 });
    } else {
      this._flightHotas(this.flightBus, t, 0, 0.68, false);
    }
  }

  playReset() {
    if (!this.ensureReady(true)) return;
    this._triggerCue("close", { pan: 0, scale: 0.86 });
  }

  playPanelDock(entering) {
    if (!this.ensureReady(true)) return;
    this._triggerCue(entering ? "open" : "close", { pan: 0 });
  }

  playSoundCheck() {
    if (!this.ensureReady(true)) return;
    this._triggerCue("hero", { pan: 0 });
  }

  // ---- Bus Builders (Matched to 09-soundboard.html Studio Mastering) ----

  _activeBus() {
    if (this.pack === "aether") return this.aethBus;
    if (this.pack === "flight") return this.flightBus;
    return this.monoBus;
  }

  _buildMonolithBus(ctx) {
    const dryIn = ctx.createGain();
    const wetSend = ctx.createGain();
    const convolver = ctx.createConvolver();
    convolver.buffer = this.irs.monolith;

    const wetFilter = ctx.createBiquadFilter();
    wetFilter.type = "lowpass";
    wetFilter.frequency.value = 1800;

    const wetReturn = ctx.createGain();
    wetReturn.gain.value = 0.27;

    const subShelf = ctx.createBiquadFilter();
    subShelf.type = "lowshelf";
    subShelf.frequency.value = 68;
    subShelf.gain.value = 3.7;

    const mudCut = ctx.createBiquadFilter();
    mudCut.type = "peaking";
    mudCut.frequency.value = 320;
    mudCut.Q.value = 1.1;
    mudCut.gain.value = -2.4;

    const warmSat = ctx.createWaveShaper();
    warmSat.curve = makeAnalogDriveCurve(1.25, 0.03);
    warmSat.oversample = "2x";

    const glue = ctx.createDynamicsCompressor();
    glue.threshold.value = -12;
    glue.knee.value = 10;
    glue.ratio.value = 3.5;
    glue.attack.value = 0.005;
    glue.release.value = 0.1;

    dryIn.connect(subShelf);
    wetSend.connect(convolver);
    convolver.connect(wetFilter);
    wetFilter.connect(wetReturn);
    wetReturn.connect(subShelf);

    subShelf.connect(mudCut);
    mudCut.connect(warmSat);
    warmSat.connect(glue);
    glue.connect(this.limiter);

    return { dryIn, wetSend, wetReturn, subShelf };
  }

  _buildAetherBus(ctx) {
    const dryIn = ctx.createGain();
    const wetSend = ctx.createGain();
    const convolver = ctx.createConvolver();
    convolver.buffer = this.irs.aether;

    const wetHP = ctx.createBiquadFilter();
    wetHP.type = "highpass";
    wetHP.frequency.value = 220;
    const wetLP = ctx.createBiquadFilter();
    wetLP.type = "lowpass";
    wetLP.frequency.value = 5400;

    const wetReturn = ctx.createGain();
    wetReturn.gain.value = 0.21;

    wetSend.connect(convolver);
    convolver.connect(wetHP);
    wetHP.connect(wetLP);
    wetLP.connect(wetReturn);

    const cleanHP = ctx.createBiquadFilter();
    cleanHP.type = "highpass";
    cleanHP.frequency.value = 45;

    const airShelf = ctx.createBiquadFilter();
    airShelf.type = "highshelf";
    airShelf.frequency.value = 7200;
    airShelf.gain.value = 1.8;

    const warmSat = ctx.createWaveShaper();
    warmSat.curve = makeAnalogDriveCurve(1.06, 0.01);
    warmSat.oversample = "2x";

    dryIn.connect(cleanHP);
    wetReturn.connect(cleanHP);
    cleanHP.connect(airShelf);
    airShelf.connect(warmSat);
    warmSat.connect(this.limiter);

    return { dryIn, wetSend, wetReturn };
  }

  _buildFlightBus(ctx) {
    const dryIn = ctx.createGain();
    const wetSend = ctx.createGain();
    const convolver = ctx.createConvolver();
    convolver.buffer = this.irs.flight;

    const wetFilter = ctx.createBiquadFilter();
    wetFilter.type = "lowpass";
    wetFilter.frequency.value = 5200;

    const wetReturn = ctx.createGain();
    wetReturn.gain.value = 0.22;

    const subShelf = ctx.createBiquadFilter();
    subShelf.type = "lowshelf";
    subShelf.frequency.value = 82;
    subShelf.gain.value = 4.3;

    const metalPeak = ctx.createBiquadFilter();
    metalPeak.type = "peaking";
    metalPeak.frequency.value = 3150;
    metalPeak.Q.value = 1.25;
    metalPeak.gain.value = 2.2;

    const drive = ctx.createWaveShaper();
    drive.curve = makeAnalogDriveCurve(1.55, 0.08);
    drive.oversample = "2x";

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -13;
    comp.knee.value = 10;
    comp.ratio.value = 4.5;
    comp.attack.value = 0.002;
    comp.release.value = 0.085;

    dryIn.connect(subShelf);
    wetSend.connect(convolver);
    convolver.connect(wetFilter);
    wetFilter.connect(wetReturn);
    wetReturn.connect(subShelf);

    subShelf.connect(metalPeak);
    metalPeak.connect(drive);
    drive.connect(comp);
    comp.connect(this.limiter);

    return { dryIn, wetSend, wetReturn, subShelf };
  }

  _route(bus, node, pan = 0, wet = 0.25, dry = 1.0) {
    const ctx = this.ctx;
    let out = node;
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -0.88, 0.88);
      node.connect(p);
      out = p;
    }
    if (dry > 0.005) {
      if (dry >= 0.995) {
        out.connect(bus.dryIn);
      } else {
        const dg = ctx.createGain();
        dg.gain.value = dry;
        out.connect(dg);
        dg.connect(bus.dryIn);
      }
    }
    if (wet > 0.005) {
      const wg = ctx.createGain();
      wg.gain.value = wet;
      out.connect(wg);
      wg.connect(bus.wetSend);
    }
    return out;
  }

  // ---- Pack Dispatchers ----

  _triggerCue(cueId, { pan = 0, step = null, engaged = null, scale = 1.0, tierHit = false } = {}) {
    if (this.pack === "monolith") return this._triggerMonolith(cueId, pan, step, engaged, scale, tierHit);
    if (this.pack === "aether") return this._triggerAether(cueId, pan, step, engaged, scale, tierHit);
    return this._triggerFlight(cueId, pan, step, engaged, scale, tierHit);
  }

  // =========================================================================
  // PACK 1 · MONOLITH (Default)
  // Ultra-dry ticks for hover/zoom · Precision sci-fi lab digital · Velvet bass
  // =========================================================================

  _triggerMonolith(cueId, pan, step, engaged, scale, tierHit) {
    const t = this.ctx.currentTime + 0.003;
    const bus = this.monoBus;
    const s = scale;

    switch (cueId) {
      case "hover":
        this._dryClick(bus, { t, freq: 1550, Q: 2.0, dur: 0.006, gain: 0.055 * s, bodyF0: 94, bodyF1: 58, bodyDur: 0.016, bodyGain: 0.05 * s, pan, wet: 0.03 });
        break;

      case "click":
        this._dryClick(bus, { t, freq: 2150, Q: 1.9, dur: 0.0065, gain: 0.16 * s, bodyF0: 122, bodyF1: 48, bodyDur: 0.032, bodyGain: 0.22 * s, pan, wet: 0.05 });
        this._labPulse(bus, { t: t + 0.002, freq: 587.33, dur: 0.036, gain: 0.085 * s, harmonic: 0.24, pan, wet: 0.14 });
        this._labPulse(bus, { t: t + 0.02, freq: 880.0, dur: 0.068, gain: 0.095 * s, harmonic: 0.28, pan, wet: 0.2 });
        break;

      case "open": {
        this._labPulse(bus, { t, freq: 880.0, dur: 0.038, gain: 0.085 * s, harmonic: 0.26, pan: -0.18, wet: 0.26 });
        this._labPulse(bus, { t: t + 0.034, freq: 1174.66, dur: 0.052, gain: 0.095 * s, harmonic: 0.3, pan: 0.18, wet: 0.32 });
        this._preSuck(bus, { t: t + 0.015, dur: 0.055, f0: 115, f1: 580, gain: 0.075 * s, pan: 0, wet: 0.22 });
        const hit = t + 0.072;
        this._subImpact(bus, { t: hit, dur: 0.44, f0: 108, f1: 36.71, gain: 0.44 * s, pan: 0, wet: 0.34, satHarmonic: 0.34 });
        this._velvetBwoom(bus, { t: hit + 0.006, dur: 0.98, fRoot: 73.42, fStart: 95, fPeak: 520, fEnd: 120, gain: 0.19 * s, pan, wet: 0.48 });
        this._labPulse(bus, { t: hit + 0.004, freq: 587.33, dur: 0.24, gain: 0.055 * s, harmonic: 0.18, pan: 0, wet: 0.42, atk: 0.008 });
        break;
      }

      case "close": {
        this._labPulse(bus, { t, freq: 880.0, dur: 0.034, gain: 0.08 * s, harmonic: 0.22, pan: clamp(pan + 0.12, -0.85, 0.85), wet: 0.18 });
        this._labPulse(bus, { t: t + 0.026, freq: 587.33, dur: 0.048, gain: 0.075 * s, harmonic: 0.18, pan: clamp(pan - 0.12, -0.85, 0.85), wet: 0.22 });
        const lock = t + 0.046;
        this._subImpact(bus, { t: lock, dur: 0.28, f0: 104, f1: 34, gain: 0.42 * s, pan, wet: 0.32, satHarmonic: 0.32 });
        this._dryClick(bus, { t: lock, freq: 1280, Q: 1.8, dur: 0.008, gain: 0.14 * s, bodyF0: 110, bodyF1: 46, bodyDur: 0.03, bodyGain: 0.14 * s, pan, wet: 0.08 });
        break;
      }

      case "zoomIn": {
        const idx = step !== null ? step : this.zoomStep;
        const pitch = Math.pow(1.04, idx - 3);
        const boost = tierHit ? 1.22 : 1.0;
        this._dryClick(bus, {
          t,
          freq: 1950 * pitch,
          Q: 2.6,
          dur: 0.0055,
          gain: 0.11 * s * boost,
          bodyF0: 125 * pitch,
          bodyF1: 58,
          bodyDur: tierHit ? 0.028 : 0.022,
          bodyGain: 0.13 * s * boost,
          pan,
          wet: 0.04,
        });
        break;
      }

      case "zoomOut": {
        const idx = step !== null ? step : this.zoomStep;
        const pitch = Math.pow(1.04, idx - 3);
        const boost = tierHit ? 1.2 : 1.0;
        this._dryClick(bus, {
          t,
          freq: 1420 * pitch,
          Q: 2.2,
          dur: 0.007,
          gain: 0.095 * s * boost,
          bodyF0: 102 * pitch,
          bodyF1: 46,
          bodyDur: tierHit ? 0.03 : 0.026,
          bodyGain: 0.12 * s * boost,
          pan,
          wet: 0.05,
        });
        break;
      }

      case "navForward": {
        const p0 = clamp(pan - 0.28, -0.85, 0.85);
        const p1 = clamp(pan + 0.28, -0.85, 0.85);
        this._shapedNoise(bus, { t, dur: 0.038, buf: "pink", fType: "bandpass", f0: 620, f1: 1450, Q: 1.6, gain: 0.06 * s, pan: p0, wet: 0.08, atk: 0.004 });
        this._labPulse(bus, { t, freq: 698.46, dur: 0.036, gain: 0.075 * s, harmonic: 0.22, pan: p0, wet: 0.16 });
        this._labPulse(bus, { t: t + 0.034, freq: 880.0, dur: 0.064, gain: 0.092 * s, harmonic: 0.28, pan: p1, wet: 0.22 });
        this._dryClick(bus, { t: t + 0.034, freq: 1850, Q: 1.9, dur: 0.006, gain: 0.12 * s, bodyF0: 108, bodyF1: 48, bodyDur: 0.03, bodyGain: 0.16 * s, pan: p1, wet: 0.08 });
        break;
      }

      case "navBack": {
        const p0 = clamp(pan + 0.28, -0.85, 0.85);
        const p1 = clamp(pan - 0.28, -0.85, 0.85);
        this._shapedNoise(bus, { t, dur: 0.038, buf: "pink", fType: "bandpass", f0: 1150, f1: 460, Q: 1.6, gain: 0.055 * s, pan: p0, wet: 0.08, atk: 0.004 });
        this._labPulse(bus, { t, freq: 880.0, dur: 0.034, gain: 0.072 * s, harmonic: 0.2, pan: p0, wet: 0.16 });
        this._labPulse(bus, { t: t + 0.034, freq: 698.46, dur: 0.062, gain: 0.084 * s, harmonic: 0.22, pan: p1, wet: 0.22 });
        this._dryClick(bus, { t: t + 0.034, freq: 1380, Q: 1.9, dur: 0.007, gain: 0.11 * s, bodyF0: 92, bodyF1: 44, bodyDur: 0.032, bodyGain: 0.15 * s, pan: p1, wet: 0.08 });
        break;
      }

      case "navSwitch": {
        const notes = [
          [587.33, -0.32, 0.0],
          [880.0, 0.0, 0.028],
          [1174.66, 0.32, 0.056],
        ];
        for (const [hz, p, off] of notes) {
          this._dryClick(bus, { t: t + off, freq: 1950, Q: 2.3, dur: 0.005, gain: 0.085 * s, bodyF0: 120, bodyF1: 64, bodyDur: 0.016, bodyGain: 0.09 * s, pan: p, wet: 0.06 });
          this._labPulse(bus, { t: t + off, freq: hz, dur: 0.038, gain: 0.082 * s, harmonic: 0.3, pan: p, wet: 0.24 });
        }
        const land = t + 0.092;
        this._subImpact(bus, { t: land, dur: 0.34, f0: 100, f1: 36.71, gain: 0.4 * s, pan: 0, wet: 0.34, satHarmonic: 0.3 });
        this._velvetBwoom(bus, { t: land + 0.006, dur: 0.54, fRoot: 73.42, fStart: 90, fPeak: 330, fEnd: 110, gain: 0.13 * s, pan, wet: 0.38 });
        break;
      }

      case "drag":
        if (engaged) {
          this._dryClick(bus, { t, freq: 2250, Q: 2.2, dur: 0.006, gain: 0.14 * s, bodyF0: 96, bodyF1: 136, bodyDur: 0.024, bodyGain: 0.14 * s, pan, wet: 0.06 });
          this._labPulse(bus, { t: t + 0.003, freq: 440.0, dur: 0.032, gain: 0.075 * s, harmonic: 0.25, pan, wet: 0.16 });
          this._labPulse(bus, { t: t + 0.022, freq: 659.25, dur: 0.056, gain: 0.088 * s, harmonic: 0.28, pan, wet: 0.22 });
        } else {
          this._labPulse(bus, { t, freq: 587.33, dur: 0.034, gain: 0.072 * s, harmonic: 0.2, pan, wet: 0.18 });
          this._subImpact(bus, { t: t + 0.008, dur: 0.24, f0: 118, f1: 35, gain: 0.4 * s, pan, wet: 0.26, satHarmonic: 0.3 });
          this._dryClick(bus, { t: t + 0.008, freq: 1380, Q: 1.7, dur: 0.008, gain: 0.14 * s, bodyF0: 124, bodyF1: 52, bodyDur: 0.028, bodyGain: 0.16 * s, pan, wet: 0.08 });
        }
        break;

      case "hero": {
        this._preSuck(bus, { t, dur: 0.12, f0: 85, f1: 720, gain: 0.11 * s, pan: 0, wet: 0.28 });
        this._labPulse(bus, { t: t + 0.008, freq: 587.33, dur: 0.036, gain: 0.075 * s, harmonic: 0.26, pan: -0.35, wet: 0.24 });
        this._labPulse(bus, { t: t + 0.048, freq: 880.0, dur: 0.038, gain: 0.082 * s, harmonic: 0.28, pan: 0, wet: 0.28 });
        this._labPulse(bus, { t: t + 0.088, freq: 1174.66, dur: 0.048, gain: 0.092 * s, harmonic: 0.32, pan: 0.35, wet: 0.34 });
        const impact = t + 0.128;
        this._subImpact(bus, { t: impact, dur: 0.68, f0: 114, f1: 36.71, gain: 0.48 * s, pan: 0, wet: 0.42, satHarmonic: 0.38 });
        this._velvetBwoom(bus, { t: impact + 0.01, dur: 1.45, fRoot: 73.42, fStart: 85, fPeak: 720, fEnd: 135, gain: 0.23 * s, pan: 0, wet: 0.56 });
        const lock = impact + 0.26;
        this._dryClick(bus, { t: lock, freq: 1920, Q: 2.0, dur: 0.007, gain: 0.14 * s, bodyF0: 116, bodyF1: 46, bodyDur: 0.034, bodyGain: 0.18 * s, pan: 0, wet: 0.14 });
        this._labPulse(bus, { t: lock + 0.004, freq: 880.0, dur: 0.042, gain: 0.082 * s, harmonic: 0.28, pan: -0.14, wet: 0.28 });
        this._labPulse(bus, { t: lock + 0.034, freq: 1174.66, dur: 0.14, gain: 0.09 * s, harmonic: 0.24, pan: 0.14, wet: 0.38 });
        break;
      }
    }
  }

  // =========================================================================
  // PACK 2 · AETHER
  // Ethereal, Slender, Fixed Iconic 1–2 Note Combos, Subtle 1.55s Chamber
  // =========================================================================

  _triggerAether(cueId, pan, step, engaged, scale, tierHit) {
    const t = this.ctx.currentTime + 0.003;
    const bus = this.aethBus;
    const s = scale;

    switch (cueId) {
      case "hover":
        this._slenderTone(bus, { t, dur: 0.26, freq: LYDIAN.D6, gain: 0.048 * s, atk: 0.005, pan, wet: 0.24, air: 0.008 * s, warmth: 0.1 });
        break;

      case "click":
        this._slenderTone(bus, { t, dur: 0.38, freq: LYDIAN.A4, gain: 0.115 * s, atk: 0.0025, pan: clamp(pan - 0.1, -0.85, 0.85), wet: 0.24, air: 0.014 * s, warmth: 0.2 });
        this._slenderTone(bus, { t: t + 0.036, dur: 0.46, freq: LYDIAN.E5, gain: 0.098 * s, atk: 0.003, pan: clamp(pan + 0.12, -0.85, 0.85), wet: 0.3, air: 0.012 * s, warmth: 0.16 });
        break;

      case "open":
        this._slenderTone(bus, { t: t + 0.02, dur: 1.25, freq: LYDIAN.D3, gain: 0.038 * s, atk: 0.06, pan: 0, wet: 0.32, air: 0, warmth: 0.06 });
        this._slenderTone(bus, { t, dur: 1.05, freq: LYDIAN.D4, gain: 0.13 * s, atk: 0.008, pan: -0.18, wet: 0.44, air: 0.012 * s, warmth: 0.26, shimmer: true });
        this._slenderTone(bus, { t: t + 0.072, dur: 1.18, freq: LYDIAN.A4, gain: 0.12 * s, atk: 0.01, pan: 0.2, wet: 0.5, air: 0.014 * s, warmth: 0.2, shimmer: true });
        this._slenderTone(bus, { t: t + 0.135, dur: 0.95, freq: LYDIAN.Fs5, gain: 0.042 * s, atk: 0.038, pan: 0.04, wet: 0.55, air: 0.004 * s, warmth: 0.06 });
        break;

      case "close":
        this._slenderTone(bus, { t, dur: 0.48, freq: LYDIAN.E5, gain: 0.098 * s, atk: 0.004, pan: clamp(pan + 0.14, -0.85, 0.85), wet: 0.32, air: 0.01 * s, warmth: 0.15 });
        this._slenderTone(bus, { t: t + 0.048, dur: 0.68, freq: LYDIAN.A4, gain: 0.108 * s, atk: 0.007, pan: clamp(pan - 0.14, -0.85, 0.85), wet: 0.38, air: 0.008 * s, warmth: 0.2 });
        break;

      case "zoomIn": {
        const idx = clamp(step !== null ? step : this.zoomStep, 0, AETHER_ZOOM_SCALE.length - 1);
        this._slenderTone(bus, { t, dur: 0.34, freq: AETHER_ZOOM_SCALE[idx], gain: 0.095 * s, atk: 0.0025, pan, wet: 0.28, air: 0.012 * s, warmth: 0.14 });
        if ((tierHit || idx % 3 === 0) && idx + 2 < AETHER_ZOOM_SCALE.length) {
          this._slenderTone(bus, {
            t: t + 0.032,
            dur: 0.48,
            freq: AETHER_ZOOM_SCALE[idx + 2],
            gain: 0.062 * s,
            atk: 0.004,
            pan: clamp(pan + 0.18, -0.85, 0.85),
            wet: 0.38,
            air: 0.006 * s,
            warmth: 0.1,
          });
        }
        break;
      }

      case "zoomOut": {
        const idx = clamp(step !== null ? step : this.zoomStep, 0, AETHER_ZOOM_SCALE.length - 1);
        this._slenderTone(bus, { t, dur: 0.38, freq: AETHER_ZOOM_SCALE[idx], gain: 0.088 * s, atk: 0.003, pan, wet: 0.3, air: 0.01 * s, warmth: 0.16 });
        break;
      }

      case "navForward":
        this._slenderTone(bus, { t, dur: 0.42, freq: LYDIAN.D5, gain: 0.102 * s, atk: 0.003, pan: clamp(pan - 0.28, -0.85, 0.85), wet: 0.3, air: 0.012 * s, warmth: 0.16 });
        this._slenderTone(bus, { t: t + 0.042, dur: 0.54, freq: LYDIAN.Fs5, gain: 0.096 * s, atk: 0.004, pan: clamp(pan + 0.28, -0.85, 0.85), wet: 0.38, air: 0.01 * s, warmth: 0.13 });
        break;

      case "navBack":
        this._slenderTone(bus, { t, dur: 0.4, freq: LYDIAN.Fs5, gain: 0.092 * s, atk: 0.003, pan: clamp(pan + 0.28, -0.85, 0.85), wet: 0.3, air: 0.01 * s, warmth: 0.13 });
        this._slenderTone(bus, { t: t + 0.044, dur: 0.56, freq: LYDIAN.D5, gain: 0.1 * s, atk: 0.005, pan: clamp(pan - 0.28, -0.85, 0.85), wet: 0.36, air: 0.01 * s, warmth: 0.18 });
        break;

      case "navSwitch":
        this._slenderTone(bus, { t, dur: 0.72, freq: LYDIAN.A4, gain: 0.112 * s, atk: 0.005, pan: -0.26, wet: 0.4, air: 0.012 * s, warmth: 0.22, shimmer: true });
        this._slenderTone(bus, { t: t + 0.068, dur: 0.86, freq: LYDIAN.E5, gain: 0.104 * s, atk: 0.007, pan: 0.26, wet: 0.46, air: 0.012 * s, warmth: 0.18, shimmer: true });
        this._slenderTone(bus, { t: t + 0.125, dur: 0.72, freq: LYDIAN.B5, gain: 0.038 * s, atk: 0.028, pan: 0, wet: 0.52, air: 0.004 * s, warmth: 0.05 });
        break;

      case "drag":
        if (engaged) {
          this._slenderTone(bus, { t, dur: 0.34, freq: LYDIAN.A5, gain: 0.098 * s, atk: 0.002, pan, wet: 0.28, air: 0.014 * s, warmth: 0.12 });
        } else {
          this._slenderTone(bus, { t, dur: 0.36, freq: LYDIAN.E5, gain: 0.088 * s, atk: 0.0025, pan: clamp(pan + 0.08, -0.85, 0.85), wet: 0.28, air: 0.01 * s, warmth: 0.15 });
          this._slenderTone(bus, { t: t + 0.04, dur: 0.56, freq: LYDIAN.A4, gain: 0.105 * s, atk: 0.005, pan: clamp(pan - 0.08, -0.85, 0.85), wet: 0.36, air: 0.008 * s, warmth: 0.22 });
        }
        break;

      case "hero":
        this._slenderTone(bus, { t: t + 0.03, dur: 1.65, freq: LYDIAN.D3, gain: 0.044 * s, atk: 0.08, pan: 0, wet: 0.38, air: 0, warmth: 0.08 });
        this._slenderTone(bus, { t, dur: 1.35, freq: LYDIAN.D4, gain: 0.132 * s, atk: 0.01, pan: -0.28, wet: 0.46, air: 0.014 * s, warmth: 0.28, shimmer: true });
        this._slenderTone(bus, { t: t + 0.13, dur: 1.45, freq: LYDIAN.A4, gain: 0.122 * s, atk: 0.01, pan: 0.24, wet: 0.52, air: 0.014 * s, warmth: 0.22, shimmer: true });
        this._slenderTone(bus, { t: t + 0.42, dur: 1.25, freq: LYDIAN.Fs5, gain: 0.098 * s, atk: 0.008, pan: 0.34, wet: 0.54, air: 0.014 * s, warmth: 0.14, shimmer: true });
        this._slenderTone(bus, { t: t + 0.55, dur: 1.48, freq: LYDIAN.E5, gain: 0.094 * s, atk: 0.01, pan: -0.3, wet: 0.56, air: 0.01 * s, warmth: 0.15, shimmer: true });
        break;
    }
  }

  // =========================================================================
  // PACK 3 · FLIGHT
  // Cockpit Hardware (HOTAS Switches, Rotary Detents & Steady Quartz Avionics)
  // =========================================================================

  _triggerFlight(cueId, pan, step, engaged, scale, tierHit) {
    const t = this.ctx.currentTime + 0.002;
    const bus = this.flightBus;
    const s = scale;

    switch (cueId) {
      case "hover":
        this._flightHotas(bus, t, pan, 0.55 * s, false);
        this._flightAlloy(bus, { t: t + 0.006, dur: 0.036, f0: 870, ratios: [1.0, 2.76, 4.92], gain: 0.04 * s, pan, wet: 0.2 });
        break;

      case "click":
        this._flightHotas(bus, t, pan, 0.92 * s, true);
        this._avionicsTone(bus, { t: t + 0.024, freq: 1174.66, dur: 0.068, gain: 0.048 * s, pan, wet: 0.24 });
        break;

      case "open": {
        this._flightHotas(bus, t, pan, 0.85 * s, false);
        this._shapedNoise(bus, { t: t + 0.014, dur: 0.085, buf: "pink", fType: "bandpass", f0: 780, Q: 1.4, gain: 0.07 * s, pan: 0, wet: 0.24, atk: 0.012 });
        const dock = t + 0.056;
        this._subImpact(bus, { t: dock, dur: 0.16, f0: 124, f1: 36, gain: 0.34 * s, pan: 0, wet: 0.2, satHarmonic: 0.45 });
        this._flightHotas(bus, dock + 0.004, 0, 1.05 * s, true);
        this._avionicsTone(bus, { t: dock + 0.038, freq: 587.33, dur: 0.19, gain: 0.042 * s, pan: -0.15, wet: 0.32 });
        this._avionicsTone(bus, { t: dock + 0.038, freq: 880.0, dur: 0.22, gain: 0.038 * s, pan: 0.15, wet: 0.34 });
        break;
      }

      case "close": {
        this._flightHotas(bus, t, pan, 0.72 * s, false);
        this._shapedNoise(bus, { t: t + 0.012, dur: 0.095, buf: "pink", fType: "bandpass", f0: 1150, f1: 420, Q: 1.5, gain: 0.085 * s, pan: 0, wet: 0.22, atk: 0.008 });
        const seal = t + 0.068;
        this._subImpact(bus, { t: seal, dur: 0.145, f0: 108, f1: 34, gain: 0.32 * s, pan: 0, wet: 0.18, satHarmonic: 0.44 });
        this._flightDetent(bus, seal, 2250, 132, 0.0, 1.1 * s);
        break;
      }

      case "zoomIn": {
        const idx = step !== null ? step : this.zoomStep;
        const pitch = Math.pow(1.045, idx - 3);
        this._flightDetent(bus, t, 3350 * pitch, 185 * pitch, pan, 1.0 * s);
        if (tierHit || idx % 3 === 0) {
          this._avionicsTone(bus, { t: t + 0.028, freq: 880 * Math.pow(1.06, Math.floor(idx / 3)), dur: 0.072, gain: 0.028 * s, pan, wet: 0.26 });
        }
        break;
      }

      case "zoomOut": {
        const idx = step !== null ? step : this.zoomStep;
        const pitch = Math.pow(1.045, idx - 3);
        this._flightDetent(bus, t, 2750 * pitch, 155 * pitch, pan, 0.94 * s);
        break;
      }

      case "navForward": {
        const p0 = clamp(pan - 0.28, -0.85, 0.85);
        const p1 = clamp(pan + 0.28, -0.85, 0.85);
        this._flightDetent(bus, t, 2900, 148, p0, 0.78 * s);
        this._flightHotas(bus, t + 0.032, p1, 0.82 * s, false);
        this._avionicsTone(bus, { t: t + 0.056, freq: 1318.51, dur: 0.058, gain: 0.036 * s, pan: p1, wet: 0.24 });
        break;
      }

      case "navBack": {
        const p0 = clamp(pan + 0.28, -0.85, 0.85);
        const p1 = clamp(pan - 0.28, -0.85, 0.85);
        this._flightDetent(bus, t, 2550, 138, p0, 0.76 * s);
        this._flightHotas(bus, t + 0.032, p1, 0.76 * s, false);
        this._avionicsTone(bus, { t: t + 0.056, freq: 880.0, dur: 0.062, gain: 0.034 * s, pan: p1, wet: 0.24 });
        break;
      }

      case "navSwitch": {
        this._flightDetent(bus, t, 3100, 160, -0.32, 0.82 * s);
        this._flightDetent(bus, t + 0.028, 3180, 162, 0.0, 0.86 * s);
        this._flightDetent(bus, t + 0.056, 3260, 164, 0.32, 0.9 * s);
        const lock = t + 0.092;
        this._subImpact(bus, { t: lock, dur: 0.135, f0: 122, f1: 36, gain: 0.3 * s, pan: 0, wet: 0.18, satHarmonic: 0.48 });
        this._flightHotas(bus, lock + 0.003, 0, 1.0 * s, true);
        this._avionicsTone(bus, { t: lock + 0.036, freq: 880.0, dur: 0.11, gain: 0.042 * s, pan: 0, wet: 0.28 });
        break;
      }

      case "drag":
        if (engaged) {
          this._flightHotas(bus, t, pan, 0.95 * s, true);
          this._avionicsTone(bus, { t: t + 0.026, freq: 1046.5, dur: 0.054, gain: 0.038 * s, pan, wet: 0.22 });
        } else {
          this._subImpact(bus, { t, dur: 0.11, f0: 138, f1: 36, gain: 0.28 * s, pan, wet: 0.16, satHarmonic: 0.48 });
          this._flightHotas(bus, t + 0.006, pan, 1.05 * s, true);
        }
        break;

      case "hero": {
        this._subImpact(bus, { t, dur: 0.11, f0: 175, f1: 42, gain: 0.34 * s, pan: 0, wet: 0.18, satHarmonic: 0.5 });
        this._flightHotas(bus, t + 0.004, 0, 1.08 * s, true);
        this._flightDetent(bus, t + 0.095, 3150, 165, -0.35, 0.92 * s);
        this._flightDetent(bus, t + 0.155, 3300, 170, 0.0, 0.96 * s);
        this._flightDetent(bus, t + 0.215, 3450, 175, 0.35, 1.0 * s);
        const lock = t + 0.295;
        this._subImpact(bus, { t: lock, dur: 0.15, f0: 122, f1: 34, gain: 0.34 * s, pan: 0, wet: 0.2, satHarmonic: 0.48 });
        this._flightHotas(bus, lock + 0.004, 0, 1.02 * s, true);
        this._avionicsTone(bus, { t: lock + 0.048, freq: 587.33, dur: 0.14, gain: 0.046 * s, pan: -0.18, wet: 0.3 });
        this._avionicsTone(bus, { t: lock + 0.145, freq: 880.0, dur: 0.24, gain: 0.048 * s, pan: 0.16, wet: 0.34 });
        this._avionicsTone(bus, { t: lock + 0.145, freq: 1174.66, dur: 0.26, gain: 0.032 * s, pan: 0.0, wet: 0.36 });
        break;
      }
    }
  }

  // ---- Studio Synthesis Primitives ----

  _labPulse(bus, { t, freq, dur = 0.048, gain = 0.088, harmonic = 0.26, pan = 0, wet = 0.22, atk = 0.0018 }) {
    const ctx = this.ctx;
    const safeGain = Math.max(0.0002, gain);
    const sum = ctx.createGain();

    const fOsc = ctx.createOscillator();
    fOsc.type = "sine";
    fOsc.frequency.setValueAtTime(freq, t);
    const fG = ctx.createGain();
    fG.gain.value = 0.82;
    fOsc.connect(fG);
    fG.connect(sum);

    const hOsc = ctx.createOscillator();
    hOsc.type = "triangle";
    hOsc.frequency.setValueAtTime(Math.min(11500, freq * 2.0), t);
    const hG = ctx.createGain();
    hG.gain.setValueAtTime(0.0001, t);
    hG.gain.linearRampToValueAtTime(Math.max(0.0002, harmonic), t + atk);
    hG.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.012, dur * 0.58));
    hOsc.connect(hG);
    hG.connect(sum);

    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(Math.min(6200, freq * 1.45), t);
    bp.Q.value = 1.05;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(safeGain, t + atk);
    env.gain.setValueAtTime(Math.max(0.0002, safeGain * 0.85), t + Math.min(dur * 0.35, 0.014));
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    sum.connect(bp);
    bp.connect(env);
    this._route(bus, env, pan, wet);

    fOsc.start(t);
    hOsc.start(t);
    fOsc.stop(t + dur + 0.015);
    hOsc.stop(t + dur + 0.015);

    this._shapedNoise(bus, { t, dur: 0.003, buf: "white", fType: "highpass", f0: 4200, Q: 1.0, gain: safeGain * 0.42, pan, wet: wet * 0.4, atk: 0.0005 });
  }

  _dryClick(bus, { t, freq = 1900, Q = 2.0, dur = 0.007, gain = 0.14, bodyF0 = 115, bodyF1 = 50, bodyDur = 0.03, bodyGain = 0.2, pan = 0, wet = 0.05 }) {
    const ctx = this.ctx;
    this._shapedNoise(bus, { t, dur, buf: "white", fType: "bandpass", f0: freq, f1: freq * 0.65, Q, gain, pan, wet, atk: 0.0008 });

    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(Math.max(30, bodyF0), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(28, bodyF1), t + bodyDur * 0.78);

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 340;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, bodyGain), t + 0.0018);
    g.gain.exponentialRampToValueAtTime(0.0001, t + bodyDur);

    osc.connect(lp);
    lp.connect(g);
    this._route(bus, g, pan, wet * 0.6);
    osc.start(t);
    osc.stop(t + bodyDur + 0.012);
  }

  _subImpact(bus, { t, dur, f0, f1, gain, pan = 0, wet = 0.34, satHarmonic = 0.34 }) {
    const ctx = this.ctx;
    const safeGain = Math.max(0.0002, gain);

    const sub = ctx.createOscillator();
    sub.type = "sine";
    sub.frequency.setValueAtTime(Math.max(24, f0), t);
    sub.frequency.exponentialRampToValueAtTime(Math.max(24, f1), t + dur * 0.68);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(safeGain, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    sub.connect(g);
    this._route(bus, g, pan, wet * 0.5);
    sub.start(t);
    sub.stop(t + dur + 0.02);

    if (satHarmonic > 0.01) {
      const body = ctx.createOscillator();
      body.type = "triangle";
      body.frequency.setValueAtTime(Math.max(48, f0 * 1.98), t);
      body.frequency.exponentialRampToValueAtTime(Math.max(46, f1 * 1.98), t + dur * 0.52);

      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(420, t);
      lp.frequency.exponentialRampToValueAtTime(125, t + dur * 0.58);

      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.0001, t);
      bg.gain.linearRampToValueAtTime(Math.max(0.0002, safeGain * satHarmonic), t + 0.0025);
      bg.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.6);
      body.connect(lp);
      lp.connect(bg);
      this._route(bus, bg, pan, wet);
      body.start(t);
      body.stop(t + dur * 0.65 + 0.02);
    }
  }

  _velvetBwoom(bus, { t, dur, fRoot, fStart = 90, fPeak = 520, fEnd = 120, gain = 0.2, pan = 0, wet = 0.48 }) {
    const ctx = this.ctx;
    const safeGain = Math.max(0.0002, gain);
    const sum = ctx.createGain();

    const detunes = [-8, 0, 8.5];
    const pans = [-0.36, 0, 0.36];
    const oscs = [];

    for (let i = 0; i < detunes.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(fRoot * 0.99, t);
      osc.frequency.exponentialRampToValueAtTime(fRoot, t + 0.075);
      osc.frequency.exponentialRampToValueAtTime(fRoot * 0.99, t + dur);
      osc.detune.value = detunes[i];

      const vg = ctx.createGain();
      vg.gain.value = 0.28;
      osc.connect(vg);
      if (ctx.createStereoPanner) {
        const vp = ctx.createStereoPanner();
        vp.pan.value = clamp(pan + pans[i] * 0.45, -0.85, 0.85);
        vg.connect(vp);
        vp.connect(sum);
      } else {
        vg.connect(sum);
      }
      oscs.push(osc);
    }

    const subOsc = ctx.createOscillator();
    subOsc.type = "triangle";
    subOsc.frequency.setValueAtTime(fRoot * 0.5, t);
    const subG = ctx.createGain();
    subG.gain.value = 0.48;
    subOsc.connect(subG);
    subG.connect(sum);
    oscs.push(subOsc);

    const lp1 = ctx.createBiquadFilter();
    const lp2 = ctx.createBiquadFilter();
    lp1.type = lp2.type = "lowpass";
    lp1.Q.value = 1.15;
    lp2.Q.value = 0.85;
    for (const f of [lp1, lp2]) {
      f.frequency.setValueAtTime(fStart, t);
      f.frequency.exponentialRampToValueAtTime(fPeak, t + Math.min(0.14, dur * 0.24));
      f.frequency.exponentialRampToValueAtTime(fEnd, t + dur);
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(safeGain, t + 0.042);
    env.gain.setValueAtTime(Math.max(0.0002, safeGain * 0.88), t + dur * 0.24);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    sum.connect(lp1);
    lp1.connect(lp2);
    lp2.connect(env);
    this._route(bus, env, pan, wet);

    for (const o of oscs) {
      o.start(t);
      o.stop(t + dur + 0.04);
    }
  }

  _preSuck(bus, { t, dur, f0, f1, gain, pan = 0, wet = 0.22 }) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.bufs.pink;
    const offset = Math.random() * Math.max(0.1, src.buffer.duration - dur - 0.1);

    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 1.3;
    bp.frequency.setValueAtTime(f0, t);
    bp.frequency.exponentialRampToValueAtTime(f1, t + dur);

    const peakT = t + Math.max(0.004, dur - 0.003);
    const endT = Math.max(peakT + 0.002, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), peakT);
    g.gain.linearRampToValueAtTime(0.0001, endT);

    src.connect(bp);
    bp.connect(g);
    this._route(bus, g, pan, wet);
    src.start(t, offset, dur + 0.015);
  }

  _shapedNoise(bus, { t, dur, buf = "white", fType = "bandpass", f0 = 2400, f1 = null, Q = 2.4, gain = 0.12, pan = 0, wet = 0.2, atk = 0.002 }) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.bufs[buf];
    const offset = Math.random() * Math.max(0.1, src.buffer.duration - dur - 0.1);

    const flt = ctx.createBiquadFilter();
    flt.type = fType;
    flt.Q.value = Q;
    flt.frequency.setValueAtTime(Math.max(40, f0), t);
    if (f1 && f1 !== f0) flt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, gain), t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(atk + 0.004, dur));

    src.connect(flt);
    flt.connect(g);
    this._route(bus, g, pan, wet);
    src.start(t, offset, dur + 0.02);
  }

  _slenderTone(bus, { t, dur, freq, gain = 0.11, atk = 0.005, pan = 0, wet = 0.34, air = 0.012, warmth = 0.18, shimmer = false }) {
    const ctx = this.ctx;
    const safeGain = Math.max(0.0002, gain);

    const pair = [
      { f: freq - 0.32, p: clamp(pan - 0.14, -0.88, 0.88) },
      { f: freq + 0.35, p: clamp(pan + 0.14, -0.88, 0.88) },
    ];
    for (const voice of pair) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(voice.f, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(Math.max(0.0002, safeGain * 0.56), t + atk);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g);
      this._route(bus, g, voice.p, wet);
      osc.start(t);
      osc.stop(t + dur + 0.025);
    }

    const partials = [
      { mult: 2.0, amp: warmth, dScale: 0.5 },
      { mult: 3.003, amp: warmth * 0.28, dScale: 0.28 },
    ];
    for (const part of partials) {
      const hz = freq * part.mult;
      if (hz > 13500 || part.amp < 0.005) continue;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(hz, t);
      const d = Math.max(0.05, dur * part.dScale);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(Math.max(0.0002, safeGain * part.amp), t + Math.max(0.002, atk * 0.7));
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      osc.connect(g);
      this._route(bus, g, pan, wet * 0.85);
      osc.start(t);
      osc.stop(t + d + 0.02);
    }

    if (shimmer && freq * 2 < 9500) {
      const ts = t + 0.075;
      const shDur = dur * 0.72;
      const sh = ctx.createOscillator();
      sh.type = "sine";
      sh.frequency.setValueAtTime(freq * 2.0, ts);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, ts);
      sg.gain.linearRampToValueAtTime(Math.max(0.0002, safeGain * 0.11), ts + 0.12);
      sg.gain.exponentialRampToValueAtTime(0.0001, ts + shDur);
      sh.connect(sg);
      this._route(bus, sg, clamp(-pan * 0.4, -0.85, 0.85), 0.75, 0.0);
      sh.start(ts);
      sh.stop(ts + shDur + 0.025);
    }

    if (air > 0.002) {
      this._shapedNoise(bus, {
        t,
        dur: 0.018,
        buf: "pink",
        fType: "bandpass",
        f0: Math.min(6800, freq * 3.4),
        f1: Math.min(7600, freq * 3.9),
        Q: 2.2,
        gain: air,
        pan,
        wet: wet * 0.45,
        atk: 0.0018,
      });
    }
  }

  _flightHotas(bus, t, pan = 0, scale = 1.0, heavy = false) {
    this._shapedNoise(bus, { t, dur: 0.006, buf: "white", fType: "bandpass", f0: 3600, Q: 3.4, gain: 0.11 * scale, pan, wet: 0.12, atk: 0.001 });
    this._shapedNoise(bus, { t: t + 0.006, dur: 0.009, buf: "white", fType: "bandpass", f0: 4800, Q: 2.8, gain: 0.21 * scale, pan, wet: 0.18, atk: 0.001 });
    this._flightAlloy(bus, { t: t + 0.0065, dur: heavy ? 0.045 : 0.024, f0: 940, ratios: [1.0, 2.75, 4.62], gain: 0.055 * scale, pan, wet: 0.2 });
    this._subImpact(bus, { t: t + 0.01, dur: heavy ? 0.068 : 0.036, f0: heavy ? 148 : 185, f1: heavy ? 42 : 66, gain: (heavy ? 0.2 : 0.12) * scale, pan, wet: 0.1, satHarmonic: 0.5 });
  }

  _flightDetent(bus, t, notchHz = 2850, shaftHz = 160, pan = 0, scale = 1.0) {
    this._shapedNoise(bus, { t, dur: 0.007, buf: "white", fType: "bandpass", f0: notchHz, Q: 4.8, gain: 0.115 * scale, pan, wet: 0.12, atk: 0.001 });
    this._subImpact(bus, { t, dur: 0.022, f0: shaftHz, f1: Math.max(48, shaftHz * 0.42), gain: 0.08 * scale, pan, wet: 0.08, satHarmonic: 0.45 });
  }

  _avionicsTone(bus, { t, freq, dur = 0.08, gain = 0.042, pan = 0, wet = 0.26 }) {
    const ctx = this.ctx;
    const safeGain = Math.max(0.0002, gain);

    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, t);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(safeGain, t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(env);
    if (freq * 2 < 11000) {
      const ov = ctx.createOscillator();
      ov.type = "sine";
      ov.frequency.setValueAtTime(freq * 2, t);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.0001, t);
      og.gain.linearRampToValueAtTime(Math.max(0.0002, safeGain * 0.22), t + 0.003);
      og.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.02, dur * 0.55));
      ov.connect(og);
      this._route(bus, og, pan, wet * 0.85);
      ov.start(t);
      ov.stop(t + Math.max(0.025, dur * 0.6));
    }

    this._route(bus, env, pan, wet);
    osc.start(t);
    osc.stop(t + dur + 0.015);
  }

  _flightAlloy(bus, { t, dur = 0.055, f0 = 780, ratios = [1.0, 2.756, 4.19, 6.31], gain = 0.095, pan = 0, wet = 0.28 }) {
    const ctx = this.ctx;
    const safeGain = Math.max(0.0002, gain);
    this._shapedNoise(bus, { t, dur: 0.0055, buf: "white", fType: "bandpass", f0: Math.min(9500, f0 * 4.4), Q: 3.4, gain: safeGain * 1.5, pan, wet: wet * 0.7, atk: 0.001 });
    ratios.forEach((r, idx) => {
      const hz = f0 * r;
      if (hz > 11500) return;
      const d = dur / (1 + idx * 0.78);
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? "triangle" : "sine";
      osc.frequency.setValueAtTime(hz, t);
      osc.frequency.exponentialRampToValueAtTime(hz * 0.985, t + d);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(Math.max(0.0002, safeGain * Math.pow(0.54, idx)), t + 0.0012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.008, d));
      osc.connect(g);
      this._route(bus, g, pan, wet);
      osc.start(t);
      osc.stop(t + d + 0.012);
    });
  }
}

// ---- Low-level Procedural Impulse Responses, Drive Curves & Noise Buffers ----

function makeDarkStageIR(ctx, duration) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * duration);
  const buf = ctx.createBuffer(2, len, sr);
  const earlyTaps = [
    [0.007, 0.34, -0.25],
    [0.013, -0.28, 0.3],
    [0.022, 0.2, 0.18],
    [0.034, -0.15, -0.25],
  ];
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    let lp2 = 0;
    for (let i = 0; i < len; i++) {
      const frac = i / len;
      const bright = 0.26 * (1 - frac * 0.78) + 0.04;
      const env = Math.exp(-frac * 5.2) * Math.min(1, i / (sr * 0.012));
      const n = Math.random() * 2 - 1;
      lp = lp * (1 - bright) + n * bright;
      lp2 = lp2 * 0.6 + lp * 0.4;
      d[i] = lp2 * env * 0.3;
    }
    for (const [sec, amp, bias] of earlyTaps) {
      const idx = Math.floor((sec + (ch === 1 ? 0.0012 : 0)) * sr);
      const g = amp * (ch === 0 ? 1 - bias * 0.3 : 1 + bias * 0.3);
      if (idx > 0 && idx < len - 2) d[idx] += g;
    }
  }
  return buf;
}

function makeSilkChamberIR(ctx, duration) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * duration);
  const preDelaySamples = Math.floor(sr * 0.016);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    let hpPrev = 0;
    for (let i = preDelaySamples; i < len; i++) {
      const k = i - preDelaySamples;
      const frac = k / (len - preDelaySamples);
      const bloom = Math.min(1, k / (sr * 0.045));
      const decay = Math.exp(-frac * 5.8);
      const bright = 0.48 * (1 - frac * 0.58) + 0.1;
      const n = Math.random() * 2 - 1;
      lp = lp * (1 - bright) + n * bright;
      const airy = lp - hpPrev * 0.4;
      hpPrev = lp;
      d[i] = airy * bloom * decay * 0.26;
    }
  }
  return buf;
}

function makeBulkheadIR(ctx, duration) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * duration);
  const buf = ctx.createBuffer(2, len, sr);
  const earlyTaps = [
    [2.2, 0.46],
    [5.6, -0.36],
    [10.8, 0.25],
    [17.6, -0.16],
  ];
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const env = Math.pow(Math.max(0, 1 - i / sr / duration), 3.8);
      lp = lp * 0.56 + (Math.random() * 2 - 1) * 0.44;
      d[i] = lp * env * 0.26;
    }
    for (const [ms, amp] of earlyTaps) {
      const idx = Math.floor((ms / 1000) * sr) + (ch === 0 ? 0 : Math.floor(sr * 0.00065));
      if (idx >= 0 && idx < len - 2) {
        d[idx] += amp;
        d[idx + 1] -= amp * 0.4;
      }
    }
  }
  return buf;
}

function makeAnalogDriveCurve(drive = 1.7, asym = 0.05) {
  const n = 2048;
  const curve = new Float32Array(n);
  const norm = Math.tanh(drive);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = Math.tanh((x + asym * x * x) * drive) / norm;
  }
  return curve;
}

function makeWhiteNoise(ctx, seconds) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  return buf;
}

function makePinkNoise(ctx, seconds) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.12;
      b6 = w * 0.115926;
    }
  }
  return buf;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}
