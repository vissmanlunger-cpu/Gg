// =============================================================================
// src/parts/tail.js — Sukhoi Su-25 / Su-25SM Empennage & PTU Parabrake Assembly
// Features:
//   - Tall swept vertical fin reaching exact 4.80 m height (y = +3.88 m) with bright
//     dielectric green radio-transparent tip cap (y = 3.34..3.88 m) & dorsal root fillet
//   - Articulated lower main rudder + SEPARATE upper yaw-damper rudder section on 2 hinges
//   - Horizontal stabilizers with exact +5.0 deg positive dihedral (clears R-95Sh jet blast!),
//     9.0% cosine-clustered symmetrical airfoil (-0.1036 closed TE) & tailboom root fillets
//   - Articulated elevators (+/-18 deg) on 3 physical beveled hinges per side + trim tabs
//   - Conical PTU parabrake container at tailboom tip (z = -7.43 m exact => 15.53 m LOA)
//     with dark internal chute bay & solidified hinged aft clamshell door
// QA_BUDGET: tris=10688 meshes=11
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

const TAIL_DEG = Math.PI / 180;

// Orthonormal hinge frame for swept horizontal stabilizers (+5 deg dihedral, +X points port->starboard)
function createHorizontalHingeFrame(pA, pB) {
  const vA = new THREE.Vector3(...pA);
  const vB = new THREE.Vector3(...pB);
  const pLeft = vA.x <= vB.x ? vA : vB;
  const pRight = vA.x <= vB.x ? vB : vA;

  const origin = pLeft.clone().add(pRight).multiplyScalar(0.5);
  const eX = pRight.clone().sub(pLeft).normalize();
  const upRef = new THREE.Vector3(0, 1, 0);
  const eZ = new THREE.Vector3().crossVectors(eX, upRef).normalize();
  const eY = new THREE.Vector3().crossVectors(eZ, eX).normalize();

  const basisMatrix = new THREE.Matrix4().makeBasis(eX, eY, eZ);
  basisMatrix.setPosition(origin);
  const invBasisMatrix = basisMatrix.clone().invert();
  const baseQuat = new THREE.Quaternion().setFromRotationMatrix(basisMatrix);
  return { origin, eX, eY, eZ, basisMatrix, invBasisMatrix, baseQuat };
}

// Orthonormal hinge frame for swept vertical rudder / yaw-damper (eY points up+aft along hinge!)
function createVerticalHingeFrame(pBot, pTop) {
  const vBot = new THREE.Vector3(...pBot);
  const vTop = new THREE.Vector3(...pTop);
  const origin = vBot.clone().add(vTop).multiplyScalar(0.5);
  const eY = vTop.clone().sub(vBot).normalize();
  const eX = new THREE.Vector3(1, 0, 0);
  const eZ = new THREE.Vector3().crossVectors(eX, eY).normalize(); // Forward-up perpendicular to hinge (det = +1)

  const basisMatrix = new THREE.Matrix4().makeBasis(eX, eY, eZ);
  basisMatrix.setPosition(origin);
  const invBasisMatrix = basisMatrix.clone().invert();
  const baseQuat = new THREE.Quaternion().setFromRotationMatrix(basisMatrix);
  return { origin, eX, eY, eZ, basisMatrix, invBasisMatrix, baseQuat };
}

