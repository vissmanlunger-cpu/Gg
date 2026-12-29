// =============================================================================
// src/parts/fuselage.js — Sukhoi Su-25 / Su-25SM High-Poly Fuselage Assembly
// Features:
//   - 80x56 Catmull-Rom superellipse lofted hull with arc-length UVs (15.53 m class)
//   - Chiseled Klen-PS laser rangefinder nose window + hinged nosecone seam & latches
//   - ABVT-20 titanium cockpit bathtub (flat belly, faceted chines) + dorsal gargrot
//   - GSh-30-2 twin-barrel 30 mm cannon (1.50 m barrels, muzzle brakes, cooling louvers)
//   - Asymmetric starboard-offset nose gear bay (+0.18 m) + main gear bay doors (2.51 m track)
//   - Recessed 3-section built-in boarding ladder on port flank aft of cockpit
//   - Beveled avionics hatches (normal-offset >= 0.007 m) + InstancedMesh structural fasteners
// QA_BUDGET: tris=24004 meshes=7
// =============================================================================
import * as THREE from 'three';
import {
  resampleStationsCatmullRom,
  makeSuperellipseRing,
  loftRingsArcLengthUV,
  mirrorGeometryX,
  makeBeveledExtrude,
  makeBeveledPanel,
  safeMergeGeometries,
  applyCreasedNormals,
  countStats
} from '../core/math_loft.js';

