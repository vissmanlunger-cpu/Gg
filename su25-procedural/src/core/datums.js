// =============================================================================
// src/core/datums.js — FROZEN Aviation Datums & Assembly Sockets for Sukhoi Su-25 / Su-25SM
// Coordinate System: Right-handed, Y-up, 1 unit = 1 meter
//   +Z = Nose forward  |  -Z = Tail aft  |  +Y = Up  |  +X = Starboard (right wing)
// =============================================================================

const DEG = Math.PI / 180;

function deepFreeze(obj) {
  if (obj && typeof obj === 'object' && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    Object.keys(obj).forEach((k) => deepFreeze(obj[k]));
  }
  return obj;
}

export const DIMENSIONS = {
  lengthWithPitot: 15.53,     // Total length including starboard PVD-18G-3M pitot (z = +8.10 to -7.43)
  fuselageLength: 14.32,      // Nose radome tip (+7.02) to parabrake cone tip (-7.30)
  wingspan: 14.36,            // Wingtip airbrake pod outer faces (x = -7.18 to +7.18)
  height: 4.80,               // Belly lowest datum (-0.92) to vertical fin tip (+3.88)
  wingAreaM2: 30.1,
  wheelTrack: 2.51,           // Main landing gear track
  wheelBase: 3.57,            // Nose-to-main gear longitudinal wheelbase
  zNoseTip: 7.02,             // Chiseled Klen-PS nose tip Z
  zPitotTip: 8.10,            // Starboard PVD-18G-3M tip Z (8.10 - (-7.43) = 15.53 m exact!)
  zTailTip: -7.43,            // Parabrake PTU cone aft tip Z
  yBellyMin: -0.92,           // Lowest fuselage / ventral structural datum
  yFinTip: 3.88               // Top of vertical fin dielectric cap (3.88 - (-0.92) = 4.80 m exact!)
};

// High-mounted TsAGI SR-16 wing engineering specification
export const WING = {
  airfoil: 'TsAGI-SR-16',
  rootChord: 3.456,           // Exact root chord at fuselage centerline projection (m)
  tipChord: 1.023,            // Exact tip chord at outer wing station (m)
  taperRatio: 3.456 / 1.023,  // 3.378
  leSweepDeg: 19.9,           // 19 deg 54 min leading-edge sweep
  leSweepRad: 19.9 * DEG,
  anhedralDeg: -2.5,          // Characteristic Su-25 negative dihedral (-2.5 deg)
  anhedralRad: -2.5 * DEG,
  incidenceDeg: 0.0,
  thicknessRoot: 0.110,       // 11.0% root thickness
  thicknessTip: 0.105,        // 10.5% tip thickness
  camber: 0.018,
  rootX: 0.78,                // Fuselage shoulder wing-root attach X
  tipX: 6.94,                 // Wingtip pod inboard root X (pods extend to +/-7.18 => 14.36 m span)
  rootLeZ: 1.92,              // Leading edge Z at rootX
  rootY: 0.62,                // High-wing vertical datum at rootX
  dogtoothX: 3.68,            // Characteristic aerodynamic dogtooth ("зуб") step at slat section 3
  dogtoothStepZ: 0.11         // Forward chord extension step on outboard leading edge (m)
};

export function wingSpanFrac(xAbs) {
  const f = (xAbs - WING.rootX) / (WING.tipX - WING.rootX);
  return Math.max(0, Math.min(1, f));
}

export function wingLeZ(xAbs) {
  const dx = Math.max(0, xAbs - WING.rootX);
  const dogtooth = xAbs >= WING.dogtoothX ? WING.dogtoothStepZ : 0.0;
  return WING.rootLeZ - dx * Math.tan(WING.leSweepRad) + dogtooth;
}

export function wingChord(xAbs) {
  const f = wingSpanFrac(xAbs);
  const base = WING.rootChord + (WING.tipChord - WING.rootChord) * f;
  const dogtooth = xAbs >= WING.dogtoothX ? WING.dogtoothStepZ : 0.0;
  return base + dogtooth;
}

