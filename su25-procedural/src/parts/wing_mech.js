// =============================================================================
// src/parts/wing_mech.js — Sukhoi Su-25 / Su-25SM Wing Mechanization & Airbrakes
// Features:
//   - 5-section leading-edge slats (0 / 6 / 12 deg) with iconic section-3 dogtooth ("зуб")
//     plus 20 curved telescopic titanium slat extension tracks
//   - 2-section double-slotted flaps (0 / 10 / 40 deg) with secondary slotted vanes
//     plus 8 streamlined underwing flap track canoe fairings
//   - Differential ailerons (+/-23 deg) on 3 underwing hinge brackets per side + trim tabs
//   - Signature wingtip "crocodile" split airbrakes: solidified outer jaws (+/-55 deg)
//     plus inner auxiliary drag petals deploying to +/-90 deg
//   - Exact swept + anhedral orthonormal hinge frames (zero skewing, zero scale(-1) hacks)
// QA_BUDGET: tris=13680 meshes=16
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

const WM_DEG = Math.PI / 180;

// Build an orthonormal right-handed hinge frame (det = +1) whose +X axis points along the
// swept/anhedral hinge line from port -> starboard, so +theta around local X pitches LE down / TE up on BOTH wings!
function createHingeFrame(pA, pB) {
  const vA = new THREE.Vector3(...pA);
  const vB = new THREE.Vector3(...pB);
  const pLeft = vA.x <= vB.x ? vA : vB;
  const pRight = vA.x <= vB.x ? vB : vA;

  const origin = pLeft.clone().add(pRight).multiplyScalar(0.5);
  const eX = pRight.clone().sub(pLeft).normalize();
  const upRef = new THREE.Vector3(0, 1, 0);
  const eZ = new THREE.Vector3().crossVectors(eX, upRef).normalize(); // Forward (+Z) perpendicular to hinge
  const eY = new THREE.Vector3().crossVectors(eZ, eX).normalize();    // Up (+Y) orthogonal to hinge & chord

  const basisMatrix = new THREE.Matrix4().makeBasis(eX, eY, eZ);
  basisMatrix.setPosition(origin);
  const invBasisMatrix = basisMatrix.clone().invert();
  const baseQuat = new THREE.Quaternion().setFromRotationMatrix(basisMatrix);

  return { origin, eX, eY, eZ, basisMatrix, invBasisMatrix, baseQuat };
}

// Crescent-shaped TsAGI SR-16 leading-edge slat ring (0 -> chordFrac) with clean concave rear lip
function makeSlatRing(st, halfSegs = 12) {
  const { x, y, leadZ, chord, thickness, camber = 0.018, chordFrac = 0.155, twistRad = 0 } = st;
  const cosTw = Math.cos(twistRad);
  const sinTw = Math.sin(twistRad);
  const ring = [];

  const toWorld = (localZ, localY) => {
    const dz = localZ + chord * 0.25;
    const rz = dz * cosTw - localY * sinTw - chord * 0.25;
    const ry = dz * sinTw + localY * cosTw;
    return [x, y + ry, leadZ + rz];
  };

  const endProfile = evalAirfoilPoint(chordFrac, thickness, camber, 0.42);
  const yLip = (endProfile.yc + endProfile.yt) * chord + 0.004;

  // Upper airfoil contour: LE (u=0) -> rear slat lip (u=1)
  for (let i = 0; i <= halfSegs; i++) {
    const beta = (i / halfSegs) * Math.PI;
    const u = 0.5 * (1 - Math.cos(beta));
    const xNorm = u * chordFrac;
    const { yt, yc } = evalAirfoilPoint(xNorm, thickness, camber, 0.42);
    const localY = (yc + yt) * chord + 0.004;
    ring.push(toWorld(-xNorm * chord, localY));
  }

  // Lower contour curving smoothly into concave rear lip (strictly below upper surface!)
  for (let i = halfSegs - 1; i >= 1; i--) {
    const beta = (i / halfSegs) * Math.PI;
    const u = 0.5 * (1 - Math.cos(beta));
    const xNorm = u * chordFrac;
    const { yt, yc } = evalAirfoilPoint(xNorm, thickness, camber, 0.42);
    const lowerRaw = (yc - yt) * chord - 0.004;
    const upperCurr = (yc + yt) * chord + 0.004;
    const blend = Math.pow(u, 2.2);
    const localY = Math.min(upperCurr - 0.010, lowerRaw + (yLip - 0.012 - lowerRaw) * blend);
    ring.push(toWorld(-xNorm * chord, localY));
  }

  return ring;
}