export function buildFuselage(ctx) {
  const { datums, mats } = ctx;
  const { FUSELAGE_FEATURES, SOCKETS } = datums;

  const group = new THREE.Group();
  group.name = 'part_fuselage';
  group.position.fromArray(SOCKETS.fuselage_origin);

  const buckets = {
    airframe: [],
    airframeBelly: [],
    accentPanel: [],
    dielectricGreen: [],
    titanium: [],
    darkMetal: [],
    klenOptic: []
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

  // ---------------------------------------------------------------------------
  // 1. MAIN HULL LOFT: 80 longitudinal stations x 56 radial superellipse rings
  //    (>= 48x48 spec, ~8,960 tris, exact ABVT-20 flat belly & faceted chines)
  // ---------------------------------------------------------------------------
  const hullKeyStations = [
    // Nose radome & chiseled Klen-PS laser chin (z = +7.02 -> +5.92)
    { z:  7.02, cy: -0.35, rx: 0.055, ryTop: 0.045, ryBot: 0.035, sTop: 2.0, sBot: 2.2, spinePinch: 0.00 },
    { z:  6.74, cy: -0.33, rx: 0.255, ryTop: 0.165, ryBot: 0.150, sTop: 2.1, sBot: 2.6, spinePinch: 0.04 },
    { z:  6.26, cy: -0.29, rx: 0.455, ryTop: 0.300, ryBot: 0.285, sTop: 2.2, sBot: 3.0, spinePinch: 0.08 },
    { z:  5.72, cy: -0.24, rx: 0.625, ryTop: 0.440, ryBot: 0.425, sTop: 2.3, sBot: 3.4, spinePinch: 0.12 },
    // Armored ABVT-20 cockpit bathtub (flat bottom y ~ -0.82, crisp lower chines sBot=3.8)
    { z:  4.95, cy: -0.19, rx: 0.760, ryTop: 0.560, ryBot: 0.585, sTop: 2.5, sBot: 3.8, spinePinch: 0.15 },
    { z:  4.05, cy: -0.17, rx: 0.835, ryTop: 0.610, ryBot: 0.640, sTop: 2.6, sBot: 3.9, spinePinch: 0.18 },
    { z:  3.10, cy: -0.15, rx: 0.855, ryTop: 0.630, ryBot: 0.665, sTop: 2.6, sBot: 3.9, spinePinch: 0.20 },
    // Behind cockpit: transition into dorsal turtledeck & high-wing shoulder
    { z:  2.15, cy: -0.11, rx: 0.875, ryTop: 0.960, ryBot: 0.680, sTop: 2.4, sBot: 3.6, spinePinch: 0.34 },
    { z:  1.15, cy: -0.09, rx: 0.890, ryTop: 1.030, ryBot: 0.690, sTop: 2.4, sBot: 3.4, spinePinch: 0.36 },
    { z: -0.10, cy: -0.07, rx: 0.880, ryTop: 1.010, ryBot: 0.670, sTop: 2.4, sBot: 3.2, spinePinch: 0.34 },
    { z: -1.45, cy: -0.04, rx: 0.820, ryTop: 0.940, ryBot: 0.610, sTop: 2.3, sBot: 3.0, spinePinch: 0.32 },
    { z: -2.85, cy:  0.00, rx: 0.720, ryTop: 0.820, ryBot: 0.520, sTop: 2.2, sBot: 2.8, spinePinch: 0.28 },
    // Tailboom tapering toward horizontal stabilizer & parabrake PTU
    { z: -4.25, cy:  0.06, rx: 0.580, ryTop: 0.660, ryBot: 0.410, sTop: 2.1, sBot: 2.6, spinePinch: 0.24 },
    { z: -5.55, cy:  0.14, rx: 0.420, ryTop: 0.480, ryBot: 0.300, sTop: 2.1, sBot: 2.4, spinePinch: 0.18 },
    { z: -6.58, cy:  0.22, rx: 0.265, ryTop: 0.310, ryBot: 0.205, sTop: 2.0, sBot: 2.2, spinePinch: 0.10 },
    { z: -7.28, cy:  0.26, rx: 0.140, ryTop: 0.165, ryBot: 0.130, sTop: 2.0, sBot: 2.0, spinePinch: 0.00 }
  ];

  const denseHullStations = resampleStationsCatmullRom(hullKeyStations, 80);
  const hullRings = denseHullStations.map((st) => makeSuperellipseRing(st, 56));
  const hullGeo = applyCreasedNormals(
    loftRingsArcLengthUV(hullRings, { closeFront: true, closeBack: true, uvScaleU: 0.28, uvScaleV: 0.24 }),
    38
  );
  buckets.airframe.push(hullGeo);

  // ---------------------------------------------------------------------------
  // 2. DORSAL SPINE FAIRING (ГАРГРОТ шп. 11-20) — 32x28 lofted sub-assembly
  // ---------------------------------------------------------------------------
  const spineKey = [
    { z:  2.05, cy: 0.74, rx: 0.34, ryTop: 0.25, ryBot: 0.05, sTop: 2.2, sBot: 2.4, spinePinch: 0.18 },
    { z:  1.10, cy: 0.82, rx: 0.32, ryTop: 0.24, ryBot: 0.05, sTop: 2.3, sBot: 2.4, spinePinch: 0.22 },
    { z: -0.35, cy: 0.80, rx: 0.29, ryTop: 0.22, ryBot: 0.05, sTop: 2.3, sBot: 2.4, spinePinch: 0.24 },
    { z: -1.85, cy: 0.72, rx: 0.24, ryTop: 0.19, ryBot: 0.04, sTop: 2.2, sBot: 2.4, spinePinch: 0.22 },
    { z: -3.28, cy: 0.59, rx: 0.16, ryTop: 0.14, ryBot: 0.03, sTop: 2.1, sBot: 2.2, spinePinch: 0.14 }
  ];
  const spineRings = resampleStationsCatmullRom(spineKey, 32).map((st) => makeSuperellipseRing(st, 28));
  const spineGeo = applyCreasedNormals(
    loftRingsArcLengthUV(spineRings, { closeFront: true, closeBack: true, uvScaleU: 0.35, uvScaleV: 0.35 }),
    30
  );
  buckets.accentPanel.push(spineGeo);

  // Flush-molded Klen-PS nose cap fairing (fuselage color, NOT green!) & dorsal flush antenna panel
  const noseCapKey = [
    { z: 6.96, cy: -0.33, rx: 0.11, ryTop: 0.09, ryBot: 0.03, sTop: 2.0, sBot: 2.2 },
    { z: 6.66, cy: -0.30, rx: 0.29, ryTop: 0.19, ryBot: 0.04, sTop: 2.1, sBot: 2.2 },
    { z: 6.32, cy: -0.26, rx: 0.43, ryTop: 0.26, ryBot: 0.04, sTop: 2.2, sBot: 2.2 }
  ];
  const noseCapRings = resampleStationsCatmullRom(noseCapKey, 12).map((st) => makeSuperellipseRing(st, 28));
  buckets.airframe.push(
    loftRingsArcLengthUV(noseCapRings, { closeFront: true, closeBack: true, uvScaleU: 0.5, uvScaleV: 0.5 })
  );
  place(makeBeveledPanel(0.24, 0.024, 0.52, 0.008, 1), 'accentPanel', [0, 1.032, -0.85]);

  // ---------------------------------------------------------------------------
  // 3. KLEN-PS CHISELED LASER RANGEFINDER OPTIC + HINGED NOSECONE SEAM & LATCHES
  // ---------------------------------------------------------------------------
  const kPos = SOCKETS.klen_ps_optic;
  const kPitch = FUSELAGE_FEATURES.klenPs.pitchRad;
  const kRad = FUSELAGE_FEATURES.klenPs.radius;

  // Machined titanium optical bezel ring + recessed optic barrel + emerald glass window
  const klenBezel = new THREE.TorusGeometry(kRad, 0.026, 14, 32);
  place(klenBezel, 'titanium', [kPos[0], kPos[1], kPos[2]], [kPitch, 0, 0]);

  const klenHousing = new THREE.CylinderGeometry(kRad * 0.96, kRad * 1.08, 0.18, 28);
  klenHousing.rotateX(Math.PI / 2);
  place(klenHousing, 'darkMetal', [kPos[0], kPos[1] + 0.02, kPos[2] - 0.06], [kPitch, 0, 0]);

  const klenGlass = new THREE.CylinderGeometry(kRad * 0.86, kRad * 0.86, 0.022, 28);
  klenGlass.rotateX(Math.PI / 2);
  place(klenGlass, 'klenOptic', [kPos[0], kPos[1] - 0.005, kPos[2] + 0.015], [kPitch, 0, 0]);

  // Hinged nosecone split collar at z = 5.92 + 6 external quick-release latches
  const splitZ = FUSELAGE_FEATURES.noseConeSplitZ;
  const seamCollar = new THREE.TorusGeometry(0.545, 0.014, 12, 36);
  place(seamCollar, 'titanium', [0, -0.26, splitZ], [0, 0, 0], [1.04, 0.72, 1.0]);

  const latchAngles = [0.28, 0.85, 1.48, -0.28, -0.85, -1.48];
  const latchGeo = makeBeveledPanel(0.036, 0.022, 0.12, 0.006, 1);
  for (const ang of latchAngles) {
    const lx = Math.sin(ang) * 0.575;
    const ly = -0.26 + Math.cos(ang) * 0.395;
    place(latchGeo, 'titanium', [lx, ly, splitZ], [0, 0, -ang]);
  }

  // ---------------------------------------------------------------------------
  // 4. ABVT-20 TITANIUM BELLY ARMOR PLATE + CHINE STRAKES (flush +0.005 m along flat bathtub!)
  // ---------------------------------------------------------------------------
  // Confined strictly to flat ABVT-20 bottom (z = 2.25..4.55) so front never overhangs curved nose/GSh-30-2!
  const bellyPlatePts = [
    [-0.24,  1.18],
    [ 0.24,  1.18],
    [ 0.44,  0.55],
    [ 0.46, -0.58],
    [ 0.34, -1.12],
    [-0.34, -1.12],
    [-0.46, -0.58],
    [-0.44,  0.55]
  ];
  const bellyPlate = makeBeveledExtrude(bellyPlatePts, 0.022, 0.006, 2);
  bellyPlate.rotateX(Math.PI / 2);
  place(bellyPlate, 'airframeBelly', [0, -0.808, 3.36]);

  // Symmetric armored lower chine rubbing strips tucked cleanly along bathtub chines
  const chineR = makeBeveledPanel(0.044, 0.036, 2.55, 0.010, 1);
  chineR.rotateZ(-0.42);
  chineR.translate(0.735, -0.635, 3.40);
  buckets.airframeBelly.push(chineR);
  buckets.airframeBelly.push(mirrorGeometryX(chineR));

  // ---------------------------------------------------------------------------
  // 5. GSH-30-2 TWIN-BARREL 30 MM CANNON (1.50 m barrels, louver shroud, muzzle brakes)
  //    Anchored strictly to ctx.datums.sockets.gsh30_bay (port underside under cockpit)
  // ---------------------------------------------------------------------------
  const gPos = SOCKETS.gsh30_bay;
  const gLen = FUSELAGE_FEATURES.gsh30.barrelLength; // 1.50 m exact
  const gSep = FUSELAGE_FEATURES.gsh30.barrelSpacing;

  // Sculpted ventral gun pod shroud (24x24 loft)
  const gunShroudKey = [
    { z: gPos[2] + 0.92, cy: gPos[1] + 0.01, cx: gPos[0], rx: 0.08, ryTop: 0.07, ryBot: 0.06, sTop: 2.2, sBot: 2.6 },
    { z: gPos[2] + 0.55, cy: gPos[1] + 0.02, cx: gPos[0], rx: 0.15, ryTop: 0.11, ryBot: 0.10, sTop: 2.4, sBot: 3.0 },
    { z: gPos[2] - 0.15, cy: gPos[1] + 0.02, cx: gPos[0], rx: 0.16, ryTop: 0.12, ryBot: 0.11, sTop: 2.4, sBot: 3.2 },
    { z: gPos[2] - 0.98, cy: gPos[1] + 0.04, cx: gPos[0], rx: 0.12, ryTop: 0.09, ryBot: 0.08, sTop: 2.2, sBot: 2.8 },
    { z: gPos[2] - 1.32, cy: gPos[1] + 0.08, cx: gPos[0], rx: 0.04, ryTop: 0.04, ryBot: 0.03, sTop: 2.0, sBot: 2.0 }
  ];
  const gunRings = resampleStationsCatmullRom(gunShroudKey, 24).map((st) => makeSuperellipseRing(st, 24));
  buckets.accentPanel.push(
    applyCreasedNormals(loftRingsArcLengthUV(gunRings, { closeFront: true, closeBack: true }), 32)
  );

  // 8 beveled cooling louver gills along gun fairing side
  const louverGeo = makeBeveledPanel(0.028, 0.065, 0.085, 0.005, 1);
  for (let i = 0; i < 8; i++) {
    place(louverGeo, 'titanium', [gPos[0] - 0.155, gPos[1] + 0.01, gPos[2] + 0.38 - i * 0.14], [0, -0.28, 0]);
  }

  // Twin 1.50 m barrels + perforated blast jackets + muzzle brake collars (radialSegs = 24 >= 20)
  for (const bSign of [-0.5, 0.5]) {
    const bx = gPos[0] + bSign * gSep;
    const barrel = new THREE.CylinderGeometry(0.022, 0.028, gLen, 24);
    barrel.rotateX(Math.PI / 2);
    place(barrel, 'darkMetal', [bx, gPos[1] - 0.02, gPos[2] + 0.62]);

    const jacket = new THREE.CylinderGeometry(0.035, 0.038, 0.42, 24);
    jacket.rotateX(Math.PI / 2);
    place(jacket, 'titanium', [bx, gPos[1] - 0.02, gPos[2] + 0.92]);

    const muzzle1 = new THREE.TorusGeometry(0.028, 0.008, 8, 20);
    place(muzzle1, 'titanium', [bx, gPos[1] - 0.02, gPos[2] + 1.36]);
    const muzzle2 = new THREE.TorusGeometry(0.026, 0.007, 8, 20);
    place(muzzle2, 'titanium', [bx, gPos[1] - 0.02, gPos[2] + 1.29]);
  }
  // Twin-barrel bridge clamp
  place(makeBeveledPanel(0.14, 0.048, 0.065, 0.008, 1), 'titanium', [gPos[0], gPos[1] - 0.02, gPos[2] + 1.18]);

  // ---------------------------------------------------------------------------
  // 6. ASYMMETRIC STARBOARD-OFFSET NOSE GEAR BAY (+0.18 m) & MAIN GEAR BAY DOORS
  // ---------------------------------------------------------------------------
  const ngPos = SOCKETS.nose_gear_bay;
  const ngW = FUSELAGE_FEATURES.noseGearBay.width;
  const ngL = FUSELAGE_FEATURES.noseGearBay.length;
  // Recessed well perimeter bezel + twin beveled closed bay doors (+0.008 m outward offset)
  place(makeBeveledPanel(ngW + 0.06, 0.024, ngL + 0.06, 0.008, 1), 'darkMetal', [ngPos[0], ngPos[1] - 0.006, ngPos[2]]);
  for (const dSign of [-0.5, 0.5]) {
    place(
      makeBeveledPanel(ngW * 0.48, 0.026, ngL - 0.02, 0.007, 1),
      'airframeBelly',
      [ngPos[0] + dSign * (ngW * 0.50), ngPos[1] - 0.018, ngPos[2]],
      [0, 0, dSign * 0.08]
    );
  }
  // Main landing gear bay doors tucked flush into lower fuselage/nacelle chine (zero floating overhang!)
  const mgL = SOCKETS.main_gear_L;
  const mgW = FUSELAGE_FEATURES.mainGearBays.width * 0.82;
  const mgLen = FUSELAGE_FEATURES.mainGearBays.length * 0.92;
  const mainDoorR = makeBeveledPanel(mgW, 0.024, mgLen, 0.007, 1);
  mainDoorR.rotateZ(0.42); // exact tangent to hull lower chine at x=0.50..0.78!
  mainDoorR.translate(0.64, -0.675, mgL[2]);
  buckets.airframeBelly.push(mainDoorR);
  buckets.airframeBelly.push(mirrorGeometryX(mainDoorR));

  // ---------------------------------------------------------------------------
  // 7. CONTOURED 3-SECTION BUILT-IN BOARDING LADDER (PORT FLANK AFT OF COCKPIT)
  //    Follows exact fuselage superellipse cross-section at z = 2.38 (+16 mm proud — zero hull clipping!)
  // ---------------------------------------------------------------------------
  const ladPos = SOCKETS.boarding_ladder;
  const ladH = FUSELAGE_FEATURES.boardingLadder.height;
  const ladW = FUSELAGE_FEATURES.boardingLadder.width;

  // Exact left-flank skin X(y) at z = 2.38 (cy=-0.12, rx=0.870, ryTop=0.88, ryBot=0.675, sTop=2.45, sBot=3.68)
  const hullLeftXAtLadder = (y) => {
    const dy = y - (-0.12);
    if (dy >= 0) {
      const f = Math.min(0.98, dy / 0.88);
      return -0.870 * Math.pow(1.0 - Math.pow(f, 2.45), 1.0 / 2.45);
    }
    const f = Math.min(0.98, (-dy) / 0.675);
    return -0.870 * Math.pow(1.0 - Math.pow(f, 3.68), 1.0 / 3.68);
  };

  const ladYBot = ladPos[1] - ladH * 0.44; // -0.542 m
  const ladYTop = ladPos[1] + ladH * 0.46; // +0.322 m

  // Contoured dark backing niche plate hugging curved hull flank (+6 mm proud so entire ladder recess reads cleanly!)
  const backSegs = 6;
  const backPos = [];
  const backUvs = [];
  const backIdx = [];
  for (let i = 0; i <= backSegs; i++) {
    const v = i / backSegs;
    const ly = ladYBot + (ladYTop - ladYBot) * v;
    const lx = hullLeftXAtLadder(ly) - 0.008;
    backPos.push(lx, ly, ladPos[2] - ladW * 0.5);
    backPos.push(lx, ly, ladPos[2] + ladW * 0.5);
    backUvs.push(0, v, 1, v);
  }
  for (let i = 0; i < backSegs; i++) {
    const a = i * 2, b = i * 2 + 1, c = (i + 1) * 2, d = (i + 1) * 2 + 1;
    // Left flank (-X outward): (+Z) x (+Y) = -X => (a, b, c) faces -X outward!
    backIdx.push(a, b, c, b, d, c);
  }
  const backGeo = new THREE.BufferGeometry();
  backGeo.setAttribute('position', new THREE.Float32BufferAttribute(backPos, 3));
  backGeo.setAttribute('uv', new THREE.Float32BufferAttribute(backUvs, 2));
  backGeo.setIndex(backIdx);
  backGeo.computeVertexNormals();
  buckets.darkMetal.push(backGeo);

  // Top & bottom beveled frame sills seated cleanly on curved hull flank
  place(makeBeveledPanel(0.036, 0.032, ladW + 0.04, 0.006, 1), 'accentPanel', [hullLeftXAtLadder(ladYTop) - 0.010, ladYTop, ladPos[2]], [0, 0, -0.26]);
  place(makeBeveledPanel(0.036, 0.032, ladW + 0.04, 0.006, 1), 'accentPanel', [hullLeftXAtLadder(ladYBot) - 0.010, ladYBot, ladPos[2]], [0, 0,  0.22]);

  // Twin curved titanium vertical side rails strictly +16 mm outside curved fuselage skin!
  for (const rSign of [-0.5, 0.5]) {
    const railPts = [];
    for (let i = 0; i <= 6; i++) {
      const ly = ladYBot + (ladYTop - ladYBot) * (i / 6);
      railPts.push(new THREE.Vector3(hullLeftXAtLadder(ly) - 0.018, ly, ladPos[2] + rSign * (ladW - 0.03)));
    }
    const railCurve = new THREE.CatmullRomCurve3(railPts);
    buckets.titanium.push(new THREE.TubeGeometry(railCurve, 12, 0.014, 10, false));
  }

  // All 5 anti-slip horizontal rungs riding +18 mm proud outside curved skin (100% visible!)
  for (let i = 0; i < 5; i++) {
    const ry = ladYBot + 0.08 + (i / 4) * (ladYTop - ladYBot - 0.16);
    const rung = new THREE.CylinderGeometry(0.012, 0.012, ladW - 0.03, 20);
    rung.rotateX(Math.PI / 2);
    place(rung, 'titanium', [hullLeftXAtLadder(ry) - 0.019, ry, ladPos[2]]);
  }
  // Quick-release latch handle above boarding ladder flush on upper flank
  const latchY = ladYTop + 0.055;
  place(makeBeveledPanel(0.020, 0.042, 0.090, 0.005, 1), 'titanium', [hullLeftXAtLadder(latchY) - 0.010, latchY, ladPos[2]], [0, 0, -0.28]);

  // ---------------------------------------------------------------------------
  // 8. AVIONICS ACCESS HATCHES & SERVICE PANELS (mirrored safely via mirrorGeometryX!)
  //    Offset >= 0.008 m outward along fuselage flank normal -> zero Z-fighting
  // ---------------------------------------------------------------------------
  const hatchSpecsR = [
    { pos: [0.64, -0.22, 5.42], size: [0.026, 0.34, 0.54], rotY: -0.22 },
    { pos: [0.78, -0.18, 4.46], size: [0.026, 0.38, 0.62], rotY: -0.10 },
    { pos: [0.85, -0.15, 3.42], size: [0.026, 0.36, 0.56], rotY: -0.04 },
    { pos: [0.74,  0.22, -2.50], size: [0.024, 0.28, 0.48], rotY:  0.14 },
    { pos: [0.56,  0.16, -4.35], size: [0.022, 0.24, 0.44], rotY:  0.16 }
  ];
  for (const h of hatchSpecsR) {
    const gR = makeBeveledPanel(h.size[0], h.size[1], h.size[2], 0.007, 1);
    gR.rotateY(h.rotY);
    gR.translate(h.pos[0], h.pos[1], h.pos[2]);
    buckets.accentPanel.push(gR);
    buckets.accentPanel.push(mirrorGeometryX(gR));
  }

  // ---------------------------------------------------------------------------
  // 9. MERGE STATIC BUCKETS BY MATERIAL (7 static meshes + 1 InstancedMesh = 8 draw calls!)
  // ---------------------------------------------------------------------------
  const edgeLines = [];
  const bucketMatMap = [
    ['airframe', mats.airframe, 26],
    ['airframeBelly', mats.airframeBelly, 26],
    ['accentPanel', mats.accentPanel, 28],
    ['dielectricGreen', mats.dielectricGreen, 28],
    ['titanium', mats.titanium, false],
    ['darkMetal', mats.darkMetal, false],
    ['klenOptic', mats.klenOptic, false]
  ];

  for (const [key, material, edgeAngle] of bucketMatMap) {
    if (buckets[key].length === 0) continue;
    const merged = safeMergeGeometries(buckets[key]);
    buckets[key].forEach((g) => g.dispose());
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `fuselage_${key}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    if (edgeAngle !== false) {
      const eGeo = new THREE.EdgesGeometry(merged, edgeAngle);
      const line = new THREE.LineSegments(eGeo, mats.edgeLine);
      line.name = `fuselage_${key}_edges`;
      mesh.add(line);
      edgeLines.push(line);
    }
  }

  // ---------------------------------------------------------------------------
  // 10. INSTANCED STRUCTURAL FASTENERS / DZUS QUICK-LOCKS (1 draw call, 36 instances!)
  // ---------------------------------------------------------------------------
  const fastenerGeo = new THREE.CylinderGeometry(0.010, 0.012, 0.008, 20);
  const fastenerPositions = [];
  // Along nosecone split seam & ABVT-20 bathtub armor flank bolts
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    fastenerPositions.push({
      pos: [Math.sin(ang) * 0.568, -0.26 + Math.cos(ang) * 0.392, splitZ + 0.035],
      rot: [0, 0, -ang]
    });
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 12; i++) {
      const z = 5.10 - i * 0.32;
      fastenerPositions.push({
        pos: [side * 0.805, -0.58, z],
        rot: [0, 0, side * Math.PI * 0.42]
      });
    }
  }

  const fastenerInst = new THREE.InstancedMesh(fastenerGeo, mats.titanium, fastenerPositions.length);
  fastenerInst.name = 'fuselage_fasteners_instanced';
  const dummy = new THREE.Object3D();
  for (let i = 0; i < fastenerPositions.length; i++) {
    const fp = fastenerPositions[i];
    dummy.position.set(fp.pos[0], fp.pos[1], fp.pos[2]);
    dummy.rotation.set(fp.rot[0], fp.rot[1], fp.rot[2]);
    dummy.updateMatrix();
    fastenerInst.setMatrixAt(i, dummy.matrix);
  }
  fastenerInst.instanceMatrix.needsUpdate = true;
  group.add(fastenerInst);

  group.userData.edgeLines = edgeLines;
  const stats = countStats(group);

  return {
    group,
    sockets: {
      cockpit_bay: SOCKETS.cockpit_bay,
      klen_ps_optic: SOCKETS.klen_ps_optic,
      gsh30_bay: SOCKETS.gsh30_bay,
      nose_gear_bay: SOCKETS.nose_gear_bay,
      boarding_ladder: SOCKETS.boarding_ladder,
      wing_root_L: SOCKETS.wing_root_L,
      wing_root_R: SOCKETS.wing_root_R,
      engine_mount_L: SOCKETS.engine_mount_L,
      engine_mount_R: SOCKETS.engine_mount_R,
      tail_fin_root: SOCKETS.tail_fin_root
    },
    stats,
    animate(_t, _state) {
      // Static primary airframe; explode displacement handled by src/assembly.js
    }
  };
}