export function wingTeZ(xAbs) {
  return wingLeZ(xAbs) - wingChord(xAbs);
}

export function wingY(xAbs) {
  const dx = Math.max(0, xAbs - WING.rootX);
  return WING.rootY + dx * Math.tan(WING.anhedralRad);
}

export function wingThickness(xAbs) {
  const f = wingSpanFrac(xAbs);
  return (WING.thicknessRoot + (WING.thicknessTip - WING.thicknessRoot) * f) * wingChord(xAbs);
}

export function wingBottomY(xAbs) {
  return wingY(xAbs) - wingThickness(xAbs) * 0.46;
}

export const WING_MECH = {
  // 5-section leading-edge slats (deflection 0 / 6 / 12 deg) with dogtooth on section 3
  slatSections: [
    { id: 1, x0: 1.48, x1: 2.52, chordFrac: 0.145, dogtooth: false },
    { id: 2, x0: 2.55, x1: 3.64, chordFrac: 0.150, dogtooth: false },
    { id: 3, x0: 3.68, x1: 4.78, chordFrac: 0.165, dogtooth: true },
    { id: 4, x0: 4.81, x1: 5.86, chordFrac: 0.160, dogtooth: false },
    { id: 5, x0: 5.89, x1: 6.86, chordFrac: 0.160, dogtooth: false }
  ],
  slatAnglesDeg: [0, 6, 12],
  // 2-section double-slotted flaps (0 / 10 / 40 deg)
  flapSections: [
    { id: 'inboard',  x0: 1.44, x1: 3.16, chordFrac: 0.255, trackFracs: [0.22, 0.78] },
    { id: 'outboard', x0: 3.20, x1: 4.86, chordFrac: 0.250, trackFracs: [0.24, 0.76] }
  ],
  flapAnglesDeg: [0, 10, 40],
  // Aileron on 3 brackets (+/-23 deg)
  aileron: { x0: 4.92, x1: 6.86, chordFrac: 0.24, maxAngleDeg: 23, brackets: [0.16, 0.50, 0.84] },
  // Crocodile split wingtip airbrakes (+/-55 deg outer + 90 deg inner auxiliary petals)
  airbrake: {
    outerMaxDeg: 55,
    innerAuxMaxDeg: 90,
    podLength: 2.08,
    podRadiusX: 0.23,
    podRadiusY: 0.155
  }
};

export const ENGINES = {
  designation: 'R-95Sh / R-195',
  r95Length: 3.30,
  r95Diameter: 0.914,
  r195Length: 2.88,
  r195Diameter: 0.805,
  centerX: 1.18,              // Port/Starboard nacelle centerline X
  centerY: -0.05,             // Beneath wing root shoulder
  intakeZ: 2.02,              // Intake plane center Z
  intakeCantDeg: 7.0,         // Oblique side-view intake face cant (7 deg)
  intakeCantRad: 7.0 * DEG,
  splitterGapM: 0.060,        // Exact 60 mm boundary-layer diverter gap from fuselage flank
  compressorBlades: 28,       // >= 24 twisted blades rendered via InstancedMesh
  nozzleZ: -4.25,             // Exhaust nozzle exit plane Z
  nozzlePitchDownDeg: 2.5,    // Downward nozzle thrust cant (2.5 deg)
  nozzlePitchDownRad: 2.5 * DEG,
  ejectorGapM: 0.032,         // Annular cooling ejector air gap around nozzle
  nozzlePetals: 20,           // Overlapping convergent nozzle petals (InstancedMesh)
  hasR195Tailcone: true
};