// Trailing-edge control surface airfoil ring (flap main body, slotted vane, or aileron)
function makeTrailingSurfaceRing(st, halfSegs = 13) {
  const {
    x, y, leadZ, chord, thickness, camber = 0.018,
    xStart = 0.75, xEnd = 1.0, twistRad = 0, noseScale = 1.0
  } = st;
  const cosTw = Math.cos(twistRad);
  const sinTw = Math.sin(twistRad);
  const ring = [];

  const pushPoint = (u, sign) => {
    const xNorm = xStart + (xEnd - xStart) * u;
    const { yt, yc } = evalAirfoilPoint(xNorm, thickness, camber, 0.42);
    let yThick = yt * noseScale;
    // Rounded cylindrical aerodynamic leading nose at hinge line (u -> 0)
    if (u < 0.16) {
      yThick *= Math.sin((u / 0.16) * Math.PI * 0.5);
    }
    // If secondary vane terminates before TE (xEnd < 1.0), taper smoothly to a crisp trailing edge
    if (xEnd < 0.995 && u > 0.78) {
      yThick *= Math.cos(((u - 0.78) / 0.22) * Math.PI * 0.5);
    }
    const localZ = -xNorm * chord;
    const localY = (yc + sign * yThick) * chord;
    const dz = localZ + chord * 0.25;
    const rz = dz * cosTw - localY * sinTw - chord * 0.25;
    const ry = dz * sinTw + localY * cosTw;
    ring.push([x, y + ry, leadZ + rz]);
  };

  for (let i = 0; i <= halfSegs; i++) {
    const beta = (i / halfSegs) * Math.PI;
    const u = 0.5 * (1 - Math.cos(beta));
    pushPoint(u, +1);
  }
  for (let i = halfSegs - 1; i >= 1; i--) {
    const beta = (i / halfSegs) * Math.PI;
    const u = 0.5 * (1 - Math.cos(beta));
    pushPoint(u, -1);
  }
  return ring;
}