// Cosine-clustered symmetrical tail airfoil ring (supports full chord or front/aft trimmed coves)
function makeTailAirfoilRing(st, halfSegs = 16, verticalFin = false) {
  const {
    x = 0, y = 0, leadZ = 0, chord = 1.0, thickness = 0.09,
    xStart = 0.0, xEnd = 1.0, noseScale = 1.0
  } = st;
  const ring = [];

  const pushPt = (u, sign) => {
    const xNorm = xStart + (xEnd - xStart) * u;
    const { yt } = evalAirfoilPoint(xNorm, thickness, 0.0, 0.40);
    let yThick = yt * noseScale;
    if (xStart > 0.001 && u < 0.14) {
      yThick *= Math.sin((u / 0.14) * Math.PI * 0.5);
    }
    if (xEnd < 0.999 && u > 0.90) {
      yThick *= Math.sin(((1.0 - u) / 0.10) * Math.PI * 0.5);
    }
    const localZ = -xNorm * chord;
    const localN = sign * yThick * chord;
    if (!verticalFin) {
      ring.push([x, y + localN, leadZ + localZ]);
    } else {
      ring.push([x + localN, y, leadZ + localZ]);
    }
  };

  for (let i = 0; i <= halfSegs; i++) {
    const beta = (i / halfSegs) * Math.PI;
    const u = 0.5 * (1 - Math.cos(beta));
    pushPt(u, +1);
  }
  for (let i = halfSegs - 1; i >= 1; i--) {
    const beta = (i / halfSegs) * Math.PI;
    const u = 0.5 * (1 - Math.cos(beta));
    pushPt(u, -1);
  }
  return ring;
}