export const TAIL = {
  fin: {
    rootY: 0.56,
    tipY: 3.88,               // Matches DIMENSIONS.yFinTip (overall 4.80 m height)
    rootLeZ: -3.28,
    rootChord: 3.12,
    tipLeZ: -6.28,
    tipChord: 1.06,
    thicknessRatio: 0.088,
    dielectricCapY: 3.34,     // Top radio-transparent green cap
    rudderHingeZFrac: 0.72,
    yawDamperSplitY: 2.48     // Separate upper yaw-damper rudder section on 2 hinges
  },
  stabilizer: {
    rootX: 0.34,
    tipX: 2.46,               // Total h-tail span ~4.92 m
    rootY: 0.24,
    dihedralDeg: 5.0,         // Exact +5 deg positive dihedral to clear engine jet blast!
    dihedralRad: 5.0 * DEG,
    leSweepDeg: 29.0,
    rootLeZ: -5.02,
    rootChord: 1.56,
    tipChord: 0.74,
    thicknessRatio: 0.090,    // Exact 9% airfoil thickness
    elevatorChordFrac: 0.30,
    elevatorHinges: 3,
    elevatorMaxDeg: 18
  },
  parabrake: {
    zStart: -5.85,
    zEnd: -7.43,
    yCenter: 0.52,
    radiusFront: 0.20,
    radiusAft: 0.135
  }
};

export const COCKPIT = {
  zFront: 4.92,
  zRear: 1.88,
  sillY: 0.44,
  crownY: 1.24,
  halfWidth: 0.56,
  windscreenThicknessM: 0.060, // 60 mm armored flat glass
  hingeSide: 1,                // Canopy opens to starboard (+X) on side hinges
  periscopePos: [0.0, 1.18, 3.82],
  seatPos: [0.0, 0.42, 3.14],
  hudPos: [0.0, 0.62, 4.18],
  panelPos: [0.0, 0.34, 4.14],
  stickPos: [0.0, 0.32, 3.74],
  bathtubBellyY: -0.82
};

export const FUSELAGE_FEATURES = {
  klenPs: { pos: [0.0, -0.35, 6.82], pitchRad: -0.36, radius: 0.145 },
  noseConeSplitZ: 5.92,        // Hinged nosecone seam with external quick-release latches
  gsh30: {
    pos: [-0.26, -0.78, 4.88], // Port underside under armored cockpit
    barrelLength: 1.50,        // Exact 1.5 m twin 30 mm barrels
    barrelSpacing: 0.082
  },
  noseGearBay: {
    pos: [0.18, -0.80, 4.78],  // Real Su-25 asymmetric starboard offset due to GSh-30-2!
    width: 0.34,
    length: 1.38
  },
  mainGearBays: {
    xAbs: 1.255,               // Half of 2.51 m track
    z: 1.21,                   // 3.57 m aft of nose gear (4.78 - 3.57 = 1.21 m exact!)
    width: 0.46,
    length: 1.28
  },
  boardingLadder: {
    pos: [-0.84, -0.12, 2.38], // Recessed 3-section built-in ladder on port flank aft of cockpit
    height: 0.96,
    width: 0.30
  },
  dorsalSpine: { zStart: 2.05, zEnd: -3.28, topY: 1.04 }
};

// Exact real-world ordnance specifications (meters)
export const ORDNANCE_SPECS = {
  PTB800: {
    name: 'PTB-800',
    length: 3.62,
    diameter: 0.54,
    finSpan: 0.68
  },
  FAB500_M62: {
    name: 'FAB-500 M-62',
    length: 2.450,             // Exact 2450 mm
    diameter: 0.400,           // Exact Ø400 mm
    finSpan: 0.511             // Exact 511 mm box stabilizer span
  },
  FAB250_M62: {
    name: 'FAB-250 M-62',
    length: 1.924,             // Exact 1924 mm
    diameter: 0.300,           // Exact Ø300 mm
    finSpan: 0.370
  },
  B8M1: {
    name: 'B-8M1',
    length: 2.760,             // Exact 2760 mm
    diameter: 0.520,           // Exact Ø520 mm
    tubes: 20
  },
  R60M: {
    name: 'R-60M',
    length: 2.138,             // Exact 2138 mm
    diameter: 0.120,           // Exact Ø120 mm
    finSpan: 0.390             // Exact 390 mm rear fin span
  }
};

