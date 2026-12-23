// =========================================================================
// 5D Orthogonal Epistemic Basis, Dreyfuss Kind Glyphs & Graph Model
// =========================================================================

export const WORLD_W = 480;
export const WORLD_H = 780;

export const LAYOUTS = ["constellation", "sunburst", "grid", "spectra"];
export const LAYOUT_NAMES = {
  constellation: "STELLAR",
  sunburst: "ORBIT",
  grid: "MATRIX",
  spectra: "SPECTRA",
};

export const TOUR_PATH = ["CL-01", "TH-02", "HF-02", "HF-03", "AU-01", "AU-02", "AU-03", "MS-05", "PR-03"];

export const BASIS = [
  { sym: "Φ₁", code: "MASS", name: "Mass & Logistics" },
  { sym: "Φ₂", code: "THRM", name: "Thermal & Energy" },
  { sym: "Φ₃", code: "BIO", name: "Bio-Ecological" },
  { sym: "Φ₄", code: "COGN", name: "Human Factors" },
  { sym: "Φ₅", code: "AUTO", name: "Autonomy & Control" },
];

export const KIND_GLYPHS = {
  SYNTHESIS:
    '<svg class="kind-glyph" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.25"><circle cx="6" cy="6" r="4.5"/><circle cx="6" cy="6" r="1.6" fill="currentColor"/></svg>',
  TENSION:
    '<svg class="kind-glyph" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.25"><polygon points="6,1.2 10.8,6 6,10.8 1.2,6"/><line x1="6" y1="3.6" x2="6" y2="8.4"/></svg>',
  MECHANISM:
    '<svg class="kind-glyph" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.25"><circle cx="2.6" cy="6" r="1.6"/><circle cx="9.4" cy="6" r="1.6"/><line x1="4.2" y1="6" x2="7.8" y2="6"/></svg>',
  CONSTRAINT:
    '<svg class="kind-glyph" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.25"><path d="M4.2 1.8 H1.8 V10.2 H4.2 M7.8 1.8 H10.2 V10.2 H7.8"/><line x1="4.2" y1="6" x2="7.8" y2="6"/></svg>',
  HYPOTHESIS:
    '<svg class="kind-glyph" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.25"><circle cx="6" cy="6" r="4.5" stroke-dasharray="2.5 2"/><circle cx="6" cy="6" r="1.2" fill="currentColor"/></svg>',
  MITIGATION:
    '<svg class="kind-glyph" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.25"><polygon points="6,1.6 10.5,9.8 1.5,9.8"/></svg>',
};

const DOMAINS = [
  { id: "D1", deck: 0, label: "Ecology", short: "Closed-Loop Ecology", x: 145, y: 34 },
  { id: "D2", deck: 1, label: "Thermal & Propulsion", short: "Thermal & Propulsion", x: 365, y: 128 },
  { id: "D3", deck: 2, label: "Human Factors", short: "Human Factors", x: 235, y: 312 },
  { id: "D4", deck: 3, label: "Governance", short: "Latency & Governance", x: 132, y: 522 },
  { id: "D5", deck: 4, label: "Resilience", short: "Resilience Architecture", x: 346, y: 626 },
];

