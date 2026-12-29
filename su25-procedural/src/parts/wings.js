// =============================================================================
// src/parts/wings.js — Sukhoi Su-25 / Su-25SM High-Poly Wing Structure Assembly
// Features:
//   - High-mounted TsAGI SR-16 wing (root 3.456 m -> tip 1.023 m, 19.9 deg sweep, -2.5 deg anhedral)
//   - Cosine-clustered airfoil with watertight closed TE (-0.1036) & genuine geometric washout
//   - Recessed leading-edge slat cove & trailing-edge flap/aileron cove (zero Z-fighting with wing_mech)
//   - Iconic aerodynamic dogtooth ("зуб") step at x = 3.68 m + beveled boundary-layer strake
//   - Lofted wing-to-fuselage shoulder fillets & wing-to-nacelle lower saddle fillets
//   - Wingtip airbrake pods (14.36 m exact wingspan) with aft internal hydraulic actuator core
//   - Under-pod landing/taxi lights with solidified anti-glare shields + port/starboard ANO nav lights
//   - Flush-offset fuel filler caps, access hatches & 10 machined pylon hardpoint pads
// QA_BUDGET: tris=18724 meshes=8
// =============================================================================
import * as THREE from 'three';
import {
  evalAirfoilPoint,
  resampleStationsCatmullRom,
  makeSuperellipseRing,
  loftRingsArcLengthUV,
  mirrorGeometryX,
  solidifyShell,
  makeBeveledExtrude,
  makeBeveledPanel,
  safeMergeGeometries,
  applyCreasedNormals,
  countStats
} from '../core/math_loft.js';

// Cosine-clustered TsAGI SR-16 ring supporting either full chord (0..1) or trimmed torsion-box coves
function makeWingSectionRing(st, halfSegs = 22) {
  const {
    x, y, leadZ, chord, thickness, camber = 0.018,
    xStart = 0.0, xEnd = 1.0, twistRad = 0.0
  } = st;

  const cosTw = Math.cos(twistRad);
  const sinTw = Math.sin(twistRad);
  const ring = [];

  const pushPoint = (u, sign) => {
    const xNorm = xStart + (xEnd - xStart) * u;
    const { yt, yc } = evalAirfoilPoint(xNorm, thickness, camber, 0.42);
    let yThick = yt;
    // Smooth rounded bullnose at trimmed front/rear spar cove boundaries (recessed cleanly inside retracted mech!)
    if (xStart > 0.001 && u < 0.11) {
      yThick *= Math.sin((u / 0.11) * Math.PI * 0.5) * 0.90;
    }
    if (xEnd < 0.999 && u > 0.86) {
      yThick *= Math.sin(((1.0 - u) / 0.14) * Math.PI * 0.5) * 0.88;
    }
    const localZ = -xNorm * chord;
    const localY = (yc + sign * yThick) * chord;
    // Twist about quarter-chord
    const dz = localZ + chord * 0.25;
    const rz = dz * cosTw - localY * sinTw - chord * 0.25;
    const ry = dz * sinTw + localY * cosTw;
    ring.push([x, y + ry, leadZ + rz]);
  };

  // Upper surface: LE -> TE
  for (let i = 0; i <= halfSegs; i++) {
    const beta = (i / halfSegs) * Math.PI;
    const u = 0.5 * (1 - Math.cos(beta));
    pushPoint(u, +1);
  }
  // Lower surface: TE -> LE (omit duplicate LE/TE)
  for (let i = halfSegs - 1; i >= 1; i--) {
    const beta = (i / halfSegs) * Math.PI;
    const u = 0.5 * (1 - Math.cos(beta));
    pushPoint(u, -1);
  }
  return ring;
}