// 10 Underwing Hardpoints (8x BD3-25 + 2x outboard APU-60) computed strictly from wing datums!
const PYLON_LAYOUT = [
  { station: 1, xAbs: 2.08, pylonType: 'BD3-25', height: 0.42, length: 1.62, store: 'PTB800' },
  { station: 2, xAbs: 3.04, pylonType: 'BD3-25', height: 0.39, length: 1.32, store: 'FAB500_M62' },
  { station: 3, xAbs: 4.02, pylonType: 'BD3-25', height: 0.37, length: 1.38, store: 'B8M1' },
  { station: 4, xAbs: 4.98, pylonType: 'BD3-25', height: 0.34, length: 1.18, store: 'FAB250_M62' },
  { station: 5, xAbs: 5.92, pylonType: 'APU-60', height: 0.26, length: 1.12, store: 'R60M' }
];

function buildPylonSockets() {
  const list = [];
  const map = {};
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'L' : 'R';
    for (const p of PYLON_LAYOUT) {
      const zAttach = wingLeZ(p.xAbs) - wingChord(p.xAbs) * 0.42;
      const yWingBottom = wingBottomY(p.xAbs);
      const spec = ORDNANCE_SPECS[p.store];
      const storeCenterY = yWingBottom - p.height - 0.055 - spec.diameter * 0.5;
      const entry = {
        id: `pylon_${tag}${p.station}`,
        side,
        station: p.station,
        pylonType: p.pylonType,
        store: p.store,
        height: p.height,
        length: p.length,
        wingMount: [side * p.xAbs, yWingBottom + 0.025, zAttach],
        rackBottom: [side * p.xAbs, yWingBottom - p.height, zAttach],
        storeCenter: [side * p.xAbs, storeCenterY, zAttach + 0.08]
      };
      list.push(entry);
      map[entry.id] = entry;
    }
  }
  return { list, map };
}

const pylonData = buildPylonSockets();
export const PYLON_STATIONS = pylonData.list;

// Micro-detail sockets: asymmetric PVD pitots, DUA-3 AoA vanes, 8x ASO-2V cassettes (256 cells), SPO-15 Bereza, antennas
export const DETAIL_SOCKETS = {
  pitotStarboard: { type: 'PVD-18G-3M', pos: [0.30, -0.22, 6.56], length: 1.54 }, // Reaches z = +8.10 m!
  pitotPort:      { type: 'PVD-7',      pos: [-0.30, -0.24, 6.58], length: 1.16 },
  duaPort:        { type: 'DUA-3',      pos: [-0.63, -0.20, 5.74], side: -1 },
  duaStarboard:   { type: 'DUA-3',      pos: [0.63, -0.20, 5.74], side: 1 },
  // 8x ASO-2V flare/chaff cassettes (4 dorsal tailboom + 4 rear engine nacelles = 8 x 32 = 256 cells!)
  aso2vBanks: [
    { pos: [-0.42, 0.72, -2.75], rot: [0.06, 0.0,  0.34] },
    { pos: [ 0.42, 0.72, -2.75], rot: [0.06, 0.0, -0.34] },
    { pos: [-0.39, 0.68, -3.38], rot: [0.06, 0.0,  0.32] },
    { pos: [ 0.39, 0.68, -3.38], rot: [0.06, 0.0, -0.32] },
    { pos: [-1.08, 0.46, -2.55], rot: [0.04, 0.0,  0.22] },
    { pos: [ 1.08, 0.46, -2.55], rot: [0.04, 0.0, -0.22] },
    { pos: [-0.98, 0.42, -3.22], rot: [0.04, 0.0,  0.20] },
    { pos: [ 0.98, 0.42, -3.22], rot: [0.04, 0.0, -0.20] }
  ],
  spo15Nodes: [
    { pos: [-0.56, -0.06, 6.08], dir: -1, kind: 'nose' },
    { pos: [ 0.56, -0.06, 6.08], dir:  1, kind: 'nose' },
    { pos: [ 0.0,   1.65, -6.58], dir: 0, kind: 'fin_aft' },
    { pos: [ 0.0,   2.78, -6.96], dir: 0, kind: 'fin_aft' }
  ],
  antennas: [
    { name: 'SO-69_nose',    pos: [0.0,  0.22,  5.68], h: 0.24, len: 0.32 },
    { name: 'RSBN_dorsal',   pos: [0.0,  1.06,  0.42], h: 0.50, len: 0.30 },
    { name: 'UHF_ventral',   pos: [0.0, -0.84,  3.22], h: 0.28, len: 0.24 },
    { name: 'IFF_ventral_L', pos: [-0.14, -0.84, 3.68], h: 0.22, len: 0.04 },
    { name: 'IFF_ventral_C', pos: [ 0.00, -0.84, 3.68], h: 0.22, len: 0.04 },
    { name: 'IFF_ventral_R', pos: [ 0.14, -0.84, 3.68], h: 0.22, len: 0.04 }
  ]
};