// Open tapered rear dome cap for PTU parabrake door (solidified via solidifyShell for real wall thickness!)
function buildOpenParabrakeDoor(stations, radialSegs = 22) {
  const numSt = stations.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let r = 0; r < numSt; r++) {
    const st = stations[r];
    const v = r / (numSt - 1);
    for (let c = 0; c < radialSegs; c++) {
      const u = c / radialSegs;
      const theta = u * Math.PI * 2;
      const lx = Math.sin(theta) * st.r;
      const ly = Math.cos(theta) * st.r;
      positions.push(lx, st.cy + ly, st.z);
      uvs.push(u, v);
    }
  }

  for (let r = 0; r < numSt - 1; r++) {
    for (let c = 0; c < radialSegs; c++) {
      const cNext = (c + 1) % radialSegs;
      const a = r * radialSegs + c;
      const b = r * radialSegs + cNext;
      const d = (r + 1) * radialSegs + c;
      const e = (r + 1) * radialSegs + cNext;
      // r marches aft (-Z), theta increases clockwise (+X at top) => (a, b, d) gives outward normal!
      indices.push(a, b, d);
      indices.push(b, e, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildTail(ctx) {
  const { datums, mats } = ctx;
  const { TAIL, SOCKETS } = datums;
  const fin = TAIL.fin;
  const stab = TAIL.stabilizer;
  const ptu = TAIL.parabrake;

  const group = new THREE.Group();
  group.name = 'part_tail';

  const buckets = {
    airframe: [],
    dielectricGreen: [],
    accentPanel: [],
    titanium: [],
    darkMetal: [],
    lampGlow: []
  };

  function addSymmetric(starboardGeo, bucket) {
    buckets[bucket].push(starboardGeo);
    buckets[bucket].push(mirrorGeometryX(starboardGeo));
  }

  // ---------------------------------------------------------------------------
  // 1. VERTICAL STABILIZER (КИЛЬ: y = 0.36..3.88 m, dielectric green cap 3.34..3.88 m)
  // ---------------------------------------------------------------------------
  function evalFinAt(y) {
    const f = (y - fin.rootY) / (fin.tipY - fin.rootY);
    const leadZ = fin.rootLeZ + (fin.tipLeZ - fin.rootLeZ) * f;
    const chord = fin.rootChord + (fin.tipChord - fin.rootChord) * f;
    return { x: 0, y, leadZ, chord, thickness: fin.thicknessRatio };
  }

  function loftFinSegment(y0, y1, steps, xStart, xEnd, halfSegs, noseScale = 1.0) {
    const rings = [];
    for (let i = 0; i <= steps; i++) {
      const y = y0 + (y1 - y0) * (i / steps);
      const st = evalFinAt(y);
      // Gently round very top dielectric tip cap
      const tipPinch = y > fin.tipY - 0.06 ? (1.0 - 0.65 * Math.pow((y - (fin.tipY - 0.06)) / 0.06, 2)) : 1.0;
      rings.push(makeTailAirfoilRing({
        ...st,
        thickness: st.thickness * tipPinch,
        xStart,
        xEnd,
        noseScale
      }, halfSegs, true));
    }
    // Vertical fin (+Y span): flipWinding: false gives outward +X/-X normals!
    return loftRingsArcLengthUV(rings, {
      closeFront: true,
      closeBack: true,
      uvScaleU: 0.36,
      uvScaleV: 0.36,
      flipWinding: false
    });
  }

  // 1a. Fin root base embedded into tailboom & PTU fairing (full chord 0..1.0)
  buckets.airframe.push(loftFinSegment(0.36, 0.88, 4, 0.0, 1.0, 14));

  // 1b. Main fixed fin torsion box (y = 0.86 -> 3.34, trimmed at rudder cove xEnd = 0.728)
  buckets.airframe.push(loftFinSegment(0.86, fin.dielectricCapY, 12, 0.0, 0.728, 16));

  // 1c. Internal titanium rudder cove spar web (visible in rudder gap!)
  buckets.titanium.push(loftFinSegment(0.88, fin.dielectricCapY - 0.02, 6, 0.70, 0.728, 8));

  // 1d. Iconic bright dielectric green radio-transparent tip cap (y = 3.34 -> 3.88 m exact!)
  buckets.dielectricGreen.push(loftFinSegment(fin.dielectricCapY, fin.tipY, 6, 0.0, 1.0, 14));

  // 1e. Lofted dorsal fin-to-tailboom root fillet (z = -2.86 -> -6.12)
  const dorsalFilletKey = [
    { z: -2.86, cx: 0, cy: 0.56, rx: 0.035, ryTop: 0.055, ryBot: 0.03, sTop: 2.0, sBot: 2.2 },
    { z: -3.70, cx: 0, cy: 0.56, rx: 0.215, ryTop: 0.240, ryBot: 0.08, sTop: 2.1, sBot: 2.4 },
    { z: -4.95, cx: 0, cy: 0.54, rx: 0.245, ryTop: 0.260, ryBot: 0.09, sTop: 2.1, sBot: 2.4 },
    { z: -6.12, cx: 0, cy: 0.52, rx: 0.175, ryTop: 0.180, ryBot: 0.08, sTop: 2.0, sBot: 2.2 }
  ];
  const dorsalFillet = loftRingsArcLengthUV(
    resampleStationsCatmullRom(dorsalFilletKey, 12).map((st) => makeSuperellipseRing(st, 18)),
    { closeFront: true, closeBack: true, uvScaleU: 0.40, uvScaleV: 0.35 }
  );
  buckets.airframe.push(dorsalFillet);

  // 1f. Reinforced collar strip along dielectric cap seam (y = 3.34, normal-offset proud +0.005 m)
  const capSt = evalFinAt(fin.dielectricCapY);
  const seamStrip = makeBeveledPanel(capSt.chord * fin.thicknessRatio + 0.014, 0.036, capSt.chord * 0.96, 0.005, 1);
  seamStrip.translate(0, fin.dielectricCapY, capSt.leadZ - capSt.chord * 0.49);
  buckets.accentPanel.push(seamStrip);

  // 1g. Aft white tail navigation lamp at trailing root of dielectric fin cap
  const lampSt = evalFinAt(fin.dielectricCapY + 0.05);
  const lampZ = lampSt.leadZ - lampSt.chord;
  const tailLampHousing = new THREE.CylinderGeometry(0.022, 0.032, 0.095, 20);
  tailLampHousing.rotateX(Math.PI * 0.5);
  tailLampHousing.translate(0, fin.dielectricCapY + 0.05, lampZ + 0.02);
  buckets.accentPanel.push(tailLampHousing);

  const tailLampBulb = new THREE.SphereGeometry(0.021, 14, 10);
  tailLampBulb.translate(0, fin.dielectricCapY + 0.05, lampZ - 0.032);
  buckets.lampGlow.push(tailLampBulb);

  // ---------------------------------------------------------------------------
  // 2. LOWER MAIN RUDDER + SEPARATE UPPER YAW-DAMPER SECTION (2 HINGES!)
  // ---------------------------------------------------------------------------
  const finHingeAt = (y) => {
    const st = evalFinAt(y);
    return [0, y, st.leadZ - st.chord * (fin.rudderHingeZFrac + 0.02)];
  };

  // 2a. Main lower rudder (y = 0.89 -> 2.45)
  const rudderFrame = createVerticalHingeFrame(finHingeAt(0.89), finHingeAt(2.45));
  const rudderPivot = new THREE.Group();
  rudderPivot.name = 'tail_rudder_pivot';
  rudderPivot.position.copy(rudderFrame.origin);
  rudderPivot.quaternion.copy(rudderFrame.baseQuat);
  group.add(rudderPivot);

  const rudderWorld = loftFinSegment(0.89, 2.45, 7, fin.rudderHingeZFrac, 1.0, 12, 0.96);
  rudderWorld.applyMatrix4(rudderFrame.invBasisMatrix);

  // 2b. SEPARATE upper yaw-damper rudder section (y = 2.49 -> 3.31, crisp 4 cm separation!)
  const yawFrame = createVerticalHingeFrame(finHingeAt(2.49), finHingeAt(3.31));
  const yawDamperPivot = new THREE.Group();
  yawDamperPivot.name = 'tail_yaw_damper_pivot';
  yawDamperPivot.position.copy(yawFrame.origin);
  yawDamperPivot.quaternion.copy(yawFrame.baseQuat);
  group.add(yawDamperPivot);

  const yawDamperWorld = loftFinSegment(2.49, 3.31, 5, fin.rudderHingeZFrac, 1.0, 12, 0.96);
  yawDamperWorld.applyMatrix4(yawFrame.invBasisMatrix);

  // 2c. Physical beveled hinge fairings: 3 on main rudder + 2 on upper yaw-damper section!
  const finHingeYs = [1.08, 1.66, 2.26, 2.68, 3.12];
  for (const hy of finHingeYs) {
    const st = evalFinAt(hy);
    const hz = st.leadZ - st.chord * fin.rudderHingeZFrac;
    const halfW = st.chord * fin.thicknessRatio * 0.42;
    const fairingR = makeBeveledPanel(0.026, 0.032, 0.14, 0.005, 1);
    fairingR.translate(halfW, hy, hz);
    addSymmetric(fairingR, 'titanium');
  }

  // ---------------------------------------------------------------------------
  // 3. HORIZONTAL STABILIZERS (+5.0 deg POSITIVE DIHEDRAL, 9% AIRFOIL)
  //    + ARTICULATED ELEVATORS (+/-18 deg) ON 3 HINGES PER SIDE
  // ---------------------------------------------------------------------------
  const tanStabSweep = Math.tan(stab.leSweepDeg * TAIL_DEG);
  const tanDihedral = Math.tan(stab.dihedralRad); // +5.0 deg upward!

  function evalStabAt(xAbs) {
    const dx = Math.max(0, xAbs - stab.rootX);
    const f = Math.max(0, Math.min(1, dx / (stab.tipX - stab.rootX)));
    const leadZ = stab.rootLeZ - dx * tanStabSweep;
    const chord = stab.rootChord + (stab.tipChord - stab.rootChord) * f;
    const y = stab.rootY + dx * tanDihedral;
    return { x: xAbs, y, leadZ, chord, thickness: stab.thicknessRatio };
  }

  function loftStabSegmentR(x0, x1, steps, xStart, xEnd, halfSegs, noseScale = 1.0) {
    const rings = [];
    for (let i = 0; i <= steps; i++) {
      const x = x0 + (x1 - x0) * (i / steps);
      const st = evalStabAt(x);
      const tipPinch = x > stab.tipX - 0.06 ? (1.0 - 0.55 * Math.pow((x - (stab.tipX - 0.06)) / 0.06, 2)) : 1.0;
      rings.push(makeTailAirfoilRing({
        ...st,
        thickness: st.thickness * tipPinch,
        xStart,
        xEnd,
        noseScale
      }, halfSegs, false));
    }
    // Starboard (+X) horizontal airfoil requires flipWinding: true for outward normals!
    return loftRingsArcLengthUV(rings, {
      closeFront: true,
      closeBack: true,
      uvScaleU: 0.42,
      uvScaleV: 0.42,
      flipWinding: true
    });
  }

  // 3a. Embedded stabilizer root (x = 0.16 -> 0.48, full chord 0..1.0 entering tailboom!)
  addSymmetric(loftStabSegmentR(0.16, 0.48, 4, 0.0, 1.0, 14), 'airframe');

  // 3b. Main fixed horizontal stabilizer box (x = 0.46 -> 2.38, trimmed at elevator cove 0.708)
  addSymmetric(loftStabSegmentR(0.46, 2.38, 10, 0.0, 0.708, 16), 'airframe');

  // 3c. Stabilizer tip closure (x = 2.36 -> 2.46, full chord 0..1.0)
  addSymmetric(loftStabSegmentR(2.36, stab.tipX, 3, 0.0, 1.0, 12), 'airframe');

  // 3d. Lofted tailboom-to-stabilizer root fillets (z = -4.84 -> -6.66)
  const stabFilletKey = [
    { z: -4.84, cx: 0.36, cy: stab.rootY,        rx: 0.03, ryTop: 0.03, ryBot: 0.03, sTop: 2.0, sBot: 2.0 },
    { z: -5.45, cx: 0.39, cy: stab.rootY + 0.01, rx: 0.14, ryTop: 0.10, ryBot: 0.09, sTop: 2.1, sBot: 2.2 },
    { z: -6.15, cx: 0.37, cy: stab.rootY + 0.01, rx: 0.13, ryTop: 0.09, ryBot: 0.08, sTop: 2.1, sBot: 2.2 },
    { z: -6.66, cx: 0.32, cy: stab.rootY,        rx: 0.03, ryTop: 0.03, ryBot: 0.03, sTop: 2.0, sBot: 2.0 }
  ];
  const stabFilletR = loftRingsArcLengthUV(
    resampleStationsCatmullRom(stabFilletKey, 9).map((st) => makeSuperellipseRing(st, 16)),
    { closeFront: true, closeBack: true, uvScaleU: 0.5, uvScaleV: 0.5 }
  );
  addSymmetric(stabFilletR, 'airframe');

  // 3e. Articulated Elevators (x = 0.49 -> 2.35, 30% chord, +/-18 deg) + Trim Tabs + 3 Hinges/side!
  const elevX0 = 0.49;
  const elevX1 = 2.35;
  const elevStart = 1.0 - stab.elevatorChordFrac; // 0.70

  const elevBodyR = loftStabSegmentR(elevX0, elevX1, 8, elevStart, 1.0, 12, 0.96);
  const elevTrimX = elevX0 + (elevX1 - elevX0) * 0.28;
  const elevTrimSt = evalStabAt(elevTrimX);
  const elevTrimR = makeBeveledPanel(0.36, 0.012, 0.085, 0.003, 1);
  elevTrimR.rotateZ(stab.dihedralRad);
  elevTrimR.translate(elevTrimX, elevTrimSt.y + 0.005, elevTrimSt.leadZ - elevTrimSt.chord * 0.92);

  const elevWorldR = safeMergeGeometries([elevBodyR, elevTrimR]);
  elevBodyR.dispose();
  elevTrimR.dispose();
  const elevWorldL = mirrorGeometryX(elevWorldR);

  const elevP0 = [elevX0, evalStabAt(elevX0).y, evalStabAt(elevX0).leadZ - evalStabAt(elevX0).chord * (elevStart + 0.02)];
  const elevP1 = [elevX1, evalStabAt(elevX1).y, evalStabAt(elevX1).leadZ - evalStabAt(elevX1).chord * (elevStart + 0.02)];
  const elevFrameR = createHorizontalHingeFrame(elevP0, elevP1);
  const elevFrameL = createHorizontalHingeFrame([-elevP0[0], elevP0[1], elevP0[2]], [-elevP1[0], elevP1[1], elevP1[2]]);

  const elevatorPivotR = new THREE.Group();
  elevatorPivotR.name = 'tail_elevator_pivot_R';
  elevatorPivotR.position.copy(elevFrameR.origin);
  elevatorPivotR.quaternion.copy(elevFrameR.baseQuat);
  group.add(elevatorPivotR);

  const elevatorPivotL = new THREE.Group();
  elevatorPivotL.name = 'tail_elevator_pivot_L';
  elevatorPivotL.position.copy(elevFrameL.origin);
  elevatorPivotL.quaternion.copy(elevFrameL.baseQuat);
  group.add(elevatorPivotL);

  elevWorldR.applyMatrix4(elevFrameR.invBasisMatrix);
  elevWorldL.applyMatrix4(elevFrameL.invBasisMatrix);

  // 3 physical elevator hinge brackets + pins per side (exact stab.elevatorHinges = 3!)
  const elevBracketPts = [
    [-0.06,  0.015],
    [ 0.10,  0.015],
    [ 0.09, -0.042],
    [-0.02, -0.036]
  ];
  for (let i = 0; i < stab.elevatorHinges; i++) {
    const frac = 0.16 + (i / (stab.elevatorHinges - 1)) * 0.68;
    const bx = elevX0 + (elevX1 - elevX0) * frac;
    const bst = evalStabAt(bx);
    const bz = bst.leadZ - bst.chord * elevStart;
    const by = bst.y - bst.chord * bst.thickness * 0.42;

    const brkR = makeBeveledExtrude(elevBracketPts, 0.026, 0.005, 1, 6);
    brkR.rotateY(Math.PI * 0.5);
    brkR.translate(bx, by, bz);
    addSymmetric(brkR, 'titanium');
  }

  // ---------------------------------------------------------------------------
  // 4. CONICAL PTU PARABRAKE CONTAINER (z = -5.85 -> -7.43 m) + HINGED DOOR
  // ---------------------------------------------------------------------------
  const ptuDoorZ = -7.12;
  const ptuKey = [
    { z: ptu.zStart + 0.18, cx: 0, cy: ptu.yCenter + 0.03, rx: 0.145, ryTop: 0.140, ryBot: 0.120, sTop: 2.1, sBot: 2.1 },
    { z: ptu.zStart - 0.15, cx: 0, cy: ptu.yCenter + 0.01, rx: ptu.radiusFront, ryTop: ptu.radiusFront, ryBot: ptu.radiusFront * 0.92, sTop: 2.15, sBot: 2.15 },
    { z: -6.58,             cx: 0, cy: ptu.yCenter,        rx: 0.184, ryTop: 0.182, ryBot: 0.175, sTop: 2.10, sBot: 2.10 },
    { z: ptuDoorZ,          cx: 0, cy: ptu.yCenter - 0.01, rx: 0.154, ryTop: 0.154, ryBot: 0.150, sTop: 2.02, sBot: 2.02 },
    // Step inward 15 mm to form hollow parabrake bay lip!
    { z: ptuDoorZ - 0.008,  cx: 0, cy: ptu.yCenter - 0.01, rx: 0.146, ryTop: 0.146, ryBot: 0.142, sTop: 2.0, sBot: 2.0 },
    { z: ptuDoorZ + 0.010,  cx: 0, cy: ptu.yCenter - 0.01, rx: 0.138, ryTop: 0.138, ryBot: 0.134, sTop: 2.0, sBot: 2.0 },
    { z: -6.68,             cx: 0, cy: ptu.yCenter,        rx: 0.140, ryTop: 0.140, ryBot: 0.136, sTop: 2.0, sBot: 2.0 }
  ];
  const ptuOuterBody = loftRingsArcLengthUV(
    [
      ...resampleStationsCatmullRom(ptuKey.slice(0, 4), 14),
      ...ptuKey.slice(4)
    ].map((st) => makeSuperellipseRing(st, 24)),
    { closeFront: true, closeBack: false, uvScaleU: 0.55, uvScaleV: 0.55 }
  );
  buckets.airframe.push(ptuOuterBody);

  // Recessed dark interior chute bay bulkhead + titanium chute release ring
  const chuteBayBack = new THREE.CylinderGeometry(0.136, 0.136, 0.06, 22);
  chuteBayBack.rotateX(Math.PI * 0.5);
  chuteBayBack.translate(0, ptu.yCenter, -6.72);
  buckets.darkMetal.push(chuteBayBack);

  const chuteRing = new THREE.TorusGeometry(0.105, 0.016, 10, 22);
  chuteRing.translate(0, ptu.yCenter - 0.01, -6.92);
  buckets.titanium.push(chuteRing);

  // Reinforced metallic collar band at parabrake door seam + top hinge knuckle
  const ptuCollar = new THREE.CylinderGeometry(0.158, 0.162, 0.055, 24);
  ptuCollar.rotateX(Math.PI * 0.5);
  ptuCollar.translate(0, ptu.yCenter - 0.01, ptuDoorZ + 0.032);
  buckets.accentPanel.push(ptuCollar);

  const ptuHingeKnuckle = makeBeveledPanel(0.068, 0.032, 0.064, 0.006, 1);
  ptuHingeKnuckle.translate(0, ptu.yCenter + 0.146, ptuDoorZ + 0.01);
  buckets.titanium.push(ptuHingeKnuckle);

  // Solidified hinged aft conical PTU parabrake door (reaches exact z = -7.43 m => 15.53 m total LOA!)
  const ptuPivotY = ptu.yCenter + 0.142; // Top hinge axis
  const doorStations = [
    { z:  0.00, cy: -0.152, r: 0.152 },
    { z: -0.11, cy: -0.152, r: 0.142 },
    { z: -0.22, cy: -0.152, r: 0.108 },
    { z: -0.28, cy: -0.152, r: 0.062 },
    { z: ptu.zEnd - ptuDoorZ, cy: -0.152, r: 0.018 } // -0.31 m => z = -7.43 m exact!
  ];
  const openDoor = buildOpenParabrakeDoor(doorStations, 22);
  const solidDoor = solidifyShell(openDoor, 0.014);
  openDoor.dispose();
  // Aft spherical nose plug closing the 18 mm apex of the parabrake door cleanly
  const doorCapPlug = new THREE.SphereGeometry(0.022, 14, 8);
  doorCapPlug.translate(0, -0.152, ptu.zEnd - ptuDoorZ + 0.006);
  const parabrakeDoorGeo = safeMergeGeometries([solidDoor, doorCapPlug]);
  solidDoor.dispose();
  doorCapPlug.dispose();

  const parabrakeDoorPivot = new THREE.Group();
  parabrakeDoorPivot.name = 'tail_parabrake_door_pivot';
  parabrakeDoorPivot.position.set(0, ptuPivotY, ptuDoorZ);
  group.add(parabrakeDoorPivot);

  // ---------------------------------------------------------------------------
  // 5. FINALIZE ALL 11 MESHES (<= 12 draw calls!) WITH CREASED NORMALS & EDGES
  // ---------------------------------------------------------------------------
  const edgeLines = [];
  function attachMesh(geo, material, parent, name, creaseDeg, edgeAngle, castShadow = true) {
    const finalGeo = creaseDeg ? applyCreasedNormals(geo, creaseDeg) : geo;
    const mesh = new THREE.Mesh(finalGeo, material);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    parent.add(mesh);

    if (edgeAngle !== false) {
      const line = new THREE.LineSegments(new THREE.EdgesGeometry(finalGeo, edgeAngle), mats.edgeLine);
      line.name = `${name}_edges`;
      mesh.add(line);
      edgeLines.push(line);
    }
    return mesh;
  }

  // 6 static merged material buckets
  const staticSpecs = [
    ['airframe', mats.airframe, 36, 28, true],
    ['dielectricGreen', mats.dielectricGreen, 34, 28, true],
    ['accentPanel', mats.accentPanel, 32, 28, true],
    ['titanium', mats.titanium, 30, false, true],
    ['darkMetal', mats.darkMetal, 30, false, true],
    ['lampGlow', mats.lampGlow, null, false, false]
  ];
  for (const [key, material, creaseDeg, edgeAngle, castShadow] of staticSpecs) {
    if (buckets[key].length === 0) continue;
    const merged = safeMergeGeometries(buckets[key]);
    buckets[key].forEach((g) => g.dispose());
    attachMesh(merged, material, group, `tail_${key}`, creaseDeg, edgeAngle, castShadow);
  }

  // 5 animated articulated tail surfaces (11 draw calls total <= 12 max!)
  attachMesh(rudderWorld, mats.airframe, rudderPivot, 'tail_rudder_main', 32, 28);
  attachMesh(yawDamperWorld, mats.accentPanel, yawDamperPivot, 'tail_yaw_damper', 32, 28);
  attachMesh(elevWorldR, mats.airframe, elevatorPivotR, 'tail_elevator_R', 32, 28);
  attachMesh(elevWorldL, mats.airframe, elevatorPivotL, 'tail_elevator_L', 32, 28);
  attachMesh(parabrakeDoorGeo, mats.accentPanel, parabrakeDoorPivot, 'tail_parabrake_door', 32, 28);

  group.userData.edgeLines = edgeLines;
  const stats = countStats(group);

  // Pre-allocated animation temporaries (zero GC churn!)
  const _axisX = new THREE.Vector3(1, 0, 0);
  const _axisY = new THREE.Vector3(0, 1, 0);
  const _qDelta = new THREE.Quaternion();

  return {
    group,
    sockets: {
      tail_fin_root: SOCKETS.tail_fin_root,
      htail_root_L: SOCKETS.htail_root_L,
      htail_root_R: SOCKETS.htail_root_R,
      parabrake_cone: SOCKETS.parabrake_cone,
      rudder_hinge: rudderFrame.origin.toArray(),
      yaw_damper_hinge: yawFrame.origin.toArray(),
      elevator_hinge_R: elevFrameR.origin.toArray(),
      elevator_hinge_L: elevFrameL.origin.toArray()
    },
    stats,
    animate(t, state) {
      const mech = state && typeof state.mech === 'number' ? Math.max(0, Math.min(1, state.mech)) : 0;

      // Elevators: +/-18 deg pitch control (positive state.elevator -> TE up, negative -> TE down)
      const elevNorm = state && typeof state.elevator === 'number'
        ? Math.max(-1, Math.min(1, state.elevator))
        : (-0.55 * mech); // slight nose-up trim when landing flaps/mech deploy
      const elevRad = elevNorm * stab.elevatorMaxDeg * TAIL_DEG;
      _qDelta.setFromAxisAngle(_axisX, elevRad);
      elevatorPivotR.quaternion.copy(elevFrameR.baseQuat).multiply(_qDelta);
      elevatorPivotL.quaternion.copy(elevFrameL.baseQuat).multiply(_qDelta);

      // Main lower rudder (+/-22 deg) + independent upper yaw-damper section (+/-8 deg stability damping)
      const rudderNorm = state && typeof state.rudder === 'number'
        ? Math.max(-1, Math.min(1, state.rudder))
        : 0;
      _qDelta.setFromAxisAngle(_axisY, rudderNorm * 22 * TAIL_DEG);
      rudderPivot.quaternion.copy(rudderFrame.baseQuat).multiply(_qDelta);

      const ydRad = state && typeof state.yawDamper === 'number'
        ? state.yawDamper * 12 * TAIL_DEG
        : (rudderNorm * 10 + Math.sin(t * 2.2) * 3.5 * mech) * TAIL_DEG;
      _qDelta.setFromAxisAngle(_axisY, ydRad);
      yawDamperPivot.quaternion.copy(yawFrame.baseQuat).multiply(_qDelta);

      // Hinged PTU parabrake door opens upward (+68 deg) when parabrakeOpen or full mech > 0.75
      const pbOpen = state && typeof state.parabrakeOpen === 'number'
        ? Math.max(0, Math.min(1, state.parabrakeOpen))
        : (mech > 0.75 ? (mech - 0.75) / 0.25 : 0);
      parabrakeDoorPivot.rotation.x = pbOpen * (68 * TAIL_DEG);
    }
  };
}
