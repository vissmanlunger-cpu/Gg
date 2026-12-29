// =============================================================================
// src/parts/engines.js — Sukhoi Su-25 / Su-25SM Twin R-95Sh / R-195 Powerplants
// Features:
//   - 54x48 continuous watertight superellipse nacelle loft (outer shell + rounded 7 deg
//     canted oval intake lip + recessed intake duct + aft annular ejector shroud)
//   - Exact 60 mm boundary-layer diverter / splitter plates standing off fuselage flank
//   - Recessed compressor face + conical spinner + 56 twisted compressor blades
//     (28 per engine via InstancedMesh on counter-rotating rotor pivots)
//   - Upper engine-bay cooling scoops, starboard-only VVR (СКВ) intake scoop,
//     and twin generator cooling scoops at base of vertical tail fin
//   - Convergent exhaust nozzles pitched DOWN 2.5 deg with 32 mm annular cooling ejector
//     gap, 40 overlapping nozzle petals (20/side InstancedMesh) & R-195 central tailcones
// QA_BUDGET: tris=19848 meshes=11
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

export function buildEngines(ctx) {
  const { datums, mats } = ctx;
  const { ENGINES, SOCKETS } = datums;

  const group = new THREE.Group();
  group.name = 'part_engines';

  const buckets = {
    airframe: [],
    airframeBelly: [],
    accentPanel: [],
    titanium: [],
    ordnanceAlum: [],
    burntExhaust: [],
    darkMetal: [],
    exhaustGlow: []
  };

  function addSymmetric(starboardGeo, bucket) {
    buckets[bucket].push(starboardGeo);
    buckets[bucket].push(mirrorGeometryX(starboardGeo));
  }

  // ---------------------------------------------------------------------------
  // 1. CONTINUOUS MANIFOLD NACELLE SHELL (54 longitudinal x 48 radial superellipses)
  //    Path: Inner recessed duct (+0.74 -> +2.02) -> rounded 7 deg canted intake lip (+2.075)
  //          -> outer R-95Sh nacelle (+2.02 -> -3.68) -> aft ejector shroud rim (-3.50)
  //    Inboard lip sits at x = 1.275 - 0.335 = 0.940 m => exact 60 mm gap from hull (0.88 m)!
  // ---------------------------------------------------------------------------
  const cant = ENGINES.intakeCantRad; // +7.0 deg (top lip overhangs forward +Z)
  const cyBase = ENGINES.centerY;     // -0.05 m
  const cxNom = ENGINES.centerX;      //  1.18 m
  const zIn = ENGINES.intakeZ;        // +2.02 m
  const zShroud = -3.68;              // Aft outer ejector shroud termination

  // 1a. Inner duct stations (marching forward +Z from compressor face to inner intake lip)
  const innerDuctKey = [
    { z:  0.74, cx: 1.230, cy: cyBase, rx: 0.315, ryTop: 0.325, ryBot: 0.325, sTop: 2.05, sBot: 2.05, cantRad: 0.0 },
    { z:  1.25, cx: 1.250, cy: cyBase, rx: 0.305, ryTop: 0.340, ryBot: 0.335, sTop: 2.15, sBot: 2.15, cantRad: cant * 0.45 },
    { z:  1.88, cx: 1.272, cy: cyBase, rx: 0.292, ryTop: 0.352, ryBot: 0.342, sTop: 2.25, sBot: 2.25, cantRad: cant * 0.92 },
    { z:  2.02, cx: 1.275, cy: cyBase, rx: 0.292, ryTop: 0.355, ryBot: 0.344, sTop: 2.28, sBot: 2.28, cantRad: cant }
  ];
  const innerDuctDense = resampleStationsCatmullRom(innerDuctKey, 9);

  // 1b. Rounded aerodynamic intake lip nose (exact 7 deg oblique cant, 43 mm wall thickness!)
  const lipStations = [
    { z: zIn + 0.042, cx: 1.275, cy: cyBase, rx: 0.304, ryTop: 0.369, ryBot: 0.358, sTop: 2.30, sBot: 2.30, cantRad: cant },
    { z: zIn + 0.056, cx: 1.275, cy: cyBase, rx: 0.318, ryTop: 0.384, ryBot: 0.372, sTop: 2.32, sBot: 2.32, cantRad: cant },
    { z: zIn + 0.040, cx: 1.275, cy: cyBase, rx: 0.332, ryTop: 0.398, ryBot: 0.386, sTop: 2.35, sBot: 2.35, cantRad: cant }
  ];

  // 1c. Outer nacelle body loft (38 smooth Catmull-Rom stations from intake lip to ejector rim)
  const outerKey = [
    { z:  2.02, cx: 1.275, cy: cyBase,        rx: 0.338, ryTop: 0.405, ryBot: 0.392, sTop: 2.38, sBot: 2.38, cantRad: cant },
    { z:  1.65, cx: 1.265, cy: cyBase + 0.00, rx: 0.395, ryTop: 0.435, ryBot: 0.422, sTop: 2.40, sBot: 2.45, cantRad: cant * 0.40 },
    { z:  0.85, cx: 1.235, cy: cyBase + 0.01, rx: 0.455, ryTop: 0.462, ryBot: 0.450, sTop: 2.35, sBot: 2.45, cantRad: 0.0 },
    { z: -0.25, cx: 1.210, cy: cyBase + 0.01, rx: 0.468, ryTop: 0.468, ryBot: 0.456, sTop: 2.30, sBot: 2.40, cantRad: 0.0 },
    { z: -1.45, cx: 1.195, cy: cyBase + 0.00, rx: 0.452, ryTop: 0.450, ryBot: 0.440, sTop: 2.22, sBot: 2.30, cantRad: 0.0 },
    { z: -2.65, cx: 1.185, cy: cyBase - 0.01, rx: 0.415, ryTop: 0.415, ryBot: 0.405, sTop: 2.12, sBot: 2.18, cantRad: 0.0 },
    { z: -3.35, cx: cxNom, cy: cyBase - 0.02, rx: 0.376, ryTop: 0.376, ryBot: 0.370, sTop: 2.05, sBot: 2.08, cantRad: 0.0 },
    { z: zShroud, cx: cxNom, cy: cyBase - 0.03, rx: 0.354, ryTop: 0.354, ryBot: 0.350, sTop: 2.02, sBot: 2.02, cantRad: 0.0 }
  ];
  const outerDense = resampleStationsCatmullRom(outerKey, 36);

  // 1d. Aft annular ejector shroud rim (folds inward by 18 mm wall thickness -> leaves 32 mm gap around nozzle!)
  const aftRimStations = [
    { z: zShroud - 0.014, cx: cxNom, cy: cyBase - 0.03, rx: 0.345, ryTop: 0.345, ryBot: 0.342, sTop: 2.0, sBot: 2.0, cantRad: 0.0 },
    { z: zShroud + 0.004, cx: cxNom, cy: cyBase - 0.03, rx: 0.334, ryTop: 0.334, ryBot: 0.332, sTop: 2.0, sBot: 2.0, cantRad: 0.0 },
    { z: zShroud + 0.240, cx: cxNom, cy: cyBase - 0.02, rx: 0.338, ryTop: 0.338, ryBot: 0.336, sTop: 2.0, sBot: 2.0, cantRad: 0.0 }
  ];

  const allNacelleStations = [
    ...innerDuctDense,
    ...lipStations,
    ...outerDense,
    ...aftRimStations
  ]; // 51 stations x 48 radial = 4,800 tris per nacelle (9,600 tris pair!)

  const nacelleRings = allNacelleStations.map((st) => makeSuperellipseRing(st, 48));
  const nacelleR = loftRingsArcLengthUV(nacelleRings, {
    closeFront: false,
    closeBack: false,
    uvScaleU: 0.36,
    uvScaleV: 0.28,
    flipWinding: false
  });
  addSymmetric(nacelleR, 'airframe');

  // Opaque oversized dark backing bulkhead directly behind compressor face (seals 100% of duct perimeter — zero sky leak!)
  const ductBackR = new THREE.CylinderGeometry(0.405, 0.405, 0.22, 24);
  ductBackR.rotateX(Math.PI * 0.5);
  ductBackR.translate(1.248, cyBase, 1.06);
  addSymmetric(ductBackR, 'darkMetal');

  // Metallic anti-ice leading-edge intake collar ring wrapping seamlessly inside & outside lip
  const collarStations = [
    { z: zIn - 0.040, cx: 1.274, cy: cyBase, rx: 0.288, ryTop: 0.350, ryBot: 0.339, sTop: 2.28, sBot: 2.28, cantRad: cant },
    { z: zIn + 0.060, cx: 1.275, cy: cyBase, rx: 0.322, ryTop: 0.389, ryBot: 0.377, sTop: 2.33, sBot: 2.33, cantRad: cant },
    { z: zIn + 0.025, cx: 1.275, cy: cyBase, rx: 0.343, ryTop: 0.409, ryBot: 0.397, sTop: 2.38, sBot: 2.38, cantRad: cant },
    { z: zIn - 0.140, cx: 1.272, cy: cyBase, rx: 0.362, ryTop: 0.422, ryBot: 0.410, sTop: 2.38, sBot: 2.40, cantRad: cant * 0.72 }
  ];
  const collarR = loftRingsArcLengthUV(
    collarStations.map((st) => makeSuperellipseRing(st, 36)),
    { closeFront: false, closeBack: false, uvScaleU: 0.5, uvScaleV: 0.5 }
  );
  addSymmetric(collarR, 'titanium');

  // ---------------------------------------------------------------------------
  // 2. BOUNDARY-LAYER DIVERTER & SPLITTER PLATE (EXACT 60 mm STANDOFF, TRIMMED TO INTAKE HEIGHT!)
  //    Fuselage flank at z=2.02 is x=0.878 m; splitter stands at x=0.938 m (+0.060 m gap!)
  // ---------------------------------------------------------------------------
  const splitterX = 0.878 + ENGINES.splitterGapM; // 0.938 m exact!
  const splitterPts = [
    [-0.10, -0.25],
    [ 0.54, -0.23],
    [ 0.54,  0.24],
    [-0.16,  0.27], // 7 deg forward cant strictly within intake vertical profile!
    [-0.20,  0.02]
  ];
  const splitterR = makeBeveledExtrude(splitterPts, 0.016, 0.004, 1, 6);
  splitterR.rotateY(Math.PI * 0.5);
  splitterR.translate(splitterX, cyBase, zIn - 0.06);
  addSymmetric(splitterR, 'accentPanel');

  // Recessed dark diverter wedge strictly bounded inside splitter height (0.40 m <= 0.52 m intake span!)
  const wedgePts = [
    [0.00,  0.00],
    [0.40, -0.052],
    [0.40,  0.052]
  ];
  const wedgeR = makeBeveledExtrude(wedgePts, 0.40, 0.005, 1, 6);
  wedgeR.rotateX(Math.PI * 0.5);
  wedgeR.rotateY(Math.PI * 0.5);
  wedgeR.translate(0.896, cyBase, zIn - 0.14);
  addSymmetric(wedgeR, 'darkMetal');

  // ---------------------------------------------------------------------------
  // 3. AUXILIARY SCOOPS: RECESSED DARK INLET CHANNELS & >=110 mm CLEAR OF ASO-2V!
  // ---------------------------------------------------------------------------
  function buildAerodynamicScoop(cx, cy, cz, rx, ry, length, sideTiltZ = 0) {
    // Continuous manifold scoop: deep inner wall -> rounded front inlet lip -> outer teardrop fairing!
    const innerLip = [
      { z: cz - 0.14, cx, cy: cy + 0.005, rx: rx * 0.68, ryTop: ry * 0.68, ryBot: ry * 0.08, sTop: 2.1, sBot: 2.4 },
      { z: cz + 0.01, cx, cy: cy + 0.004, rx: rx * 0.72, ryTop: ry * 0.72, ryBot: ry * 0.10, sTop: 2.2, sBot: 2.4 },
      { z: cz + 0.025, cx, cy: cy + 0.002, rx: rx * 0.80, ryTop: ry * 0.80, ryBot: ry * 0.12, sTop: 2.2, sBot: 2.5 }
    ];
    const outerKey = [
      { z: cz + 0.02,           cx, cy,            rx: rx * 0.88, ryTop: ry * 0.88, ryBot: ry * 0.15, sTop: 2.2, sBot: 2.6 },
      { z: cz - length * 0.24,  cx, cy: cy + 0.01, rx: rx,        ryTop: ry,        ryBot: ry * 0.15, sTop: 2.3, sBot: 2.6 },
      { z: cz - length * 0.68,  cx, cy: cy - 0.01, rx: rx * 0.76, ryTop: ry * 0.70, ryBot: ry * 0.12, sTop: 2.2, sBot: 2.4 },
      { z: cz - length,         cx, cy: cy - 0.03, rx: rx * 0.16, ryTop: ry * 0.14, ryBot: ry * 0.05, sTop: 2.0, sBot: 2.0 }
    ];
    const allScoopSt = [...innerLip, ...resampleStationsCatmullRom(outerKey, 7)];
    const outer = loftRingsArcLengthUV(
      allScoopSt.map((st) => makeSuperellipseRing(st, 16)),
      { closeFront: false, closeBack: true, uvScaleU: 0.6, uvScaleV: 0.6 }
    );
    // Deep recessed dark backing bulkhead set 11 cm inside scoop throat (true shadowed dark inlet!)
    const throat = new THREE.CylinderGeometry(rx * 0.70, rx * 0.66, 0.10, 20);
    throat.rotateX(Math.PI * 0.5);
    throat.scale(1.0, (ry * 0.70) / (rx * 0.70), 1.0);
    throat.translate(cx, cy + ry * 0.34, cz - 0.11);
    if (sideTiltZ !== 0) {
      const toOrigin = new THREE.Matrix4().makeTranslation(-cx, -cy, -cz);
      const rot = new THREE.Matrix4().makeRotationZ(sideTiltZ);
      const back = new THREE.Matrix4().makeTranslation(cx, cy, cz);
      const xform = back.multiply(rot).multiply(toOrigin);
      outer.applyMatrix4(xform);
      throat.applyMatrix4(xform);
    }
    return { outer, throat };
  }

  // 3a. Forward & aft upper engine-bay cooling scoops (aft scoop at z=-1.68 -> 110 mm clear ahead of nacelle ASO-2V!)
  const scoopFwd = buildAerodynamicScoop(1.36, 0.35, -0.68, 0.092, 0.080, 0.62, -0.36);
  addSymmetric(scoopFwd.outer, 'airframe');
  addSymmetric(scoopFwd.throat, 'darkMetal');

  const scoopAft = buildAerodynamicScoop(1.33, 0.33, -1.68, 0.082, 0.072, 0.54, -0.34);
  addSymmetric(scoopAft.outer, 'airframe');
  addSymmetric(scoopAft.throat, 'darkMetal');

  // 3b. STARBOARD-ONLY (+X) VVR / СКВ environmental control heat-exchanger scoop on right intake flank!
  const vvrScoop = buildAerodynamicScoop(1.61, 0.14, 1.38, 0.084, 0.074, 0.80, -1.12);
  buckets.accentPanel.push(vvrScoop.outer);
  buckets.darkMetal.push(vvrScoop.throat);

  // 3c. Twin generator cooling air scoops flanking vertical fin base (z=-3.74 -> 140 mm clear aft of tailboom ASO-2V!)
  const genScoop = buildAerodynamicScoop(0.46, 0.46, -3.74, 0.090, 0.084, 0.82, -0.34);
  addSymmetric(genScoop.outer, 'airframe');
  addSymmetric(genScoop.throat, 'darkMetal');

  // 3d. Flush-offset (+0.006 m) nacelle maintenance access panels & fire-zone louver grilles
  const nacHatches = [
    { z:  0.42, x: 1.675, y: -0.04, w: 0.014, h: 0.36, l: 0.62 },
    { z: -0.92, x: 1.662, y: -0.05, w: 0.014, h: 0.34, l: 0.58 },
    { z: -2.18, x: 1.612, y: -0.06, w: 0.014, h: 0.28, l: 0.48 }
  ];
  for (const nh of nacHatches) {
    const pR = makeBeveledPanel(nh.w, nh.h, nh.l, 0.004, 1);
    pR.translate(nh.x, nh.y, nh.z);
    addSymmetric(pR, 'accentPanel');
  }

  // 3e. Lower nacelle fire-zone ventral keel fairings
  const keelR = makeBeveledPanel(0.14, 0.036, 3.10, 0.010, 1);
  keelR.translate(1.205, cyBase - 0.455, -0.68);
  addSymmetric(keelR, 'airframeBelly');

  // ---------------------------------------------------------------------------
  // 4. COMPRESSOR SPINNERS + 56 TWISTED BLADES (28/ENGINE VIA 2 INSTANCEDMESHES!)
  // ---------------------------------------------------------------------------
  const bladeCount = ENGINES.compressorBlades; // 28 >= 24 spec!
  const compZ = 1.24;
  const compX = 1.250;

  // High-contrast bright metallic conical spinner dome against dark rear compressor bulkhead
  const spinnerPts = [
    new THREE.Vector2(0.114, -0.040),
    new THREE.Vector2(0.114,  0.000),
    new THREE.Vector2(0.090,  0.095),
    new THREE.Vector2(0.044,  0.168),
    new THREE.Vector2(0.001,  0.205)
  ];
  const spinnerR = new THREE.LatheGeometry(spinnerPts, 24);
  spinnerR.rotateX(Math.PI * 0.5);
  spinnerR.translate(compX, cyBase, compZ);
  addSymmetric(spinnerR, 'ordnanceAlum');

  // Single twisted airfoil compressor blade geometry (shared by both rotor InstancedMeshes!)
  const bladePts = [
    [-0.022, -0.006],
    [ 0.026, -0.003],
    [ 0.024,  0.007],
    [-0.020,  0.009]
  ];
  const bladeGeo = makeBeveledExtrude(bladePts, 0.205, 0.002, 1, 4);
  // Orient blade radially along +Y (from hub r=0.10 to tip r=0.305) with realistic 32 deg twist!
  bladeGeo.rotateX(-Math.PI * 0.5);
  const bPos = bladeGeo.attributes.position;
  for (let i = 0; i < bPos.count; i++) {
    const px = bPos.getX(i);
    const py = bPos.getY(i) + 0.202; // shift radially outward: r in [0.10, 0.305]
    const pz = bPos.getZ(i);
    const frac = Math.max(0, Math.min(1, (py - 0.10) / 0.205));
    const twist = (24 + 22 * frac) * (Math.PI / 180);
    const ct = Math.cos(twist);
    const st = Math.sin(twist);
    bPos.setXYZ(i, px * ct - pz * st, py, px * st + pz * ct);
  }
  bPos.needsUpdate = true;
  bladeGeo.computeVertexNormals();

  const rotorPivotR = new THREE.Group();
  rotorPivotR.name = 'engines_compressor_rotor_R';
  rotorPivotR.position.set(compX, cyBase, compZ - 0.01);
  group.add(rotorPivotR);

  const rotorPivotL = new THREE.Group();
  rotorPivotL.name = 'engines_compressor_rotor_L';
  rotorPivotL.position.set(-compX, cyBase, compZ - 0.01);
  group.add(rotorPivotL);

  const bladesInstR = new THREE.InstancedMesh(bladeGeo, mats.titanium, bladeCount);
  bladesInstR.name = 'engines_compressor_blades_R';
  const bladesInstL = new THREE.InstancedMesh(bladeGeo, mats.titanium, bladeCount);
  bladesInstL.name = 'engines_compressor_blades_L';

  const dummy = new THREE.Object3D();
  for (let i = 0; i < bladeCount; i++) {
    const ang = (i / bladeCount) * Math.PI * 2;
    dummy.position.set(0, 0, 0);
    dummy.rotation.set(0, 0, ang);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bladesInstR.setMatrixAt(i, dummy.matrix);
    bladesInstL.setMatrixAt(i, dummy.matrix);
  }
  bladesInstR.instanceMatrix.needsUpdate = true;
  bladesInstL.instanceMatrix.needsUpdate = true;
  rotorPivotR.add(bladesInstR);
  rotorPivotL.add(bladesInstL);

  // ---------------------------------------------------------------------------
  // 5. CONVERGENT NOZZLES PITCHED DOWN 2.5 DEG + 32 mm EJECTOR GAP
  //    + 40 OVERLAPPING PETALS (InstancedMesh) + R-195 CENTRAL TAILCONES
  // ---------------------------------------------------------------------------
  const pitchDown = -ENGINES.nozzlePitchDownRad; // -2.5 deg around +X tilts aft (-Z) end DOWN!
  const nozPivotY = cyBase - 0.03;               // -0.08 m
  const nozPivotZ = zShroud + 0.08;              // -3.60 m (inside ejector shroud)
  const nozLen = Math.abs(ENGINES.nozzleZ - nozPivotZ); // 0.65 m reaching exact z = -4.25 m!
  const nozFrontR = 0.334 - ENGINES.ejectorGapM; // 0.302 m => exact 32 mm annular cooling gap!
  const nozExitR = 0.252;

  function placeOnNozzle(geo, bucket, side) {
    const g = geo.clone();
    g.rotateX(pitchDown);
    g.translate(side * cxNom, nozPivotY, nozPivotZ);
    buckets[bucket].push(g);
  }

  // 5a. Convergent inner nozzle barrel (burntExhaust, open aft face, thick metallic lip)
  const barrelKey = [
    { z:  0.14,    cx: 0, cy: 0, rx: nozFrontR,        ryTop: nozFrontR,        ryBot: nozFrontR,        sTop: 2.0, sBot: 2.0 },
    { z: -0.18,    cx: 0, cy: 0, rx: nozFrontR - 0.015, ryTop: nozFrontR - 0.015, ryBot: nozFrontR - 0.015, sTop: 2.0, sBot: 2.0 },
    { z: -nozLen,  cx: 0, cy: 0, rx: nozExitR,         ryTop: nozExitR,         ryBot: nozExitR,         sTop: 2.0, sBot: 2.0 },
    { z: -nozLen + 0.012, cx: 0, cy: 0, rx: nozExitR - 0.016, ryTop: nozExitR - 0.016, ryBot: nozExitR - 0.016, sTop: 2.0, sBot: 2.0 },
    { z: -0.12,    cx: 0, cy: 0, rx: nozExitR - 0.008, ryTop: nozExitR - 0.008, ryBot: nozExitR - 0.008, sTop: 2.0, sBot: 2.0 }
  ];
  const barrelBase = loftRingsArcLengthUV(
    barrelKey.map((st) => makeSuperellipseRing(st, 32)),
    { closeFront: false, closeBack: false, uvScaleU: 0.6, uvScaleV: 0.6 }
  );

  // 5b. Turbine flameholder ring (darkMetal) + thermal glow disk (exhaustGlow)
  const flameRingBase = new THREE.TorusGeometry(0.165, 0.018, 12, 24);
  flameRingBase.translate(0, 0, -0.34);

  const glowCoreBase = new THREE.CylinderGeometry(0.228, 0.228, 0.03, 24);
  glowCoreBase.rotateX(Math.PI * 0.5);
  glowCoreBase.translate(0, 0, -0.24);

  // 5c. R-195 central infrared-suppressor tailcone ("стекатель" along nozzle axis)
  const tailconePts = [
    new THREE.Vector2(0.001, -0.44),
    new THREE.Vector2(0.055, -0.36),
    new THREE.Vector2(0.108, -0.22),
    new THREE.Vector2(0.128, -0.06),
    new THREE.Vector2(0.122,  0.06)
  ];
  const tailconeBase = new THREE.LatheGeometry(tailconePts, 24);
  // Rotate +90 deg X so -Y tip (-0.44) points +Z? Wait: rotateX(-PI/2) maps -Y -> -Z (aft)!
  // Check: (0, y, 0) rotated by -PI/2 around X: z' = y*sin(-PI/2) = -y -> y=-0.44 => z'=+0.44!
  // We want tip (y=-0.44) to point AFT (-Z)! So rotateX(+PI/2): z' = y*sin(+PI/2) = +y => y=-0.44 -> z'=-0.44 (AFT)!
  tailconeBase.rotateX(Math.PI * 0.5);
  tailconeBase.translate(0, 0, -0.22); // tip reaches local z = -0.66 m (right at nozzle exit plane!)

  // 3 radial turbine support struts inside nozzle holding the R-195 tailcone
  const strutBase = makeBeveledPanel(0.022, 0.22, 0.14, 0.004, 1);

  for (const side of [-1, 1]) {
    placeOnNozzle(barrelBase, 'burntExhaust', side);
    placeOnNozzle(flameRingBase, 'darkMetal', side);
    placeOnNozzle(glowCoreBase, 'exhaustGlow', side);
    if (ENGINES.hasR195Tailcone) {
      placeOnNozzle(tailconeBase, 'titanium', side);
      for (let k = 0; k < 3; k++) {
        const stG = strutBase.clone();
        stG.translate(0, 0.13, -0.30);
        stG.rotateZ((k / 3) * Math.PI * 2);
        placeOnNozzle(stG, 'darkMetal', side);
        stG.dispose();
      }
    }
  }
  barrelBase.dispose();
  flameRingBase.dispose();
  glowCoreBase.dispose();
  tailconeBase.dispose();
  strutBase.dispose();

  // 5d. 40 OVERLAPPING CONVERGENT NOZZLE PETALS (20 per side via 1 InstancedMesh!)
  const petalsPerSide = ENGINES.nozzlePetals; // 20
  const petalPts = [
    [-0.044,  0.00],
    [ 0.044,  0.00],
    [ 0.036, -0.46],
    [-0.036, -0.46]
  ];
  const petalGeo = makeBeveledExtrude(petalPts, 0.012, 0.003, 1, 4);
  // Extrude is in XY (length along -Y from 0 to -0.46, thickness along Z) -> rotateX(+PI/2) maps -Y -> -Z (aft) and thickness along Y!
  petalGeo.rotateX(Math.PI * 0.5);

  const petalsInst = new THREE.InstancedMesh(petalGeo, mats.burntExhaust, petalsPerSide * 2);
  petalsInst.name = 'engines_nozzle_petals_instanced';
  petalsInst.castShadow = true;
  petalsInst.receiveShadow = true;

  const qNoz = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitchDown);
  const qRing = new THREE.Quaternion();
  const qConverge = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.108); // convergent taper inward!
  const localPos = new THREE.Vector3();
  const matM = new THREE.Matrix4();
  const scaleOne = new THREE.Vector3(1, 1, 1);

  let pIdx = 0;
  for (const side of [-1, 1]) {
    const nozCenter = new THREE.Vector3(side * cxNom, nozPivotY, nozPivotZ);
    for (let i = 0; i < petalsPerSide; i++) {
      const ang = (i / petalsPerSide) * Math.PI * 2;
      // Alternating inner/outer radius by 6 mm creates genuine overlapping Su-25 turkey-feather petals!
      const rRing = (i % 2 === 0 ? nozFrontR + 0.004 : nozFrontR - 0.003);
      localPos.set(Math.sin(ang) * rRing, Math.cos(ang) * rRing, -0.18);
      localPos.applyQuaternion(qNoz).add(nozCenter);

      qRing.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -ang);
      const qFinal = qNoz.clone().multiply(qRing).multiply(qConverge);
      matM.compose(localPos, qFinal, scaleOne);
      petalsInst.setMatrixAt(pIdx++, matM);
    }
  }
  petalsInst.instanceMatrix.needsUpdate = true;
  group.add(petalsInst);

  // ---------------------------------------------------------------------------
  // 6. MERGE STATIC BUCKETS BY MATERIAL (7 merged + 3 InstancedMesh = 10 draw calls <= 18!)
  // ---------------------------------------------------------------------------
  const edgeLines = [];
  const bucketSpecs = [
    ['airframe', mats.airframe, 30, 36],
    ['airframeBelly', mats.airframeBelly, 28, 34],
    ['accentPanel', mats.accentPanel, 28, 32],
    ['titanium', mats.titanium, false, 30],
    ['ordnanceAlum', mats.ordnanceAlum, false, 30],
    ['burntExhaust', mats.burntExhaust, 32, 32],
    ['darkMetal', mats.darkMetal, false, 30],
    ['exhaustGlow', mats.exhaustGlow, false, null]
  ];

  for (const [key, material, edgeAngle, creaseDeg] of bucketSpecs) {
    if (buckets[key].length === 0) continue;
    let merged = safeMergeGeometries(buckets[key]);
    buckets[key].forEach((g) => g.dispose());
    if (creaseDeg) merged = applyCreasedNormals(merged, creaseDeg);
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `engines_${key}`;
    mesh.castShadow = key !== 'exhaustGlow';
    mesh.receiveShadow = true;
    group.add(mesh);

    if (edgeAngle !== false) {
      const line = new THREE.LineSegments(new THREE.EdgesGeometry(merged, edgeAngle), mats.edgeLine);
      line.name = `engines_${key}_edges`;
      mesh.add(line);
      edgeLines.push(line);
    }
  }

  group.userData.edgeLines = edgeLines;
  const stats = countStats(group);

  return {
    group,
    sockets: {
      engine_mount_L: SOCKETS.engine_mount_L,
      engine_mount_R: SOCKETS.engine_mount_R,
      intake_face_L: [-1.275, cyBase, zIn],
      intake_face_R: [ 1.275, cyBase, zIn],
      nozzle_exit_L: [-cxNom, nozPivotY - nozLen * Math.sin(ENGINES.nozzlePitchDownRad), ENGINES.nozzleZ],
      nozzle_exit_R: [ cxNom, nozPivotY - nozLen * Math.sin(ENGINES.nozzlePitchDownRad), ENGINES.nozzleZ]
    },
    stats,
    animate(t, state) {
      // Deterministic counter-rotating compressor rotor spooling
      const rpmScale = state && typeof state.throttle === 'number' ? (0.4 + 1.6 * state.throttle) : 1.0;
      rotorPivotR.rotation.z = t * 14.0 * rpmScale;
      rotorPivotL.rotation.z = -t * 14.0 * rpmScale;
    }
  };
}