// Unified frozen SOCKETS dictionary consumed by all src/parts/*.js and src/assembly.js
export const SOCKETS = {
  fuselage_origin: [0, 0, 0],
  cockpit_bay:     [0, COCKPIT.sillY, 3.35],
  klen_ps_optic:   FUSELAGE_FEATURES.klenPs.pos,
  gsh30_bay:       FUSELAGE_FEATURES.gsh30.pos,
  nose_gear_bay:   FUSELAGE_FEATURES.noseGearBay.pos,
  main_gear_L:     [-FUSELAGE_FEATURES.mainGearBays.xAbs, -0.68, FUSELAGE_FEATURES.mainGearBays.z],
  main_gear_R:     [ FUSELAGE_FEATURES.mainGearBays.xAbs, -0.68, FUSELAGE_FEATURES.mainGearBays.z],
  boarding_ladder: FUSELAGE_FEATURES.boardingLadder.pos,
  wing_root_L:     [-WING.rootX, WING.rootY, WING.rootLeZ],
  wing_root_R:     [ WING.rootX, WING.rootY, WING.rootLeZ],
  wingtip_pod_L:   [-WING.tipX, wingY(WING.tipX), wingLeZ(WING.tipX) - wingChord(WING.tipX) * 0.45],
  wingtip_pod_R:   [ WING.tipX, wingY(WING.tipX), wingLeZ(WING.tipX) - wingChord(WING.tipX) * 0.45],
  engine_mount_L:  [-ENGINES.centerX, ENGINES.centerY, ENGINES.intakeZ],
  engine_mount_R:  [ ENGINES.centerX, ENGINES.centerY, ENGINES.intakeZ],
  tail_fin_root:   [0, TAIL.fin.rootY, TAIL.fin.rootLeZ],
  htail_root_L:    [-TAIL.stabilizer.rootX, TAIL.stabilizer.rootY, TAIL.stabilizer.rootLeZ],
  htail_root_R:    [ TAIL.stabilizer.rootX, TAIL.stabilizer.rootY, TAIL.stabilizer.rootLeZ],
  parabrake_cone:  [0, TAIL.parabrake.yCenter, TAIL.parabrake.zStart],
  pylons:          pylonData.map,
  details:         DETAIL_SOCKETS
};

// Explode-view disassembly vectors (meters at explode=1.0)
export const EXPLODE_VECTORS = {
  fuselage:  [0.0,  0.0,  0.0],
  cockpit:   [0.0,  1.45, 0.45],
  wings:     [0.0,  0.80, 0.0],
  wing_mech: [0.0,  1.05, -0.35],
  engines:   [0.0, -0.45, -0.30],
  tail:      [0.0,  0.75, -1.65],
  pylons:    [0.0, -0.75, 0.0],
  ordnance:  [0.0, -1.65, 0.15],
  details:   [0.0,  0.35, 0.35]
};

export const DATUMS = deepFreeze({
  DIMENSIONS,
  WING,
  WING_MECH,
  ENGINES,
  TAIL,
  COCKPIT,
  FUSELAGE_FEATURES,
  ORDNANCE_SPECS,
  PYLON_STATIONS,
  DETAIL_SOCKETS,
  SOCKETS,
  EXPLODE_VECTORS,
  wingSpanFrac,
  wingLeZ,
  wingChord,
  wingTeZ,
  wingY,
  wingThickness,
  wingBottomY
});

export default DATUMS;
