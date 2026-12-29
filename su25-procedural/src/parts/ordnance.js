// =============================================================================
// src/parts/ordnance.js — Sukhoi Su-25 / Su-25SM True-Scale 10-Station Ordnance
// Exact Real-World Dimensions (from ctx.datums.ORDNANCE_SPECS):
//   - 2x PTB-800 drop tanks (3.62 m x Ø0.54 m, 0.68 m canted tail stabilizers)
//   - 2x FAB-500 M-62 bombs (2.450 m x Ø0.400 m, nose ballistic ring, fuze spinner, 0.511 m box tail)
//   - 2x B-8M1 rocket pods (2.760 m x Ø0.520 m, hollowed front/aft cones, 40 instanced 80 mm
//     recessed launch tubes [1+6+13=20/pod] + 40 instanced S-8 rocket nose tips)
//   - 2x FAB-250 M-62 bombs (1.924 m x Ø0.300 m, nose ballistic ring, fuze spinner, 0.370 m box tail)
//   - 2x R-60M AAMs (2.138 m x Ø0.120 m, IR seeker dome, 4 destabilizers, 4 canards,
//     4 delta fins spanning 0.390 m exact with tip rollerons)
// QA_BUDGET: tris=21780 meshes=9
// =============================================================================
import * as THREE from 'three';
import {
  makeBeveledExtrude,
  makeBeveledPanel,
  safeMergeGeometries,
  applyCreasedNormals,
  countStats
} from '../core/math_loft.js';

// Helper: build lathe geometry along +Z from ascending-Z [radius, z] pairs (guaranteed outward normals!)
function buildAxialLathe(rzPairs, segs = 24) {
  const pts = rzPairs.map(([r, z]) => new THREE.Vector2(r, z));
  const geo = new THREE.LatheGeometry(pts, segs);
  geo.rotateX(Math.PI * 0.5); // maps +Y -> +Z (forward) while preserving ascending-Y outward normals!
  return geo;
}