// Open curved hood geometry for solidified landing-light anti-glare shield
function buildOpenGlareHood(radius = 0.078, length = 0.15, arcSegs = 14, lenSegs = 8) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const cols = arcSegs + 1;

  for (let r = 0; r <= lenSegs; r++) {
    const v = r / lenSegs;
    const z = v * length;
    const rCurr = radius * (1.0 + 0.06 * v);
    // Shield wraps over top and slightly further down on inboard side (-X on starboard pod)
    const angStart = -Math.PI * 0.72;
    const angEnd = Math.PI * 0.42;
    for (let c = 0; c <= arcSegs; c++) {
      const u = c / arcSegs;
      const ang = angStart + (angEnd - angStart) * u;
      // Forward edge sweeps back slightly near lower tips for aerodynamic glare cut
      const edgeBack = Math.pow(Math.abs(u - 0.5) * 2, 1.8) * 0.045 * v;
      positions.push(Math.sin(ang) * rCurr, Math.cos(ang) * rCurr, z - edgeBack);
      uvs.push(u, v);
    }
  }

  for (let r = 0; r < lenSegs; r++) {
    for (let c = 0; c < arcSegs; c++) {
      const a = r * cols + c;
      const b = r * cols + c + 1;
      const d = (r + 1) * cols + c;
      const e = (r + 1) * cols + c + 1;
      indices.push(a, d, b);
      indices.push(b, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildWings(ctx) {
  const { datums, mats } = ctx;
  const {
    WING,
    WING_MECH,
    PYLON_STATIONS,
    SOCKETS,
    wingSpanFrac,
    wingLeZ,
    wingChord,
    wingY,
    wingThickness,
    wingBottomY
  } = datums;

  const group = new THREE.Group();
  group.name = 'part_wings';

  const buckets = {
    airframe: [],
    airframeBelly: [],
    accentPanel: [],
    titanium: [],
    darkMetal: [],
    lampGlow: [],
    navRed: [],
    navGreen: []
  };

  function place(geo, bucket, pos, rot, scale) {
    const g = geo.clone();
    if (scale) g.scale(scale[0], scale[1], scale[2]);
    if (rot) {
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rot[0], rot[1], rot[2], 'XYZ'));
      g.applyMatrix4(m);
    }
    if (pos) g.translate(pos[0], pos[1], pos[2]);
    buckets[bucket].push(g);
    return g;
  }

  // Helper: place starboard geometry AND safe X-mirrored port twin (flipped winding + outward normals)
  function addSymmetric(starboardGeo, bucket) {
    buckets[bucket].push(starboardGeo);
    buckets[bucket].push(mirrorGeometryX(starboardGeo));
  }

  function makeWingStation(xAbs, includeDogtooth, xStart, xEnd) {
    const f = wingSpanFrac(xAbs);
    const dx = Math.max(0, xAbs - WING.rootX);
    const dt = includeDogtooth ? WING.dogtoothStepZ : 0.0;
    const leadZ = WING.rootLeZ - dx * Math.tan(WING.leSweepRad) + dt;
    const chord = WING.rootChord + (WING.tipChord - WING.rootChord) * f + dt;
    const thickness = WING.thicknessRoot + (WING.thicknessTip - WING.thicknessRoot) * f;
    const y = wingY(xAbs);
    const twistRad = -f * (1.5 * Math.PI / 180);
    return { x: xAbs, y, leadZ, chord, thickness, camber: WING.camber, xStart, xEnd, twistRad };
  }

  function loftWingPanel(x0, x1, spanSteps, includeDogtooth, xStart, xEnd, halfSegs) {
    const rings = [];
    for (let i = 0; i <= spanSteps; i++) {
      const u = i / spanSteps;
      const x = x0 + (x1 - x0) * u;
      rings.push(makeWingSectionRing(makeWingStation(x, includeDogtooth, xStart, xEnd), halfSegs));
    }
    // Starboard (+X) wing requires flipWinding: true for outward normals
    return loftRingsArcLengthUV(rings, {
      closeFront: true,
      closeBack: true,
      uvScaleU: 0.32,
      uvScaleV: 0.32,
      flipWinding: true
    });
  }

  // ---------------------------------------------------------------------------
  // 1. PRIMARY TsAGI SR-16 WING STRUCTURE (watertight coves — zero underwing sky leaks!)
  // ---------------------------------------------------------------------------
  // 1a. Embedded wing root (x = 0.52 -> 1.48, full 100% chord, merges into fuselage shoulder)
  const rootPanelR = loftWingPanel(0.52, 1.48, 6, false, 0.0, 1.0, 20);
  addSymmetric(rootPanelR, 'airframe');

  // 1b. Inboard main torsion box (x = 1.44 -> 3.68, NO dogtooth, watertight coves 0.065..0.805)
  const inBoxR = loftWingPanel(1.44, WING.dogtoothX, 11, false, 0.065, 0.805, 20);
  addSymmetric(inBoxR, 'airframe');

  // 1c. Outboard main torsion box (x = 3.68 -> 6.87, WITH +0.11 m dogtooth, watertight coves 0.070..0.818)
  const outBoxR = loftWingPanel(WING.dogtoothX, 6.87, 13, true, 0.070, 0.818, 20);
  addSymmetric(outBoxR, 'airframe');

  // 1d. Wingtip pod root closure (x = 6.84 -> 6.98, full chord entering wingtip pod)
  const tipClosureR = loftWingPanel(6.84, 6.98, 3, true, 0.0, 1.0, 18);
  addSymmetric(tipClosureR, 'airframe');

  // 1e. Inter-surface full-chord structural divider ribs closing gaps between flaps & aileron!
  const flapDividerR = loftWingPanel(3.15, 3.21, 2, false, 0.72, 0.99, 10);
  const ailDividerR = loftWingPanel(4.85, 4.93, 2, true, 0.72, 0.99, 10);
  addSymmetric(flapDividerR, 'airframe');
  addSymmetric(ailDividerR, 'airframe');

  // 1f. Internal metallic front & rear spar cove web liners (visible when slats/flaps deploy!)
  const inSparR = loftWingPanel(1.46, WING.dogtoothX - 0.01, 6, false, 0.060, 0.115, 10);
  const outSparR = loftWingPanel(WING.dogtoothX + 0.01, 6.85, 7, true, 0.065, 0.120, 10);
  addSymmetric(inSparR, 'titanium');
  addSymmetric(outSparR, 'titanium');

  // ---------------------------------------------------------------------------
  // 2. AERODYNAMIC DOGTOOTH BOUNDARY-LAYER STRAKE / STEP RIB (x = 3.68 m)
  // ---------------------------------------------------------------------------
  const dtZ = wingLeZ(WING.dogtoothX);
  const dtY = wingY(WING.dogtoothX);
  const dtChord = wingChord(WING.dogtoothX);
  const strakePts = [
    [0.0, -0.025],
    [0.58, -0.012],
    [0.64,  0.055],
    [0.14,  0.078],
    [-0.02, 0.042]
  ];
  const strakeR = makeBeveledExtrude(strakePts, 0.026, 0.006, 2, 8);
  // Extrude is in XY with thickness along Z -> rotate +90 deg Y so X maps to -Z (chordwise) and thickness is along X
  strakeR.rotateY(Math.PI * 0.5);
  strakeR.translate(WING.dogtoothX, dtY + wingThickness(WING.dogtoothX) * 0.42, dtZ - 0.06);
  addSymmetric(strakeR, 'accentPanel');

  // ---------------------------------------------------------------------------
  // 3. LOFTED WING-ROOT FILLETS (Зализы крыла к фюзеляжу и мотогондолам)
  // ---------------------------------------------------------------------------
  // 3a. Upper fuselage-to-wing shoulder fillet (z = +2.24 -> -1.78)
  const fuseFilletKey = [
    { z:  2.24, cx: 0.72, cy: 0.62, rx: 0.04, ryTop: 0.04, ryBot: 0.03, sTop: 2.0, sBot: 2.0 },
    { z:  1.65, cx: 0.79, cy: 0.65, rx: 0.25, ryTop: 0.22, ryBot: 0.16, sTop: 2.1, sBot: 2.4 },
    { z:  0.65, cx: 0.84, cy: 0.67, rx: 0.34, ryTop: 0.25, ryBot: 0.19, sTop: 2.2, sBot: 2.5 },
    { z: -0.55, cx: 0.80, cy: 0.65, rx: 0.30, ryTop: 0.21, ryBot: 0.16, sTop: 2.1, sBot: 2.4 },
    { z: -1.78, cx: 0.70, cy: 0.61, rx: 0.05, ryTop: 0.04, ryBot: 0.03, sTop: 2.0, sBot: 2.0 }
  ];
  const fuseFilletRings = resampleStationsCatmullRom(fuseFilletKey, 18).map((st) => makeSuperellipseRing(st, 22));
  const fuseFilletR = loftRingsArcLengthUV(fuseFilletRings, {
    closeFront: true,
    closeBack: true,
    uvScaleU: 0.35,
    uvScaleV: 0.30
  });
  addSymmetric(fuseFilletR, 'airframe');

  // 3b. Lower wing-to-engine-nacelle saddle fillet (bridges wing underside y~0.44 to nacelle crown y~0.42)
  const nacFilletKey = [
    { z:  1.76, cx: 1.15, cy: 0.43, rx: 0.06, ryTop: 0.04, ryBot: 0.04, sTop: 2.0, sBot: 2.0 },
    { z:  1.05, cx: 1.18, cy: 0.43, rx: 0.34, ryTop: 0.14, ryBot: 0.15, sTop: 2.3, sBot: 2.5 },
    { z: -0.15, cx: 1.18, cy: 0.42, rx: 0.36, ryTop: 0.14, ryBot: 0.15, sTop: 2.3, sBot: 2.5 },
    { z: -1.42, cx: 1.14, cy: 0.41, rx: 0.07, ryTop: 0.04, ryBot: 0.04, sTop: 2.0, sBot: 2.0 }
  ];
  const nacFilletRings = resampleStationsCatmullRom(nacFilletKey, 14).map((st) => makeSuperellipseRing(st, 20));
  const nacFilletR = loftRingsArcLengthUV(nacFilletRings, {
    closeFront: true,
    closeBack: true,
    uvScaleU: 0.35,
    uvScaleV: 0.30
  });
  addSymmetric(nacFilletR, 'airframeBelly');

  // ---------------------------------------------------------------------------
  // 4. WINGTIP AIRBRAKE PODS (Концевые гондолы — 14.36 m exact wingspan!)
  // ---------------------------------------------------------------------------
  const podSocketR = SOCKETS.wingtip_pod_R; // [6.94, 0.3511, -0.710]
  const podX = podSocketR[0];
  const podY = podSocketR[1];
  const podZ = podSocketR[2];
  const abSpec = WING_MECH.airbrake;
  const podRx = 0.240; // 6.94 + 0.24 = 7.18 m => 14.36 m exact total wingspan!
  const podRy = abSpec.podRadiusY; // 0.155 m

  // 4a. Forward streamlined pod shell (nose z = +0.34 -> airbrake hinge bulkhead z = -0.78)
  const podKeyStations = [
    { z: podZ + 1.05, cx: podX, cy: podY, rx: 0.032, ryTop: 0.026, ryBot: 0.024, sTop: 2.0, sBot: 2.0 },
    { z: podZ + 0.90, cx: podX, cy: podY, rx: 0.145, ryTop: 0.105, ryBot: 0.098, sTop: 2.1, sBot: 2.2 },
    { z: podZ + 0.56, cx: podX, cy: podY, rx: 0.226, ryTop: 0.148, ryBot: 0.146, sTop: 2.3, sBot: 2.4 },
    { z: podZ + 0.18, cx: podX, cy: podY, rx: podRx, ryTop: podRy, ryBot: podRy, sTop: 2.4, sBot: 2.5 },
    { z: podZ - 0.07, cx: podX, cy: podY, rx: podRx, ryTop: podRy, ryBot: podRy, sTop: 2.4, sBot: 2.5 }
  ];
  const podRings = resampleStationsCatmullRom(podKeyStations, 18).map((st) => makeSuperellipseRing(st, 24));
  const podBodyR = loftRingsArcLengthUV(podRings, {
    closeFront: true,
    closeBack: true,
    uvScaleU: 0.55,
    uvScaleV: 0.45
  });
  addSymmetric(podBodyR, 'airframe');

  // 4b. Aft internal airbrake structural beam + twin hydraulic actuators (revealed when crocodile jaws open!)
  const hingeZ = podZ - 0.07; // -0.78 m
  const coreBeamR = makeBeveledPanel(0.14, 0.068, 0.82, 0.012, 1);
  coreBeamR.translate(podX, podY, hingeZ - 0.43);
  addSymmetric(coreBeamR, 'titanium');

  const bulkheadRingR = new THREE.CylinderGeometry(0.142, 0.142, 0.045, 22);
  bulkheadRingR.rotateX(Math.PI * 0.5);
  bulkheadRingR.scale(1.48, 0.92, 1.0);
  bulkheadRingR.translate(podX, podY, hingeZ - 0.02);
  addSymmetric(bulkheadRingR, 'darkMetal');

  // Twin vertical/angled hydraulic actuator rams inside airbrake cavity
  for (const dy of [-0.042, 0.042]) {
    const cylR = new THREE.CylinderGeometry(0.022, 0.024, 0.56, 20);
    cylR.rotateX(Math.PI * 0.5);
    cylR.translate(podX, podY + dy, hingeZ - 0.34);
    addSymmetric(cylR, 'darkMetal');

    const rodR = new THREE.CylinderGeometry(0.012, 0.012, 0.28, 20);
    rodR.rotateX(Math.PI * 0.5);
    rodR.translate(podX, podY + dy * 1.15, hingeZ - 0.68);
    addSymmetric(rodR, 'titanium');
  }

  // ---------------------------------------------------------------------------
  // 5. UNDER-POD LANDING/TAXI LIGHTS WITH SOLIDIFIED ANTI-GLARE SHIELDS
  // ---------------------------------------------------------------------------
  const lampX = podX - 0.01;
  const lampY = podY - podRy - 0.032; // +0.164 m beneath pod chin
  const lampZ = podZ + 0.58;          // -0.13 m forward section of pod

  // Streamlined teardrop fairing housing behind the lamp
  const lampFairingKey = [
    { z: lampZ + 0.01, cx: lampX, cy: lampY, rx: 0.068, ryTop: 0.064, ryBot: 0.064, sTop: 2.0, sBot: 2.0 },
    { z: lampZ - 0.12, cx: lampX, cy: lampY + 0.008, rx: 0.070, ryTop: 0.066, ryBot: 0.062, sTop: 2.0, sBot: 2.0 },
    { z: lampZ - 0.34, cx: lampX, cy: lampY + 0.024, rx: 0.046, ryTop: 0.044, ryBot: 0.038, sTop: 2.0, sBot: 2.0 },
    { z: lampZ - 0.52, cx: lampX, cy: lampY + 0.036, rx: 0.014, ryTop: 0.014, ryBot: 0.012, sTop: 2.0, sBot: 2.0 }
  ];
  const lampFairingR = loftRingsArcLengthUV(
    resampleStationsCatmullRom(lampFairingKey, 9).map((st) => makeSuperellipseRing(st, 18)),
    { closeFront: true, closeBack: true, uvScaleU: 0.6, uvScaleV: 0.6 }
  );
  addSymmetric(lampFairingR, 'accentPanel');

  // Parabolic titanium reflector bezel
  const lampBezelR = new THREE.CylinderGeometry(0.066, 0.056, 0.042, 22);
  lampBezelR.rotateX(Math.PI * 0.5 + 0.08);
  lampBezelR.translate(lampX, lampY, lampZ + 0.015);
  addSymmetric(lampBezelR, 'titanium');

  // Convex glowing landing light lens
  const lampLensR = new THREE.SphereGeometry(0.052, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.52);
  lampLensR.rotateX(Math.PI * 0.5 + 0.08);
  lampLensR.translate(lampX, lampY, lampZ + 0.024);
  addSymmetric(lampLensR, 'lampGlow');

  // Solidified anti-glare visor shield (0.009 m real metal wall thickness!)
  const openGlare = buildOpenGlareHood(0.075, 0.145, 12, 6);
  const glareShieldR = solidifyShell(openGlare, 0.009);
  openGlare.dispose();
  glareShieldR.rotateX(0.08);
  glareShieldR.translate(lampX, lampY, lampZ - 0.01);
  addSymmetric(glareShieldR, 'accentPanel');

  // ---------------------------------------------------------------------------
  // 6. WINGTIP NAVIGATION LIGHTS (АНО: Port Red -X, Starboard Green +X)
  // ---------------------------------------------------------------------------
  const anoKey = [
    { z: podZ + 0.60, cx: podX + podRx - 0.01, cy: podY + 0.01, rx: 0.012, ryTop: 0.014, ryBot: 0.014, sTop: 2.0, sBot: 2.0 },
    { z: podZ + 0.48, cx: podX + podRx + 0.005, cy: podY + 0.01, rx: 0.032, ryTop: 0.028, ryBot: 0.028, sTop: 2.0, sBot: 2.0 },
    { z: podZ + 0.24, cx: podX + podRx - 0.008, cy: podY + 0.01, rx: 0.022, ryTop: 0.022, ryBot: 0.022, sTop: 2.0, sBot: 2.0 }
  ];
  const anoHousingR = loftRingsArcLengthUV(
    resampleStationsCatmullRom(anoKey, 7).map((st) => makeSuperellipseRing(st, 14)),
    { closeFront: true, closeBack: true }
  );
  addSymmetric(anoHousingR, 'darkMetal');

  const anoBulbGeo = new THREE.SphereGeometry(0.025, 16, 10);
  anoBulbGeo.scale(0.85, 0.78, 1.45);
  // Starboard = Green (+X), Port = Red (-X)
  place(anoBulbGeo, 'navGreen', [podX + podRx + 0.012, podY + 0.01, podZ + 0.50]);
  place(anoBulbGeo, 'navRed', [-(podX + podRx + 0.012), podY + 0.01, podZ + 0.50]);
  anoBulbGeo.dispose();

  // ---------------------------------------------------------------------------
  // 7. MACHINED PYLON HARDPOINT PADS (10 stations), FUEL CAPS & INSPECTION HATCHES
  // ---------------------------------------------------------------------------
  // 7a. Underwing pylon mounting pads strictly aligned to PYLON_STATIONS datums
  const starboardStations = PYLON_STATIONS.filter((p) => p.side > 0);
  for (const ps of starboardStations) {
    const xAbs = ps.wingMount[0];
    const padLen = Math.min(ps.length * 0.88, wingChord(xAbs) * 0.52);
    const padR = makeBeveledPanel(0.115, 0.028, padLen, 0.008, 1);
    padR.rotateZ(WING.anhedralRad);
    padR.translate(xAbs, wingBottomY(xAbs) - 0.004, ps.wingMount[2]);
    addSymmetric(padR, 'airframeBelly');
  }

  // 7b. Flush-offset (+0.006 m) upper wing fuel filler caps & access panels (zero Z-fighting)
  const capXs = [1.96, 2.94, 4.18, 5.36];
  for (const cx of capXs) {
    const ch = wingChord(cx);
    const th = wingThickness(cx) / ch;
    const { yt, yc } = evalAirfoilPoint(0.36, th, WING.camber, 0.42);
    const topY = wingY(cx) + (yc + yt) * ch + 0.006;
    const zPos = wingLeZ(cx) - ch * 0.36;

    const capR = new THREE.CylinderGeometry(0.056, 0.062, 0.012, 20);
    capR.rotateZ(WING.anhedralRad);
    capR.translate(cx, topY, zPos);
    addSymmetric(capR, 'titanium');
  }

  // 7c. Airfoil-conforming curved inspection access hatches (uniformly +0.005 m proud along wing profile!)
  function buildWingSkinPatch(x0, x1, c0, c1, isUpper, lift = 0.005) {
    const spanSteps = 4;
    const chordSteps = 5;
    const cols = chordSteps + 1;
    const positions = [];
    const uvs = [];
    const indices = [];
    const sign = isUpper ? 1 : -1;

    for (let r = 0; r <= spanSteps; r++) {
      const v = r / spanSteps;
      const x = x0 + (x1 - x0) * v;
      const hasDt = x >= WING.dogtoothX;
      const st = makeWingStation(x, hasDt, 0.0, 1.0);
      const cosTw = Math.cos(st.twistRad);
      const sinTw = Math.sin(st.twistRad);
      for (let c = 0; c <= chordSteps; c++) {
        const u = c / chordSteps;
        const xNorm = c0 + (c1 - c0) * u;
        const { yt, yc } = evalAirfoilPoint(xNorm, st.thickness, st.camber, 0.42);
        const localZ = -xNorm * st.chord;
        const localY = (yc + sign * yt) * st.chord + sign * lift;
        const dz = localZ + st.chord * 0.25;
        const rz = dz * cosTw - localY * sinTw - st.chord * 0.25;
        const ry = dz * sinTw + localY * cosTw;
        positions.push(x, st.y + ry, st.leadZ + rz);
        uvs.push(u, v);
      }
    }

    for (let r = 0; r < spanSteps; r++) {
      for (let c = 0; c < chordSteps; c++) {
        const a = r * cols + c;
        const b = r * cols + c + 1;
        const d = (r + 1) * cols + c;
        const e = (r + 1) * cols + c + 1;
        // Starboard (+X span r, -Z chord c): upper (+Y outward) -> (a, d, b); lower (-Y outward) -> (a, b, d)
        if (isUpper) {
          indices.push(a, d, b);
          indices.push(b, d, e);
        } else {
          indices.push(a, b, d);
          indices.push(b, e, d);
        }
      }
    }

    const open = new THREE.BufferGeometry();
    open.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    open.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    open.setIndex(indices);
    open.computeVertexNormals();
    const solid = solidifyShell(open, 0.006);
    open.dispose();
    return solid;
  }

  const wingHatches = [
    { x0: 2.15, x1: 2.62, c0: 0.42, c1: 0.60, upper: true },
    { x0: 4.18, x1: 4.58, c0: 0.38, c1: 0.56, upper: true },
    { x0: 2.42, x1: 2.86, c0: 0.36, c1: 0.54, upper: false }
  ];
  for (const h of wingHatches) {
    const patchR = buildWingSkinPatch(h.x0, h.x1, h.c0, h.c1, h.upper, 0.005);
    addSymmetric(patchR, h.upper ? 'accentPanel' : 'airframeBelly');
  }

  // ---------------------------------------------------------------------------
  // 8. MERGE BY MATERIAL (8 draw calls total <= 14 max)
  // ---------------------------------------------------------------------------
  const edgeLines = [];
  const bucketSpecs = [
    ['airframe', mats.airframe, 28, 36],
    ['airframeBelly', mats.airframeBelly, 28, 34],
    ['accentPanel', mats.accentPanel, 28, 32],
    ['titanium', mats.titanium, false, 30],
    ['darkMetal', mats.darkMetal, false, 30],
    ['lampGlow', mats.lampGlow, false, null],
    ['navRed', mats.navRed, false, null],
    ['navGreen', mats.navGreen, false, null]
  ];

  for (const [key, material, edgeAngle, creaseDeg] of bucketSpecs) {
    if (buckets[key].length === 0) continue;
    let merged = safeMergeGeometries(buckets[key]);
    buckets[key].forEach((g) => g.dispose());
    if (creaseDeg) merged = applyCreasedNormals(merged, creaseDeg);
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `wings_${key}`;
    mesh.castShadow = key !== 'lampGlow' && key !== 'navRed' && key !== 'navGreen';
    mesh.receiveShadow = true;
    group.add(mesh);

    if (edgeAngle !== false) {
      const line = new THREE.LineSegments(new THREE.EdgesGeometry(merged, edgeAngle), mats.edgeLine);
      line.name = `wings_${key}_edges`;
      mesh.add(line);
      edgeLines.push(line);
    }
  }

  group.userData.edgeLines = edgeLines;
  const stats = countStats(group);

  return {
    group,
    sockets: {
      wing_root_L: SOCKETS.wing_root_L,
      wing_root_R: SOCKETS.wing_root_R,
      wingtip_pod_L: SOCKETS.wingtip_pod_L,
      wingtip_pod_R: SOCKETS.wingtip_pod_R,
      dogtooth_L: [-WING.dogtoothX, dtY, dtZ],
      dogtooth_R: [WING.dogtoothX, dtY, dtZ],
      pylons: SOCKETS.pylons
    },
    stats,
    animate(_t, _state) {
      // Static primary wing structure; movable control surfaces live in src/parts/wing_mech.js
    }
  };
}