const RAW_NODES = [
  // Deck 0: Ecology
  {
    id: "CL-01", deck: 0, short: "Bio Closure", title: "Bioregenerative Closure", kind: "SYNTHESIS", tension: false,
    x: 134, y: 78, v: [0.76, 0.34, 0.94, 0.28, 0.22],
    claim: "Closed O2/H2O loops slash resupply mass by 84%, coupling survival directly to biological stability.",
    factors: [["Resupply mass reduction", 0.44], ["Metabolic transient lag", 0.34], ["Microbiome drift risk", 0.22]],
    precedent: "Biosphere 2 (1991)",
  },
  {
    id: "CL-02", deck: 0, short: "Microbial Drift", title: "Microbial Drift", kind: "TENSION", tension: true,
    x: 64, y: 146, v: [0.18, 0.28, 0.96, 0.24, 0.42],
    claim: "Unchecked microbiome evolution shifts gas exchange faster than passive scrubbers can absorb.",
    factors: [["Nonlinear CO2 oscillation", 0.48], ["Heat-exchanger biofilm", 0.31], ["Nutrient lock-up", 0.21]],
    precedent: "Mir / ISS Biofilm Studies",
  },
  {
    id: "CL-03", deck: 0, short: "Thermal-Bio Link", title: "Thermal-Bio Coupling", kind: "MECHANISM", tension: false,
    x: 196, y: 158, v: [0.24, 0.84, 0.82, 0.16, 0.28],
    claim: "Hydroponic transpiration rejects latent heat that directly loads cabin dehumidifiers and radiators.",
    factors: [["Latent humidity spike", 0.46], ["Photoperiod thermal swing", 0.33], ["Condensate recovery load", 0.21]],
    precedent: "ESA MELiSSA Program",
  },
  {
    id: "CL-04", deck: 0, short: "Chem Buffer", title: "Physicochemical Buffer", kind: "MITIGATION", tension: false,
    x: 92, y: 224, v: [0.68, 0.44, 0.72, 0.18, 0.56],
    claim: "Warm-standby Sabatier and electrolysis beds absorb biological transients without crew intervention.",
    factors: [["Instant transient damping", 0.5], ["Spare mass penalty", 0.3], ["Standby power draw", 0.2]],
    precedent: "ISS Hybrid ECLSS",
  },
  {
    id: "CL-05", deck: 0, short: "VOC Creep", title: "Trace Contaminant Creep", kind: "CONSTRAINT", tension: false,
    x: 244, y: 72, v: [0.22, 0.24, 0.78, 0.74, 0.31],
    claim: "Off-gassed VOCs accumulate below alarm thresholds yet steadily erode sleep and executive judgment.",
    factors: [["Sub-alarm cognitive drag", 0.45], ["Catalyst saturation curve", 0.35], ["Continuous mass-spec duty", 0.2]],
    precedent: "Submarine Human Factors",
  },

  // Deck 1: Thermal & Propulsion
  {
    id: "TH-01", deck: 1, short: "Radiator Ceiling", title: "Radiator Area Bottleneck", kind: "CONSTRAINT", tension: false,
    x: 374, y: 76, v: [0.88, 0.96, 0.14, 0.08, 0.18],
    claim: "Vacuum heat rejection scales only with T⁴, making radiator wing mass the hard ceiling on power.",
    factors: [["T⁴ radiative physics cap", 0.52], ["Micrometeoroid puncture", 0.28], ["Structural inertia load", 0.2]],
    precedent: "NASA Kilopower / Prometheus",
  },
  {
    id: "TH-02", deck: 1, short: "Loop Cavitation", title: "Two-Phase Cavitation", kind: "TENSION", tension: true,
    x: 336, y: 174, v: [0.32, 0.95, 0.12, 0.38, 0.78],
    claim: "Rapid reactor throttling triggers vapor pockets in liquid-metal manifolds faster than ground response.",
    factors: [["Suction-head vapor collapse", 0.49], ["Pump impeller erosion", 0.29], ["Sub-second bypass demand", 0.22]],
    precedent: "Liquid-Metal Reactor Loops",
  },
  {
    id: "PR-01", deck: 1, short: "Continuous Burn", title: "High-Isp Continuous Burn", kind: "MECHANISM", tension: false,
    x: 422, y: 236, v: [0.84, 0.88, 0.1, 0.22, 0.44],
    claim: "Low-thrust electric propulsion halves transit radiation dose while demanding uninterrupted thermal uptime.",
    factors: [["Transit radiation cut", 0.42], ["Zero-margin radiator uptime", 0.36], ["Asymmetric abort window", 0.22]],
    precedent: "VASIMR / Hall-Effect Missions",
  },
  {
    id: "PR-02", deck: 1, short: "Cryo Boil-Off", title: "Cryogenic Boil-Off", kind: "CONSTRAINT", tension: false,
    x: 312, y: 258, v: [0.82, 0.78, 0.16, 0.1, 0.34],
    claim: "Multi-month transit leaks stored hydrogen unless active cryocoolers share electrical headroom.",
    factors: [["Cryocooler bus contention", 0.44], ["Sunshield attitude lock", 0.34], ["Ullage vent mass loss", 0.22]],
    precedent: "Artemis Cryo Fluid Mgmt",
  },
  {
    id: "PR-03", deck: 1, short: "Shared HVDC Bus", title: "Zero-Margin Power Bus", kind: "TENSION", tension: true,
    x: 406, y: 326, v: [0.54, 0.86, 0.42, 0.36, 0.68],
    claim: "Sharing one HVDC backbone across propulsion and habitat turns thermal trips into life-support hazards.",
    factors: [["Cross-domain fault coupling", 0.47], ["Galvanic isolation speed", 0.32], ["Flywheel ride-through cap", 0.21]],
    precedent: "Apollo 13 Bus Isolation",
  },

  // Deck 2: Human Factors
  {
    id: "HF-01", deck: 2, short: "Circadian Drift", title: "Circadian Desynchrony", kind: "MECHANISM", tension: false,
    x: 78, y: 314, v: [0.1, 0.14, 0.64, 0.94, 0.26],
    claim: "Lack of solar zeitgebers and noisy shift handoffs steadily erode executive judgment past day 120.",
    factors: [["Executive decision fatigue", 0.46], ["Spectral light desync", 0.32], ["Shift-handoff error cluster", 0.22]],
    precedent: "Mars500 / Antarctic Winter",
  },
  {
    id: "HF-02", deck: 2, short: "Cognitive Tunnel", title: "Cognitive Tunneling", kind: "TENSION", tension: true,
    x: 204, y: 356, v: [0.08, 0.36, 0.18, 0.96, 0.74],
    claim: "Under cascading alarms, operators fixate on one local gauge and lose sight of upstream causal topology.",
    factors: [["Alarm-flood fixation", 0.48], ["Lost upstream visibility", 0.34], ["Time-compressed misdiagnosis", 0.18]],
    precedent: "Three Mile Island / AF447",
  },
  {
    id: "HF-03", deck: 2, short: "Dreyfuss Legibility", title: "Ergonomic Legibility", kind: "SYNTHESIS", tension: false,
    x: 112, y: 408, v: [0.12, 0.18, 0.22, 0.98, 0.66],
    claim: "Instruments must match human perceptual bandwidth—unfolding focal precision while preserving peripheral context.",
    factors: [["Focus+Context spatial memory", 0.45], ["Pre-attentive fault salience", 0.35], ["Zero decorative clutter", 0.2]],
    precedent: "Henry Dreyfuss (1955)",
  },
  {
    id: "HF-04", deck: 2, short: "Crew Autonomy", title: "Crew Authority Shift", kind: "HYPOTHESIS", tension: false,
    x: 298, y: 398, v: [0.14, 0.16, 0.28, 0.88, 0.84],
    claim: "Once round-trip signal delay passes 15 minutes, rigid Earth micro-scheduling triggers operational friction.",
    factors: [["Psychological ownership", 0.44], ["Ground-crew schedule clash", 0.34], ["Local priority adaptation", 0.22]],
    precedent: "Skylab 4 (1973)",
  },
  {
    id: "HF-05", deck: 2, short: "Auto Complacency", title: "Automation Complacency", kind: "TENSION", tension: true,
    x: 388, y: 454, v: [0.1, 0.22, 0.14, 0.9, 0.92],
    claim: "Reliable autopilot quietly atrophies crew mental models, slowing intervention during novel off-nominal cascades.",
    factors: [["Manual skill atrophy", 0.46], ["Out-of-the-loop surprise", 0.36], ["Mode-confusion delay", 0.18]],
    precedent: "Bainbridge (1983)",
  },
  {
    id: "HF-06", deck: 2, short: "Sensory Monotony", title: "Sensory Monotony", kind: "CONSTRAINT", tension: false,
    x: 72, y: 482, v: [0.36, 0.12, 0.44, 0.86, 0.14],
    claim: "Sterile, unchanging architectural volumes amplify isolation fatigue and narrow informal crew bandwidth.",
    factors: [["Isolation mood decay", 0.45], ["Acoustic / tactile flatness", 0.32], ["Reconfigurable space cost", 0.23]],
    precedent: "HI-SEAS Habitat Studies",
  },

  // Deck 3: Latency & Governance
  {
    id: "AU-01", deck: 3, short: "Light-Time Delay", title: "Light-Time Latency", kind: "CONSTRAINT", tension: false,
    x: 198, y: 478, v: [0.12, 0.24, 0.14, 0.64, 0.96],
    claim: "Up to 22-minute one-way communication lag makes real-time Earth flight control physically impossible.",
    factors: [["44m round-trip horizon", 0.52], ["Async telemetry divergence", 0.28], ["Local safety envelope", 0.2]],
    precedent: "Deep Space Network Ops",
  },
  {
    id: "AU-02", deck: 3, short: "Graded Autonomy", title: "Graded Autonomy (L0–L4)", kind: "SYNTHESIS", tension: false,
    x: 278, y: 536, v: [0.16, 0.28, 0.2, 0.84, 0.98],
    claim: "Human-controlled automation scales smoothly from manual pass-through to steerable autopilot without lock-out.",
    factors: [["Continuous L0–L4 spectrum", 0.44], ["Instant human intervention", 0.36], ["Explicit authority boundary", 0.2]],
    precedent: "Sheridan-Verplanck Scale",
  },
  {
    id: "AU-03", deck: 3, short: "Causal Twin", title: "Causal Twin Verification", kind: "MECHANISM", tension: false,
    x: 148, y: 574, v: [0.2, 0.68, 0.34, 0.58, 0.92],
    claim: "Speculative forward simulation before actuator commits exposes hidden cross-system side effects in milliseconds.",
    factors: [["Pre-computed fault branches", 0.48], ["Cross-domain impact check", 0.32], ["Sub-second cache hit", 0.2]],
    precedent: "Apollo Flight Simulators",
  },
  {
    id: "AU-04", deck: 3, short: "Intent Opacity", title: "Opacity of AI Intent", kind: "TENSION", tension: true,
    x: 74, y: 636, v: [0.08, 0.16, 0.12, 0.92, 0.88],
    claim: "When agents infer unstated crew goals silently, unexplained corrective moves erode trust and trigger overrides.",
    factors: [["Partial-privacy mismatch", 0.46], ["Unexplained actuator move", 0.34], ["Trust calibration collapse", 0.2]],
    precedent: "Interface Agent Theory",
  },
  {
    id: "AU-05", deck: 3, short: "Analog Fallback", title: "Graceful Degradation", kind: "MITIGATION", tension: false,
    x: 196, y: 666, v: [0.58, 0.52, 0.34, 0.48, 0.82],
    claim: "Mechanical bypasses and local manual modes preserve survivability even under total flight-computer partition.",
    factors: [["Physical bus disconnects", 0.44], ["Passive pressure relief", 0.34], ["Zero-software safe core", 0.22]],
    precedent: "Soyuz / Apollo Analog Core",
  },

  // Deck 4: Resilience Architecture
  {
    id: "MS-01", deck: 4, short: "Mass Trade-off", title: "Mass vs. Redundancy", kind: "TENSION", tension: true,
    x: 406, y: 552, v: [0.96, 0.54, 0.44, 0.18, 0.36],
    claim: "Every kilogram of backup hardware directly taxes delta-V margin, preventing naive triple-duplication.",
    factors: [["Rocket equation exponent", 0.5], ["Dissimilar backup preference", 0.3], ["Common-mode elimination", 0.2]],
    precedent: "Tsiolkovsky Mass Budgets",
  },
  {
    id: "MS-02", deck: 4, short: "In-Situ Loop", title: "In-Situ Resource Loop", kind: "HYPOTHESIS", tension: false,
    x: 332, y: 604, v: [0.92, 0.72, 0.48, 0.16, 0.54],
    claim: "Synthesizing water and propellant locally breaks Earth logistics tethers while adding surface dust risks.",
    factors: [["Logistics tether break", 0.46], ["Electrolysis power spike", 0.32], ["Regolith seal abrasion", 0.22]],
    precedent: "Perseverance MOXIE (2021)",
  },
  {
    id: "MS-03", deck: 4, short: "Storm Shelter", title: "Radiation Storm Shelter", kind: "CONSTRAINT", tension: false,
    x: 414, y: 666, v: [0.74, 0.32, 0.68, 0.72, 0.3],
    claim: "Solar particle events demand rapid crew retreat into water-jacketed cores without losing system visibility.",
    factors: [["Dual-use H2O wall mass", 0.44], ["Portable optical HUD sync", 0.34], ["SPE alert lead time", 0.22]],
    precedent: "ISS Storm Shelter Protocol",
  },
  {
    id: "MS-04", deck: 4, short: "Modular Repair", title: "Modular Repairability", kind: "MITIGATION", tension: false,
    x: 312, y: 696, v: [0.8, 0.38, 0.34, 0.56, 0.46],
    claim: "Standardized replaceable units and onboard fabrication prevent component wear from forcing mission abort.",
    factors: [["Common connector taxonomy", 0.44], ["On-orbit additive spares", 0.34], ["Crew EVA repair time", 0.22]],
    precedent: "ISS Orbital Replaceable Units",
  },
  {
    id: "MS-05", deck: 4, short: "Shared Model", title: "Resilient Synthesis", kind: "SYNTHESIS", tension: false,
    x: 236, y: 742, v: [0.44, 0.56, 0.54, 0.9, 0.94],
    claim: "Safety emerges not from zero-fault perfection, but from transparent causal alignment between crew, habitat, and AI.",
    factors: [["Shared causal mental model", 0.46], ["Graded steering resilience", 0.32], ["Fast anomaly legibility", 0.22]],
    precedent: "Hollnagel Resilience Eng.",
  },
];