export function buildOrdnance(ctx) {
  const { datums, mats } = ctx;
  const { ORDNANCE_SPECS, PYLON_STATIONS, SOCKETS } = datums;

  const group = new THREE.Group();
  group.name = 'part_ordnance';

  const buckets = {
    airframeBelly: [],
    ordnanceOlive: [],
    ordnanceAlum: [],
    ordnanceWhite: [],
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

  const b8TubeTransforms = [];
  const s8TipTransforms = [];

  // ---------------------------------------------------------------------------
  // 1. PTB-800 EXTERNAL DROP TANK BUILDER (3.62 m x Ø0.54 m, fin span 0.68 m)
  // ---------------------------------------------------------------------------
  function addPTB800(cx, cy, cz, rackY) {
    const sp = ORDNANCE_SPECS.PTB800;
    const R = sp.diameter * 0.5; // 0.27 m
    const hL = sp.length * 0.5;  // 1.81 m

    const bodyGeo = buildAxialLathe([
      [0.002, -hL],
      [0.088, -hL + 0.24],
      [0.188, -hL + 0.62],
      [0.256, -hL + 1.05],
      [R,     -0.38],
      [R,      0.48],
      [0.252,  hL - 0.92],
      [0.180,  hL - 0.52],
      [0.082,  hL - 0.20],
      [0.002,  hL]
    ], 28);
    place(bodyGeo, 'airframeBelly', [cx, cy, cz]);
    bodyGeo.dispose();

    // Two welded circumferential tank structural bands + refueling cap + nose pressure probe
    const bandGeo = new THREE.TorusGeometry(R + 0.004, 0.007, 8, 26);
    place(bandGeo, 'titanium', [cx, cy, cz + 0.46]);
    place(bandGeo, 'titanium', [cx, cy, cz - 0.42]);
    bandGeo.dispose();

    const fillCap = new THREE.CylinderGeometry(0.036, 0.042, 0.018, 20);
    place(fillCap, 'titanium', [cx, cy + R + 0.005, cz + 0.58]);
    fillCap.dispose();

    // Twin horizontal tail stabilizing fins (span 0.68 m exact!) with small tip endplates
    const finHalf = sp.finSpan * 0.5; // 0.34 m
    const finPts = [
      [0.00, 0.00],
      [0.54, 0.00],
      [0.44, finHalf],
      [0.14, finHalf]
    ];
    const finGeo = makeBeveledExtrude(finPts, 0.014, 0.003, 1, 4);
    // Orient fin horizontally (chord along -Z, span along +/-X):
    // rotateY(+PI/2) puts +X -> -Z, +Y -> +Y; then rotateZ(-PI/2) puts +Y -> +X!
    finGeo.rotateY(Math.PI * 0.5);
    finGeo.rotateZ(-Math.PI * 0.5);
    place(finGeo, 'airframeBelly', [cx, cy, cz - hL + 0.72], [0, 0, -0.06]);
    finGeo.rotateZ(Math.PI);
    place(finGeo, 'airframeBelly', [cx, cy, cz - hL + 0.72], [0, 0,  0.06]);
    finGeo.dispose();

    // Suspension lug bridge up to pylon rackBottom
    const lugH = Math.max(0.04, rackY - (cy + R) + 0.03);
    const lugGeo = makeBeveledPanel(0.042, lugH, 0.065, 0.005, 1);
    place(lugGeo, 'titanium', [cx, cy + R + lugH * 0.42, cz + 0.125]);
    place(lugGeo, 'titanium', [cx, cy + R + lugH * 0.42, cz - 0.125]);
    lugGeo.dispose();
  }

  // ---------------------------------------------------------------------------
  // 2. FAB-500 M-62 & FAB-250 M-62 BOMB BUILDER (exact mm specs + fuze spinner + box fins!)
  // ---------------------------------------------------------------------------
  function addFAB(cx, cy, cz, rackY, spec) {
    const R = spec.diameter * 0.5;
    const hL = spec.length * 0.5;
    const boxR = spec.finSpan * 0.5;

    // Classic Soviet M-62 low-drag bomb casing (LatheGeometry ascending Z)
    const casingGeo = buildAxialLathe([
      [0.002,  -hL],
      [R * 0.34, -hL + 0.06],
      [R * 0.58, -hL + spec.length * 0.24],
      [R * 0.94, -hL + spec.length * 0.40],
      [R,        -hL + spec.length * 0.50],
      [R,         hL - spec.length * 0.26],
      [R * 0.74,  hL - spec.length * 0.10],
      [R * 0.38,  hL - 0.03],
      [R * 0.24,  hL - 0.005],
      [0.002,     hL]
    ], 26);
    place(casingGeo, 'ordnanceOlive', [cx, cy, cz]);
    casingGeo.dispose();

    // Signature Russian welded ballistic nose drag ring near nose!
    const dragRing = new THREE.TorusGeometry(R * 0.74, R * 0.052, 8, 22);
    place(dragRing, 'ordnanceOlive', [cx, cy, cz + hL - spec.length * 0.105]);
    dragRing.dispose();

    // Nose AVU-ET fuze cup + 4-blade arming vane spinner (крыльчатка взрывателя!)
    const fuzeCup = new THREE.CylinderGeometry(R * 0.16, R * 0.22, 0.045, 20);
    fuzeCup.rotateX(Math.PI * 0.5);
    place(fuzeCup, 'titanium', [cx, cy, cz + hL + 0.015]);
    fuzeCup.dispose();

    const vW = R * 0.13;
    const vaneGeo = makeBeveledExtrude([[-vW, -0.003], [vW, -0.003], [vW, 0.003], [-vW, 0.003]], 0.022, 0.001, 1, 4);
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2;
      place(
        vaneGeo,
        'titanium',
        [cx + Math.cos(ang) * R * 0.16, cy + Math.sin(ang) * R * 0.16, cz + hL + 0.036],
        [0.32, 0, ang]
      );
    }
    vaneGeo.dispose();

    // 4 cruciform rear stabilizer fins + open-ended cylindrical box-ring stabilizer (exact finSpan!)
    const finLen = spec.length * 0.24;
    const finPts = [
      [0.00, R * 0.34],
      [finLen, R * 0.34],
      [finLen, boxR - 0.008],
      [finLen * 0.32, boxR - 0.008]
    ];
    const finGeo = makeBeveledExtrude(finPts, 0.010, 0.002, 1, 4);
    finGeo.rotateY(Math.PI * 0.5);
    for (let k = 0; k < 4; k++) {
      place(finGeo, 'ordnanceOlive', [cx, cy, cz - hL + finLen + 0.01], [0, 0, (k / 4) * Math.PI * 2 + Math.PI * 0.25]);
    }
    finGeo.dispose();

    // Watertight thick-walled box-tail stabilizer hoop (exact outer diameter = spec.finSpan!)
    const hoopLen = spec.length * 0.12;
    const hoopZ0 = -hL + 0.015;
    const hoopZ1 = hoopZ0 + hoopLen;
    const hoopGeo = buildAxialLathe([
      [boxR - 0.010, hoopZ0],
      [boxR,         hoopZ0],
      [boxR,         hoopZ1],
      [boxR - 0.010, hoopZ1],
      [boxR - 0.010, hoopZ0]
    ], 24);
    place(hoopGeo, 'ordnanceOlive', [cx, cy, cz]);
    hoopGeo.dispose();

    // Suspension lug bridge up to pylon rackBottom
    const lugH = Math.max(0.04, rackY - (cy + R) + 0.03);
    const lugGeo = makeBeveledPanel(0.036, lugH, 0.056, 0.004, 1);
    place(lugGeo, 'titanium', [cx, cy + R + lugH * 0.42, cz + 0.125]);
    place(lugGeo, 'titanium', [cx, cy + R + lugH * 0.42, cz - 0.125]);
    lugGeo.dispose();
  }

  // ---------------------------------------------------------------------------
  // 3. B-8M1 20-TUBE 80 mm ROCKET POD BUILDER (2.760 m x Ø0.520 m, 20 recessed tubes!)
  // ---------------------------------------------------------------------------
  function addB8M1(cx, cy, cz, rackY) {
    const sp = ORDNANCE_SPECS.B8M1;
    const R = sp.diameter * 0.5; // 0.260 m exact!
    const hL = sp.length * 0.5;  // 1.380 m exact!

    // Continuous thick-walled hollowed pod casing (aft exhaust recess -> outer shell -> front launcher recess!)
    const podGeo = buildAxialLathe([
      [0.160, -hL + 0.36], // inner aft exhaust backing
      [0.178, -hL + 0.01], // inner aft rim
      [0.194, -hL],        // outer aft rim
      [R,     -hL + 0.46], // rear tapered cone -> full cylindrical body
      [R,      hL - 0.56], // cylindrical pod body
      [0.236,  hL - 0.16], // tapered aerodynamic nose cone
      [0.214,  hL],        // outer front launcher lip
      [0.200,  hL - 0.008],// inner front lip
      [0.220,  hL - 0.52]  // deep recessed front launcher cavity wall!
    ], 30);
    place(podGeo, 'ordnanceAlum', [cx, cy, cz]);
    podGeo.dispose();

    // Recessed dark front tube-sheet bulkhead & aft blast chamber bulkhead
    const frontSheet = new THREE.CylinderGeometry(0.222, 0.222, 0.04, 24);
    frontSheet.rotateX(Math.PI * 0.5);
    place(frontSheet, 'darkMetal', [cx, cy, cz + hL - 0.52]);
    frontSheet.dispose();

    const aftSheet = new THREE.CylinderGeometry(0.162, 0.162, 0.04, 24);
    aftSheet.rotateX(Math.PI * 0.5);
    place(aftSheet, 'darkMetal', [cx, cy, cz - hL + 0.35]);
    aftSheet.dispose();

    // Titanium structural clamping bands & nose flange collar
    const clampRing = new THREE.TorusGeometry(R + 0.005, 0.008, 8, 26);
    place(clampRing, 'titanium', [cx, cy, cz + 0.45]);
    place(clampRing, 'titanium', [cx, cy, cz - 0.45]);
    clampRing.dispose();

    const lugH = Math.max(0.04, rackY - (cy + R) + 0.03);
    const lugGeo = makeBeveledPanel(0.040, lugH, 0.062, 0.005, 1);
    place(lugGeo, 'titanium', [cx, cy + R + lugH * 0.42, cz + 0.125]);
    place(lugGeo, 'titanium', [cx, cy + R + lugH * 0.42, cz - 0.125]);
    lugGeo.dispose();

    // Authentic 1 + 6 + 13 = 20 concentric 80 mm rocket launch tubes (mathematically non-overlapping!)
    const tubeOffsets = [[0, 0]];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      tubeOffsets.push([Math.cos(a) * 0.086, Math.sin(a) * 0.086]);
    }
    for (let i = 0; i < 13; i++) {
      const a = (i / 13) * Math.PI * 2 + 0.12;
      tubeOffsets.push([Math.cos(a) * 0.172, Math.sin(a) * 0.172]);
    }

    for (const [ox, oy] of tubeOffsets) {
      b8TubeTransforms.push([cx + ox, cy + oy, cz + hL - 0.30]);
      s8TipTransforms.push([cx + ox, cy + oy, cz + hL - 0.17]);
    }
  }

  // ---------------------------------------------------------------------------
  // 4. R-60M (AA-8 APHID) AIR-TO-AIR MISSILE BUILDER (2.138 m x Ø0.120 m, 0.390 m span!)
  // ---------------------------------------------------------------------------
  function addR60M(cx, cy, cz, rackY) {
    const sp = ORDNANCE_SPECS.R60M;
    const R = sp.diameter * 0.5; // 0.060 m exact!
    const hL = sp.length * 0.5;  // 1.069 m exact!

    // Slender white missile fuselage
    const bodyGeo = buildAxialLathe([
      [0.038, -hL],
      [R,     -hL + 0.09],
      [R,      hL - 0.24],
      [0.044,  hL - 0.055]
    ], 22);
    place(bodyGeo, 'ordnanceWhite', [cx, cy, cz]);
    bodyGeo.dispose();

    // Hemispherical glass/optical IR seeker dome at nose tip (+1.069 m)
    const seeker = new THREE.SphereGeometry(0.044, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.52);
    seeker.rotateX(Math.PI * 0.5);
    place(seeker, 'klenOptic', [cx, cy, cz + hL - 0.055]);
    seeker.dispose();

    // Rear solid-rocket exhaust nozzle cone
    const nozzle = new THREE.CylinderGeometry(0.038, 0.046, 0.065, 20);
    nozzle.rotateX(Math.PI * 0.5);
    place(nozzle, 'darkMetal', [cx, cy, cz - hL - 0.015]);
    nozzle.dispose();

    // 4 tiny forward nose destabilizers + 4 forward rectangular steering canards
    const destabPts = [
      [0.00, R * 0.72],
      [0.08, R * 0.72],
      [0.08, R + 0.032],
      [0.03, R + 0.032]
    ];
    const destabGeo = makeBeveledExtrude(destabPts, 0.005, 0.001, 1, 4);
    destabGeo.rotateY(Math.PI * 0.5);

    const canardPts = [
      [0.00, R * 0.85],
      [0.14, R * 0.85],
      [0.13, R + 0.072],
      [0.04, R + 0.072]
    ];
    const canardGeo = makeBeveledExtrude(canardPts, 0.006, 0.0015, 1, 4);
    canardGeo.rotateY(Math.PI * 0.5);

    // 4 large swept aft delta fins spanning EXACT 0.390 m tip-to-tip (halfSpan = 0.195 m!)
    const finHalf = sp.finSpan * 0.5; // 0.195 m exact!
    const deltaPts = [
      [0.00, R * 0.88],
      [0.44, R * 0.88],
      [0.44, finHalf],
      [0.34, finHalf]
    ];
    const deltaGeo = makeBeveledExtrude(deltaPts, 0.008, 0.002, 1, 4);
    deltaGeo.rotateY(Math.PI * 0.5);

    const rolleronGeo = makeBeveledExtrude([[-0.007, -0.007], [0.007, -0.007], [0.007, 0.007], [-0.007, 0.007]], 0.075, 0.002, 1, 4);

    for (let k = 0; k < 4; k++) {
      const rotZ = (k / 4) * Math.PI * 2 + Math.PI * 0.25;
      place(destabGeo, 'titanium', [cx, cy, cz + hL - 0.14], [0, 0, rotZ]);
      place(canardGeo, 'ordnanceWhite', [cx, cy, cz + hL - 0.36], [0, 0, rotZ]);
      place(deltaGeo, 'ordnanceWhite', [cx, cy, cz - hL + 0.52], [0, 0, rotZ]);
      // Tip rolleron stabilizers on aft delta fins!
      const rx = Math.cos(rotZ + Math.PI * 0.5) * (finHalf - 0.006);
      const ry = Math.sin(rotZ + Math.PI * 0.5) * (finHalf - 0.006);
      place(rolleronGeo, 'titanium', [cx + rx, cy + ry, cz - hL + 0.14], [0, 0, rotZ]);
    }
    destabGeo.dispose();
    canardGeo.dispose();
    deltaGeo.dispose();
    rolleronGeo.dispose();

    // Dorsal APU-60 launch-rail shoes clamping cleanly into station 5 rail
    const shoeH = Math.max(0.03, rackY - (cy + R) + 0.015);
    const sH2 = shoeH * 0.5;
    const shoeGeo = makeBeveledExtrude([[-0.016, -sH2], [0.016, -sH2], [0.016, sH2], [-0.016, sH2]], 0.055, 0.003, 1, 4);
    place(shoeGeo, 'titanium', [cx, cy + R + shoeH * 0.45, cz + 0.34]);
    place(shoeGeo, 'titanium', [cx, cy + R + shoeH * 0.45, cz - 0.34]);
    shoeGeo.dispose();
  }

  // ---------------------------------------------------------------------------
  // 5. POPULATE ALL 10 UNDERWING STATIONS STRICTLY FROM PYLON_STATIONS DATUMS!
  // ---------------------------------------------------------------------------
  for (const ps of PYLON_STATIONS) {
    const [sx, sy, sz] = ps.storeCenter;
    const rackY = ps.rackBottom[1];
    if (ps.store === 'PTB800') addPTB800(sx, sy, sz, rackY);
    else if (ps.store === 'FAB500_M62') addFAB(sx, sy, sz, rackY, ORDNANCE_SPECS.FAB500_M62);
    else if (ps.store === 'B8M1') addB8M1(sx, sy, sz, rackY);
    else if (ps.store === 'FAB250_M62') addFAB(sx, sy, sz, rackY, ORDNANCE_SPECS.FAB250_M62);
    else if (ps.store === 'R60M') addR60M(sx, sy, sz, rackY);
  }

  // ---------------------------------------------------------------------------
  // 6. INSTANCED B-8M1 LAUNCH TUBES (40 thick-walled 4mm) & CLOSED S-8 WARHEAD TIPS (40)
  // ---------------------------------------------------------------------------
  // Watertight thick-walled tube: outer barrel + beveled 4 mm front rim + inner dark wall (zero crescent see-through!)
  const tubeGeo = buildAxialLathe([
    [0.038, -0.230],
    [0.038,  0.226],
    [0.036,  0.230],
    [0.034,  0.226],
    [0.034, -0.230]
  ], 12);
  const tubesInst = new THREE.InstancedMesh(tubeGeo, mats.darkMetal, b8TubeTransforms.length);
  tubesInst.name = 'ordnance_b8m1_tubes_instanced';

  // Closed ogive S-8 rocket warhead with solid blunt fuze cap (zero open hole at tip!)
  const s8TipGeo = buildAxialLathe([
    [0.033, -0.070],
    [0.022,  0.006],
    [0.008,  0.064],
    [0.000,  0.070]
  ], 12);
  const tipsInst = new THREE.InstancedMesh(s8TipGeo, mats.ordnanceAlum, s8TipTransforms.length);
  tipsInst.name = 'ordnance_s8_tips_instanced';

  const dummy = new THREE.Object3D();
  for (let i = 0; i < b8TubeTransforms.length; i++) {
    const p = b8TubeTransforms[i];
    dummy.position.set(p[0], p[1], p[2]);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    tubesInst.setMatrixAt(i, dummy.matrix);
  }
  tubesInst.instanceMatrix.needsUpdate = true;
  group.add(tubesInst);

  for (let i = 0; i < s8TipTransforms.length; i++) {
    const p = s8TipTransforms[i];
    dummy.position.set(p[0], p[1], p[2]);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    tipsInst.setMatrixAt(i, dummy.matrix);
  }
  tipsInst.instanceMatrix.needsUpdate = true;
  group.add(tipsInst);

  // ---------------------------------------------------------------------------
  // 7. MERGE STATIC BUCKETS BY MATERIAL (7 merged + 2 InstancedMesh = 9 draw calls <= 16!)
  // ---------------------------------------------------------------------------
  const edgeLines = [];
  const bucketSpecs = [
    ['airframeBelly', mats.airframeBelly, 30, 36],
    ['ordnanceOlive', mats.ordnanceOlive, 30, 34],
    ['ordnanceAlum', mats.ordnanceAlum, 30, 34],
    ['ordnanceWhite', mats.ordnanceWhite, 28, 32],
    ['titanium', mats.titanium, false, 30],
    ['darkMetal', mats.darkMetal, false, 30],
    ['klenOptic', mats.klenOptic, false, null]
  ];

  for (const [key, material, edgeAngle, creaseDeg] of bucketSpecs) {
    if (buckets[key].length === 0) continue;
    let merged = safeMergeGeometries(buckets[key]);
    buckets[key].forEach((g) => g.dispose());
    if (creaseDeg) merged = applyCreasedNormals(merged, creaseDeg);
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `ordnance_${key}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    if (edgeAngle !== false) {
      const line = new THREE.LineSegments(new THREE.EdgesGeometry(merged, edgeAngle), mats.edgeLine);
      line.name = `ordnance_${key}_edges`;
      mesh.add(line);
      edgeLines.push(line);
    }
  }

  group.userData.edgeLines = edgeLines;
  const stats = countStats(group);

  return {
    group,
    sockets: {
      pylons: SOCKETS.pylons,
      b8m1_tubes: b8TubeTransforms.length,
      loadout: PYLON_STATIONS.map((p) => `${p.id}:${p.store}`)
    },
    stats,
    animate(_t, _state) {
      // Underwing stores follow assembly explode vectors in src/assembly.js
    }
  };
}