// Build open half-clamshell geometry for upper (+1) or lower (-1) crocodile airbrake jaw
// Guaranteed outward normals before passing into solidifyShell()!
function buildOpenCrocodileJaw(stations, isUpper = true, arcSegs = 12) {
  const numSt = stations.length;
  const cols = arcSegs + 1;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let r = 0; r < numSt; r++) {
    const st = stations[r];
    const v = r / (numSt - 1);
    const exp = 2.0 / st.s;
    for (let c = 0; c <= arcSegs; c++) {
      const u = c / arcSegs;
      // theta goes from -PI/2 (-X rim) -> 0 (crown) -> +PI/2 (+X rim)
      const alpha = (u - 0.5) * Math.PI;
      const sa = Math.sin(alpha);
      const ca = Math.cos(alpha);
      const lx = Math.sign(sa) * Math.pow(Math.abs(sa), exp) * st.rx;
      const lyMag = Math.pow(Math.max(0, ca), exp) * st.ry;
      const ly = isUpper ? lyMag : -lyMag;
      positions.push(st.cx + lx, st.cy + ly, st.z);
      uvs.push(u, v);
    }
  }

  for (let r = 0; r < numSt - 1; r++) {
    for (let c = 0; c < arcSegs; c++) {
      const a = r * cols + c;
      const b = r * cols + c + 1;
      const d = (r + 1) * cols + c;
      const e = (r + 1) * cols + c + 1;
      // Stations march aft (-Z), c marches +X:
      //   Upper jaw (+Y outward): (+X) x (-Z) = +Y => (a, b, d) gives outward +Y!
      //   Lower jaw (-Y outward): (-Z) x (+X) = -Y => (a, d, b) gives outward -Y!
      if (isUpper) {
        indices.push(a, b, d);
        indices.push(b, e, d);
      } else {
        indices.push(a, d, b);
        indices.push(b, d, e);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildWingMech(ctx) {
  const { datums, mats } = ctx;
  const {
    WING,
    WING_MECH,
    SOCKETS,
    wingSpanFrac,
    wingLeZ,
    wingChord,
    wingTeZ,
    wingY,
    wingThickness,
    wingBottomY
  } = datums;

  const group = new THREE.Group();
  group.name = 'part_wing_mech';

  const staticFairings = [];
  const staticHardware = [];

  function addStaticSymmetric(starboardGeo, targetArr) {
    targetArr.push(starboardGeo);
    targetArr.push(mirrorGeometryX(starboardGeo));
  }

  // Helper to evaluate continuous baseline wing parameters (without or with dogtooth)
  function evalWingAt(xAbs, includeDogtooth) {
    const f = wingSpanFrac(xAbs);
    const dx = Math.max(0, xAbs - WING.rootX);
    const dt = includeDogtooth ? WING.dogtoothStepZ : 0.0;
    const leadZ = WING.rootLeZ - dx * Math.tan(WING.leSweepRad) + dt;
    const chord = WING.rootChord + (WING.tipChord - WING.rootChord) * f + dt;
    const thickness = WING.thicknessRoot + (WING.thicknessTip - WING.thicknessRoot) * f;
    const y = wingY(xAbs);
    const twistRad = -f * (1.5 * WM_DEG);
    return { x: xAbs, y, leadZ, chord, thickness, camber: WING.camber, twistRad };
  }

  // ---------------------------------------------------------------------------
  // 1. 5-SECTION LEADING-EDGE SLATS (0 / 6 / 12 deg) + 20 TELESCOPIC TRACKS
  // ---------------------------------------------------------------------------
  const slatGeosR = [];
  const slatTracksR = [];
  const trackProfile = [
    [-0.02, -0.022],
    [ 0.24, -0.014],
    [ 0.25,  0.018],
    [ 0.00,  0.024],
    [-0.03,  0.006]
  ];

  for (const sec of WING_MECH.slatSections) {
    // Sections 3, 4, 5 are outboard of dogtoothX (3.68 m) and include the +0.11 m dogtooth step!
    const hasDt = sec.x0 >= WING.dogtoothX - 0.01;
    const rings = [];
    const spanSteps = 5;
    for (let i = 0; i <= spanSteps; i++) {
      const x = sec.x0 + (sec.x1 - sec.x0) * (i / spanSteps);
      const base = evalWingAt(x, hasDt);
      rings.push(makeSlatRing({ ...base, chordFrac: sec.chordFrac }, 11));
    }
    const slatGeo = loftRingsArcLengthUV(rings, {
      closeFront: true,
      closeBack: true,
      uvScaleU: 0.45,
      uvScaleV: 0.45,
      flipWinding: true
    });
    slatGeosR.push(slatGeo);

    // Two curved telescopic titanium slat tracks per section (10 per wing = 20 total)
    for (const frac of [0.24, 0.76]) {
      const tx = sec.x0 + (sec.x1 - sec.x0) * frac;
      const base = evalWingAt(tx, hasDt);
      const trackGeo = makeBeveledExtrude(trackProfile, 0.026, 0.005, 1, 6);
      // Orient extrude along -Z chordwise inside wing nose cove
      trackGeo.rotateY(Math.PI * 0.5);
      trackGeo.translate(tx, base.y - 0.018, base.leadZ - base.chord * 0.08);
      slatTracksR.push(trackGeo);
    }
  }

  // Orthonormal swept/anhedral hinge frames for Starboard & Port slats
  const slatFrameR = createHingeFrame(
    [1.48, wingY(1.48), evalWingAt(1.48, false).leadZ - evalWingAt(1.48, false).chord * 0.14],
    [6.86, wingY(6.86), evalWingAt(6.86, true).leadZ - evalWingAt(6.86, true).chord * 0.15]
  );
  const slatFrameL = createHingeFrame(
    [-1.48, wingY(1.48), evalWingAt(1.48, false).leadZ - evalWingAt(1.48, false).chord * 0.14],
    [-6.86, wingY(6.86), evalWingAt(6.86, true).leadZ - evalWingAt(6.86, true).chord * 0.15]
  );

  const slatPivotR = new THREE.Group();
  slatPivotR.name = 'wing_mech_slats_pivot_R';
  slatPivotR.position.copy(slatFrameR.origin);
  slatPivotR.quaternion.copy(slatFrameR.baseQuat);
  group.add(slatPivotR);

  const slatPivotL = new THREE.Group();
  slatPivotL.name = 'wing_mech_slats_pivot_L';
  slatPivotL.position.copy(slatFrameL.origin);
  slatPivotL.quaternion.copy(slatFrameL.baseQuat);
  group.add(slatPivotL);

  const mergedSlatsWorldR = safeMergeGeometries(slatGeosR);
  slatGeosR.forEach((g) => g.dispose());
  const mergedSlatsWorldL = mirrorGeometryX(mergedSlatsWorldR);
  mergedSlatsWorldR.applyMatrix4(slatFrameR.invBasisMatrix);
  mergedSlatsWorldL.applyMatrix4(slatFrameL.invBasisMatrix);

  const mergedTracksWorldR = safeMergeGeometries(slatTracksR);
  slatTracksR.forEach((g) => g.dispose());
  const mergedTracksWorldL = mirrorGeometryX(mergedTracksWorldR);
  mergedTracksWorldR.applyMatrix4(slatFrameR.invBasisMatrix);
  mergedTracksWorldL.applyMatrix4(slatFrameL.invBasisMatrix);

  // ---------------------------------------------------------------------------
  // 2. 2-SECTION DOUBLE-SLOTTED FLAPS (0 / 10 / 40 deg) + TRACK CANOE FAIRINGS
  // ---------------------------------------------------------------------------
  const flapMainGeosR = [];
  const flapVaneGeosR = [];

  for (const fsec of WING_MECH.flapSections) {
    const mainRings = [];
    const vaneRings = [];
    const spanSteps = 6;
    for (let i = 0; i <= spanSteps; i++) {
      const x = fsec.x0 + (fsec.x1 - fsec.x0) * (i / spanSteps);
      // Use base chord (without dogtooth step) because wing trailing edge is continuous across x=3.68!
      const base = evalWingAt(x, false);
      const xHinge = 1.0 - fsec.chordFrac;
      // Main double-slotted flap body
      mainRings.push(makeTrailingSurfaceRing({
        ...base,
        xStart: xHinge + 0.042,
        xEnd: 1.0,
        noseScale: 0.94
      }, 12));
      // Secondary forward slotted airfoil vane tucked inside flap cove
      vaneRings.push(makeTrailingSurfaceRing({
        ...base,
        xStart: xHinge - 0.008,
        xEnd: xHinge + 0.056,
        noseScale: 0.86
      }, 10));
    }

    flapMainGeosR.push(loftRingsArcLengthUV(mainRings, {
      closeFront: true,
      closeBack: true,
      uvScaleU: 0.40,
      uvScaleV: 0.40,
      flipWinding: true
    }));

    flapVaneGeosR.push(loftRingsArcLengthUV(vaneRings, {
      closeFront: true,
      closeBack: true,
      uvScaleU: 0.50,
      uvScaleV: 0.50,
      flipWinding: true
    }));

    // Pair of streamlined underwing flap track canoe fairings per section (4 per wing = 8 total!)
    // Strictly slung beneath wingBottomY with downward-sloped aft tail clearing 40-deg deployed flaps!
    for (const tf of fsec.trackFracs) {
      const tx = fsec.x0 + (fsec.x1 - fsec.x0) * tf;
      const base = evalWingAt(tx, false);
      const zHinge = base.leadZ - base.chord * (1.0 - fsec.chordFrac);
      const yBot = wingBottomY(tx);
      const canoeLen = base.chord * 0.36;
      const canoeKey = [
        { z: zHinge + canoeLen * 0.72, cx: tx, cy: yBot - 0.012, rx: 0.010, ryTop: 0.010, ryBot: 0.010, sTop: 2.0, sBot: 2.0 },
        { z: zHinge + canoeLen * 0.36, cx: tx, cy: yBot - 0.046, rx: 0.044, ryTop: 0.036, ryBot: 0.048, sTop: 2.2, sBot: 2.4 },
        { z: zHinge - canoeLen * 0.04, cx: tx, cy: yBot - 0.095, rx: 0.038, ryTop: 0.030, ryBot: 0.042, sTop: 2.2, sBot: 2.4 },
        { z: zHinge - canoeLen * 0.38, cx: tx, cy: yBot - 0.165, rx: 0.012, ryTop: 0.012, ryBot: 0.014, sTop: 2.0, sBot: 2.0 }
      ];
      const canoeR = loftRingsArcLengthUV(
        resampleStationsCatmullRom(canoeKey, 8).map((st) => makeSuperellipseRing(st, 14)),
        { closeFront: true, closeBack: true, uvScaleU: 0.6, uvScaleV: 0.6 }
      );
      addStaticSymmetric(canoeR, staticFairings);

      // Titanium internal track hinge arm tucked cleanly inside the downward-sloped canoe
      const armR = makeBeveledPanel(0.020, 0.036, canoeLen * 0.34, 0.005, 1);
      armR.rotateX(-0.34);
      armR.translate(tx, yBot - 0.088, zHinge - canoeLen * 0.06);
      addStaticSymmetric(armR, staticHardware);
    }
  }

  // Orthonormal hinge frames for Flaps & Secondary Vanes
  const flapP0 = [1.44, wingY(1.44) - 0.02, evalWingAt(1.44, false).leadZ - evalWingAt(1.44, false).chord * 0.77];
  const flapP1 = [4.86, wingY(4.86) - 0.01, evalWingAt(4.86, false).leadZ - evalWingAt(4.86, false).chord * 0.77];
  const flapFrameR = createHingeFrame(flapP0, flapP1);
  const flapFrameL = createHingeFrame([-flapP0[0], flapP0[1], flapP0[2]], [-flapP1[0], flapP1[1], flapP1[2]]);

  const flapPivotR = new THREE.Group();
  flapPivotR.name = 'wing_mech_flaps_pivot_R';
  flapPivotR.position.copy(flapFrameR.origin);
  flapPivotR.quaternion.copy(flapFrameR.baseQuat);
  group.add(flapPivotR);

  const flapPivotL = new THREE.Group();
  flapPivotL.name = 'wing_mech_flaps_pivot_L';
  flapPivotL.position.copy(flapFrameL.origin);
  flapPivotL.quaternion.copy(flapFrameL.baseQuat);
  group.add(flapPivotL);

  const flapVanePivotR = new THREE.Group();
  flapVanePivotR.name = 'wing_mech_flap_vanes_pivot_R';
  flapVanePivotR.position.copy(flapFrameR.origin);
  flapVanePivotR.quaternion.copy(flapFrameR.baseQuat);
  group.add(flapVanePivotR);

  const flapVanePivotL = new THREE.Group();
  flapVanePivotL.name = 'wing_mech_flap_vanes_pivot_L';
  flapVanePivotL.position.copy(flapFrameL.origin);
  flapVanePivotL.quaternion.copy(flapFrameL.baseQuat);
  group.add(flapVanePivotL);

  const mergedFlapsWorldR = safeMergeGeometries(flapMainGeosR);
  flapMainGeosR.forEach((g) => g.dispose());
  const mergedFlapsWorldL = mirrorGeometryX(mergedFlapsWorldR);
  mergedFlapsWorldR.applyMatrix4(flapFrameR.invBasisMatrix);
  mergedFlapsWorldL.applyMatrix4(flapFrameL.invBasisMatrix);

  const mergedVanesWorldR = safeMergeGeometries(flapVaneGeosR);
  flapVaneGeosR.forEach((g) => g.dispose());
  const mergedVanesWorldL = mirrorGeometryX(mergedVanesWorldR);
  mergedVanesWorldR.applyMatrix4(flapFrameR.invBasisMatrix);
  mergedVanesWorldL.applyMatrix4(flapFrameL.invBasisMatrix);

  // ---------------------------------------------------------------------------
  // 3. AILERONS (+/-23 deg) ON 3 UNDERWING HINGE BRACKETS + TRIM TABS
  // ---------------------------------------------------------------------------
  const ailSpec = WING_MECH.aileron;
  const ailRings = [];
  const ailSteps = 7;
  for (let i = 0; i <= ailSteps; i++) {
    const x = ailSpec.x0 + (ailSpec.x1 - ailSpec.x0) * (i / ailSteps);
    const base = evalWingAt(x, false);
    ailRings.push(makeTrailingSurfaceRing({
      ...base,
      xStart: 1.0 - ailSpec.chordFrac,
      xEnd: 1.0,
      noseScale: 0.96
    }, 12));
  }
  const ailBodyR = loftRingsArcLengthUV(ailRings, {
    closeFront: true,
    closeBack: true,
    uvScaleU: 0.45,
    uvScaleV: 0.45,
    flipWinding: true
  });

  // Recessed servo trim tab on inboard aileron trailing edge (normal-offset >= 0.005 m)
  const trimX = ailSpec.x0 + (ailSpec.x1 - ailSpec.x0) * 0.28;
  const trimBase = evalWingAt(trimX, false);
  const trimTabR = makeBeveledPanel(0.42, 0.014, 0.095, 0.003, 1);
  trimTabR.rotateZ(WING.anhedralRad);
  trimTabR.translate(trimX, trimBase.y + 0.006, trimBase.leadZ - trimBase.chord * 0.93);
  const mergedAilWorldR = safeMergeGeometries([ailBodyR, trimTabR]);
  ailBodyR.dispose();
  trimTabR.dispose();
  const mergedAilWorldL = mirrorGeometryX(mergedAilWorldR);

  // 3 underwing aileron hinge brackets per side (6 total)
  const bracketPts = [
    [-0.08, 0.02],
    [ 0.14, 0.02],
    [ 0.12, -0.052],
    [-0.02, -0.045]
  ];
  for (const bf of ailSpec.brackets) {
    const bx = ailSpec.x0 + (ailSpec.x1 - ailSpec.x0) * bf;
    const base = evalWingAt(bx, false);
    const bz = base.leadZ - base.chord * (1.0 - ailSpec.chordFrac);
    const by = wingBottomY(bx) - 0.006;

    const fairingR = makeBeveledExtrude(bracketPts, 0.032, 0.006, 1, 6);
    fairingR.rotateY(Math.PI * 0.5);
    fairingR.translate(bx, by, bz);
    addStaticSymmetric(fairingR, staticFairings);

    const pinR = new THREE.CylinderGeometry(0.010, 0.010, 0.044, 20);
    pinR.rotateZ(Math.PI * 0.5);
    pinR.translate(bx, by - 0.026, bz - 0.02);
    addStaticSymmetric(pinR, staticHardware);
  }

  const ailP0 = [ailSpec.x0, wingY(ailSpec.x0), evalWingAt(ailSpec.x0, false).leadZ - evalWingAt(ailSpec.x0, false).chord * (1.0 - ailSpec.chordFrac + 0.02)];
  const ailP1 = [ailSpec.x1, wingY(ailSpec.x1), evalWingAt(ailSpec.x1, false).leadZ - evalWingAt(ailSpec.x1, false).chord * (1.0 - ailSpec.chordFrac + 0.02)];
  const ailFrameR = createHingeFrame(ailP0, ailP1);
  const ailFrameL = createHingeFrame([-ailP0[0], ailP0[1], ailP0[2]], [-ailP1[0], ailP1[1], ailP1[2]]);

  const aileronPivotR = new THREE.Group();
  aileronPivotR.name = 'wing_mech_aileron_pivot_R';
  aileronPivotR.position.copy(ailFrameR.origin);
  aileronPivotR.quaternion.copy(ailFrameR.baseQuat);
  group.add(aileronPivotR);

  const aileronPivotL = new THREE.Group();
  aileronPivotL.name = 'wing_mech_aileron_pivot_L';
  aileronPivotL.position.copy(ailFrameL.origin);
  aileronPivotL.quaternion.copy(ailFrameL.baseQuat);
  group.add(aileronPivotL);

  mergedAilWorldR.applyMatrix4(ailFrameR.invBasisMatrix);
  mergedAilWorldL.applyMatrix4(ailFrameL.invBasisMatrix);

  // ---------------------------------------------------------------------------
  // 4. CROCODILE SPLIT WINGTIP AIRBRAKES (+/-55 deg outer + 90 deg inner petals!)
  //    Left & Right share exact (Y, Z) hinge axis -> merged into 4 global-X pivots (4 draw calls)!
  // ---------------------------------------------------------------------------
  const podSocketR = SOCKETS.wingtip_pod_R; // [6.94, 0.3511, -0.710]
  const podX = podSocketR[0];
  const podY = podSocketR[1];
  const podZ = podSocketR[2];
  const abSpec = WING_MECH.airbrake;
  const hingeZ = podZ - 0.07; // -0.78 m (exact seam behind forward wingtip pod shell)

  // Outer jaw stations in pivot-local Z (0 -> -0.97 m aft tip, total pod length = 2.08 m!)
  const jawKeyStations = [
    { z:  0.00, cx: podX, cy: 0, rx: 0.240, ry: abSpec.podRadiusY - 0.012, s: 2.45 },
    { z: -0.28, cx: podX, cy: 0, rx: 0.228, ry: abSpec.podRadiusY - 0.016, s: 2.40 },
    { z: -0.62, cx: podX, cy: 0, rx: 0.175, ry: abSpec.podRadiusY * 0.72,  s: 2.25 },
    { z: -0.86, cx: podX, cy: 0, rx: 0.095, ry: abSpec.podRadiusY * 0.42,  s: 2.10 },
    { z: -0.97, cx: podX, cy: 0, rx: 0.036, ry: 0.022,                     s: 2.00 }
  ];
  const jawDense = resampleStationsCatmullRom(jawKeyStations, 11);

  // Upper outer solidified crocodile jaw (+55 deg)
  const openUpperR = buildOpenCrocodileJaw(jawDense, true, 12);
  const solidUpperR = solidifyShell(openUpperR, 0.016);
  openUpperR.dispose();
  const upperJawBoth = safeMergeGeometries([solidUpperR, mirrorGeometryX(solidUpperR)]);
  solidUpperR.dispose();

  // Lower outer solidified crocodile jaw (-55 deg)
  const openLowerR = buildOpenCrocodileJaw(jawDense, false, 12);
  const solidLowerR = solidifyShell(openLowerR, 0.016);
  openLowerR.dispose();
  const lowerJawBoth = safeMergeGeometries([solidLowerR, mirrorGeometryX(solidLowerR)]);
  solidLowerR.dispose();

  const airbrakeUpperPivot = new THREE.Group();
  airbrakeUpperPivot.name = 'wing_mech_airbrake_upper_pivot';
  airbrakeUpperPivot.position.set(0, podY + 0.014, hingeZ);
  group.add(airbrakeUpperPivot);

  const airbrakeLowerPivot = new THREE.Group();
  airbrakeLowerPivot.name = 'wing_mech_airbrake_lower_pivot';
  airbrakeLowerPivot.position.set(0, podY - 0.014, hingeZ);
  group.add(airbrakeLowerPivot);

  // Inner auxiliary 90 deg perpendicular drag petals (stowed inside pod cavity, swing out to +/-90 deg!)
  const auxPlateR = makeBeveledPanel(0.28, 0.018, 0.34, 0.005, 1);
  auxPlateR.translate(podX, 0.008, -0.17);
  const auxRib1R = makeBeveledPanel(0.018, 0.034, 0.30, 0.004, 1);
  auxRib1R.translate(podX - 0.085, 0.014, -0.17);
  const auxRib2R = makeBeveledPanel(0.018, 0.034, 0.30, 0.004, 1);
  auxRib2R.translate(podX + 0.085, 0.014, -0.17);
  const auxUnitUpperR = safeMergeGeometries([auxPlateR, auxRib1R, auxRib2R]);
  auxPlateR.dispose();
  auxRib1R.dispose();
  auxRib2R.dispose();

  const auxUpperBoth = safeMergeGeometries([auxUnitUpperR, mirrorGeometryX(auxUnitUpperR)]);
  // Mirror vertically via clean X rotation 180 deg around hinge for lower auxiliary petal (no negative scale!)
  const auxUnitLowerR = auxUnitUpperR.clone();
  auxUnitLowerR.rotateZ(Math.PI);
  auxUnitLowerR.translate(podX * 2, 0, 0); // restore X = +podX after 180 deg Z roll around origin
  const auxLowerBoth = safeMergeGeometries([auxUnitLowerR, mirrorGeometryX(auxUnitLowerR)]);
  auxUnitUpperR.dispose();
  auxUnitLowerR.dispose();

  const airbrakeAuxUpperPivot = new THREE.Group();
  airbrakeAuxUpperPivot.name = 'wing_mech_airbrake_aux_upper_pivot';
  airbrakeAuxUpperPivot.position.set(0, podY + 0.038, hingeZ - 0.32);
  group.add(airbrakeAuxUpperPivot);

  const airbrakeAuxLowerPivot = new THREE.Group();
  airbrakeAuxLowerPivot.name = 'wing_mech_airbrake_aux_lower_pivot';
  airbrakeAuxLowerPivot.position.set(0, podY - 0.038, hingeZ - 0.32);
  group.add(airbrakeAuxLowerPivot);

  // Crocodile hinge knuckle pins at pod hinge line (static hardware)
  for (const dy of [-0.022, 0.022]) {
    const hPinR = new THREE.CylinderGeometry(0.014, 0.014, 0.36, 20);
    hPinR.rotateZ(Math.PI * 0.5);
    hPinR.translate(podX, podY + dy, hingeZ);
    addStaticSymmetric(hPinR, staticHardware);
  }

  // ---------------------------------------------------------------------------
  // 5. FINALIZE ALL 16 MESHES (<= 18 draw calls!) WITH CREASED NORMALS & EDGES
  // ---------------------------------------------------------------------------
  const edgeLines = [];
  function attachMesh(geo, material, parent, name, creaseDeg, edgeAngle) {
    const finalGeo = creaseDeg ? applyCreasedNormals(geo, creaseDeg) : geo;
    const mesh = new THREE.Mesh(finalGeo, material);
    mesh.name = name;
    mesh.castShadow = true;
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

  // Static merged meshes (2 draw calls)
  const mergedFairings = safeMergeGeometries(staticFairings);
  staticFairings.forEach((g) => g.dispose());
  attachMesh(mergedFairings, mats.airframeBelly, group, 'wing_mech_static_fairings', 32, 28);

  const mergedHardware = safeMergeGeometries(staticHardware);
  staticHardware.forEach((g) => g.dispose());
  attachMesh(mergedHardware, mats.titanium, group, 'wing_mech_static_hardware', 30, false);

  // Slats + extending tracks (4 draw calls)
  attachMesh(mergedSlatsWorldR, mats.airframe, slatPivotR, 'wing_mech_slats_R', 32, 28);
  attachMesh(mergedSlatsWorldL, mats.airframe, slatPivotL, 'wing_mech_slats_L', 32, 28);
  attachMesh(mergedTracksWorldR, mats.titanium, slatPivotR, 'wing_mech_slat_tracks_R', 30, false);
  attachMesh(mergedTracksWorldL, mats.titanium, slatPivotL, 'wing_mech_slat_tracks_L', 30, false);

  // Double-slotted flaps + secondary vanes (4 draw calls)
  attachMesh(mergedFlapsWorldR, mats.airframe, flapPivotR, 'wing_mech_flaps_R', 32, 28);
  attachMesh(mergedFlapsWorldL, mats.airframe, flapPivotL, 'wing_mech_flaps_L', 32, 28);
  attachMesh(mergedVanesWorldR, mats.accentPanel, flapVanePivotR, 'wing_mech_flap_vanes_R', 32, false);
  attachMesh(mergedVanesWorldL, mats.accentPanel, flapVanePivotL, 'wing_mech_flap_vanes_L', 32, false);

  // Differential ailerons (2 draw calls)
  attachMesh(mergedAilWorldR, mats.airframe, aileronPivotR, 'wing_mech_aileron_R', 32, 28);
  attachMesh(mergedAilWorldL, mats.airframe, aileronPivotL, 'wing_mech_aileron_L', 32, 28);

  // Crocodile split wingtip airbrakes (4 draw calls)
  attachMesh(upperJawBoth, mats.accentPanel, airbrakeUpperPivot, 'wing_mech_airbrake_outer_upper', 32, 28);
  attachMesh(lowerJawBoth, mats.accentPanel, airbrakeLowerPivot, 'wing_mech_airbrake_outer_lower', 32, 28);
  attachMesh(auxUpperBoth, mats.titanium, airbrakeAuxUpperPivot, 'wing_mech_airbrake_inner_upper', 30, false);
  attachMesh(auxLowerBoth, mats.titanium, airbrakeAuxLowerPivot, 'wing_mech_airbrake_inner_lower', 30, false);

  group.userData.edgeLines = edgeLines;
  const stats = countStats(group);

  // Pre-allocated animation temporaries (strictly zero per-frame garbage!)
  const _axisX = new THREE.Vector3(1, 0, 0);
  const _qDelta = new THREE.Quaternion();
  const _offsetTmp = new THREE.Vector3();

  function applyLocalPitchAndShift(pivot, frame, angleRad, shiftY, shiftZ) {
    _qDelta.setFromAxisAngle(_axisX, angleRad);
    pivot.quaternion.copy(frame.baseQuat).multiply(_qDelta);
    pivot.position.copy(frame.origin);
    if (shiftY !== 0) {
      _offsetTmp.copy(frame.eY).multiplyScalar(shiftY);
      pivot.position.add(_offsetTmp);
    }
    if (shiftZ !== 0) {
      _offsetTmp.copy(frame.eZ).multiplyScalar(shiftZ);
      pivot.position.add(_offsetTmp);
    }
  }

  return {
    group,
    sockets: {
      wing_root_L: SOCKETS.wing_root_L,
      wing_root_R: SOCKETS.wing_root_R,
      wingtip_pod_L: SOCKETS.wingtip_pod_L,
      wingtip_pod_R: SOCKETS.wingtip_pod_R,
      slat_hinge_R: slatFrameR.origin.toArray(),
      slat_hinge_L: slatFrameL.origin.toArray(),
      flap_hinge_R: flapFrameR.origin.toArray(),
      flap_hinge_L: flapFrameL.origin.toArray(),
      aileron_hinge_R: ailFrameR.origin.toArray(),
      aileron_hinge_L: ailFrameL.origin.toArray(),
      airbrake_hinge_Z: hingeZ
    },
    stats,
    animate(_t, state) {
      // Deterministic mechanization control: supports unified state.mech (0..1) or discrete stage overrides
      const mech = state && typeof state.mech === 'number' ? Math.max(0, Math.min(1, state.mech)) : 0;

      // Slats: 0 / 6 / 12 deg (nose-down pitch = +angle around local eX + forward/down track extension)
      const slatDeg = state && typeof state.slatDeg === 'number'
        ? state.slatDeg
        : (mech <= 0.5 ? (mech * 2) * WING_MECH.slatAnglesDeg[1] : WING_MECH.slatAnglesDeg[1] + (mech - 0.5) * 2 * (WING_MECH.slatAnglesDeg[2] - WING_MECH.slatAnglesDeg[1]));
      const slatFrac = slatDeg / WING_MECH.slatAnglesDeg[2];
      applyLocalPitchAndShift(slatPivotR, slatFrameR, slatDeg * WM_DEG, -0.022 * slatFrac, 0.068 * slatFrac);
      applyLocalPitchAndShift(slatPivotL, slatFrameL, slatDeg * WM_DEG, -0.022 * slatFrac, 0.068 * slatFrac);

      // Double-slotted flaps: 0 / 10 / 40 deg (TE down = -angle around local eX + Fowler aft/down travel)
      const flapDeg = state && typeof state.flapDeg === 'number'
        ? state.flapDeg
        : (mech <= 0.5 ? (mech * 2) * WING_MECH.flapAnglesDeg[1] : WING_MECH.flapAnglesDeg[1] + (mech - 0.5) * 2 * (WING_MECH.flapAnglesDeg[2] - WING_MECH.flapAnglesDeg[1]));
      const flapFrac = flapDeg / WING_MECH.flapAnglesDeg[2];
      applyLocalPitchAndShift(flapPivotR, flapFrameR, -flapDeg * WM_DEG, -0.032 * flapFrac, -0.072 * flapFrac);
      applyLocalPitchAndShift(flapPivotL, flapFrameL, -flapDeg * WM_DEG, -0.032 * flapFrac, -0.072 * flapFrac);
      // Secondary slotted vane deflects at 55% of main flap angle to open double slot!
      applyLocalPitchAndShift(flapVanePivotR, flapFrameR, -flapDeg * 0.55 * WM_DEG, -0.014 * flapFrac, -0.034 * flapFrac);
      applyLocalPitchAndShift(flapVanePivotL, flapFrameL, -flapDeg * 0.55 * WM_DEG, -0.014 * flapFrac, -0.034 * flapFrac);

      // Differential ailerons: +/-23 deg roll command
      const ailNorm = state && typeof state.aileron === 'number'
        ? Math.max(-1, Math.min(1, state.aileron))
        : (mech > 0.01 ? Math.sin(mech * Math.PI * 2) * 0.45 : 0);
      const ailRad = ailNorm * WING_MECH.aileron.maxAngleDeg * WM_DEG;
      applyLocalPitchAndShift(aileronPivotR, ailFrameR, ailRad, 0, 0);
      applyLocalPitchAndShift(aileronPivotL, ailFrameL, -ailRad, 0, 0);

      // Crocodile split wingtip airbrakes: outer +/-55 deg + inner auxiliary petals +/-90 deg
      const abNorm = state && typeof state.airbrake === 'number'
        ? Math.max(0, Math.min(1, state.airbrake))
        : mech;
      const outerRad = abNorm * WING_MECH.airbrake.outerMaxDeg * WM_DEG;
      const innerRad = abNorm * WING_MECH.airbrake.innerAuxMaxDeg * WM_DEG;
      airbrakeUpperPivot.rotation.x = outerRad;
      airbrakeLowerPivot.rotation.x = -outerRad;
      airbrakeAuxUpperPivot.rotation.x = innerRad;
      airbrakeAuxLowerPivot.rotation.x = -innerRad;
    }
  };
}