const EDGES = [
  ["CL-02", "CL-01", "destabilizes", -0.82, "gas-exchange drift breaks closure"],
  ["CL-03", "TH-01", "loads", +0.68, "latent cabin heat hits radiator"],
  ["CL-04", "CL-02", "absorbs", -0.76, "warm standby buffers CO2 swings"],
  ["CL-05", "HF-01", "aggravates", +0.62, "sub-alarm VOCs degrade sleep"],
  ["CL-01", "CL-03", "couples", +0.74, "crop bays reject transpiration heat"],
  ["CL-01", "MS-01", "relieves", -0.84, "cuts Earth consumables mass"],

  ["TH-01", "PR-01", "caps", -0.88, "T⁴ rejection bounds max thrust"],
  ["TH-02", "TH-01", "degrades", -0.79, "vapor pockets cut heat transfer"],
  ["PR-01", "TH-02", "triggers", +0.84, "throttle ramp drops suction head"],
  ["PR-02", "PR-03", "loads", +0.71, "cryocoolers contend for HVDC bus"],
  ["TH-02", "PR-03", "cascades", +0.86, "pump trip surges shared backbone"],
  ["PR-03", "CL-04", "threatens", -0.74, "bus brownout drops standby beds"],
  ["PR-01", "MS-03", "reduces", -0.66, "faster transit cuts SPE exposure"],

  ["HF-01", "HF-02", "amplifies", +0.78, "fatigue narrows attention span"],
  ["TH-02", "HF-02", "floods", +0.85, "thermal cascade spawns alarm storm"],
  ["HF-03", "HF-02", "mitigates", -0.82, "focus+context preserves causal map"],
  ["HF-06", "HF-01", "worsens", +0.64, "monotony erodes sleep architecture"],
  ["AU-01", "HF-04", "forces", +0.91, "22m lag breaks ground command"],
  ["HF-04", "AU-02", "motivates", +0.8, "crew needs adjustable authority"],
  ["HF-05", "HF-02", "worsens", +0.76, "atrophied model slows diagnosis"],
  ["AU-02", "HF-05", "counters", -0.81, "graded modes keep crew engaged"],
  ["AU-04", "HF-04", "erodes", -0.79, "silent agent actions break trust"],
  ["HF-03", "AU-04", "clarifies", -0.86, "legible diffs expose AI intent"],

  ["AU-01", "AU-03", "requires", +0.88, "no ground rehearsal in real time"],
  ["AU-03", "TH-02", "anticipates", -0.83, "forward sim catches cavitation early"],
  ["AU-03", "AU-02", "informs", +0.79, "speculative cache feeds L2–L4"],
  ["AU-04", "AU-02", "constrains", -0.72, "opacity limits safe autonomy tier"],
  ["AU-05", "PR-03", "isolates", -0.84, "physical relays shield habitat bus"],
  ["AU-05", "HF-05", "backs up", -0.69, "analog fallback survives partition"],

  ["MS-01", "CL-04", "constrains", -0.68, "backup hardware taxes delta-V"],
  ["MS-01", "MS-04", "favors", +0.75, "modular spares beat duplication"],
  ["MS-02", "MS-01", "relieves", -0.77, "local mass breaks launch ceiling"],
  ["MS-02", "PR-02", "replenishes", +0.72, "offsets transit propellant boil-off"],
  ["MS-03", "HF-03", "requires", +0.69, "portable HUD needed in storm core"],
  ["MS-04", "AU-05", "enables", +0.74, "field-swappable analog assemblies"],
  ["AU-02", "MS-05", "anchors", +0.9, "human-steered graded autonomy"],
  ["HF-03", "MS-05", "anchors", +0.89, "perceptual legibility under stress"],
  ["AU-03", "MS-05", "validates", +0.84, "continuous causal verification"],
];

export function createGraphData() {
  const nodes = RAW_NODES.map((raw) => ({
    ...raw,
    homeX: raw.x,
    homeY: raw.y,
    customX: raw.x,
    customY: raw.y,
    att: 0,
    detail: 0,
    surge: 0,
    sx: 0,
    sy: 0,
    curW: 104,
    curH: 26,
    inited: false,
  }));

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const inDeg = new Map(nodes.map((n) => [n.id, 0]));
  const outDeg = new Map(nodes.map((n) => [n.id, 0]));
  const neighbors = new Map(nodes.map((n) => [n.id, new Set()]));
  const adjList = new Map(nodes.map((n) => [n.id, []]));

  for (const [a, b] of EDGES) {
    outDeg.set(a, outDeg.get(a) + 1);
    inDeg.set(b, inDeg.get(b) + 1);
    neighbors.get(a).add(b);
    neighbors.get(b).add(a);
    adjList.get(a).push(b);
    adjList.get(b).push(a);
  }

  let maxDeg = 1;
  for (const n of nodes) maxDeg = Math.max(maxDeg, inDeg.get(n.id) + outDeg.get(n.id));

  for (const n of nodes) {
    const deg = inDeg.get(n.id) + outDeg.get(n.id);
    const normV = Math.hypot(...n.v);
    n.sigma = Math.min(0.99, 0.36 + 0.56 * (deg / maxDeg) + (n.kind === "SYNTHESIS" ? 0.06 : 0));
    n.domIdx = n.v.indexOf(Math.max(...n.v));
    const ranked = n.v.map((val, idx) => ({ val: val / normV, idx })).sort((a, b) => b.val - a.val);
    n.basisEq = `${ranked[0].val.toFixed(2)}${BASIS[ranked[0].idx].sym} + ${ranked[1].val.toFixed(2)}${BASIS[ranked[1].idx].sym}`;
  }

  const edgeCosines = EDGES.map(([a, b]) => cosineSim(nodeMap.get(a).v, nodeMap.get(b).v));

  return { nodes, edges: EDGES, domains: DOMAINS, nodeMap, inDeg, outDeg, neighbors, adjList, edgeCosines };
}

export function cosineSim(va, vb) {
  let dot = 0;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < va.length; i++) {
    dot += va[i] * vb[i];
    ma += va[i] * va[i];
    mb += vb[i] * vb[i];
  }
  return dot / Math.max(1e-6, Math.sqrt(ma * mb));
}
