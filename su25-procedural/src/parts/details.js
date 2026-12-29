// =============================================================================
// src/parts/details.js — Sukhoi Su-25 / Su-25SM Avionics, Sensors & Micro-Details
// Features:
//   - Asymmetric nose pitot booms: Starboard PVD-18G-3M (reaches z = +8.10 m exact => 15.53 m LOA!)
//     with 4 cruciform AoA/sideslip vanes + Port PVD-7 (1.16 m shorter boom)
//   - Twin DUA-3 angle-of-attack sensor vanes on nose cheeks
//   - 8x ASO-2V chaff/flare dispenser cassettes (4 dorsal tailboom + 4 rear nacelles)
//     housing 256 individual 3D cartridge cells (8 x 32) via THREE.InstancedMesh!
//   - 4x SPO-15 "Bereza" RWR dielectric fairings (2 nose cheeks + 2 aft vertical fin)
//   - 6x SO-69 / RSBN-6S / UHF swept blade antennas + triple ventral IFF rod array
//   - Exterior gear-bay door hinge straps, dorsal/ventral anti-collision strobe beacons
//   - 16x trailing-edge static discharge wicks (стекатели статики) via THREE.InstancedMesh
// QA_BUDGET: tris=12928 meshes=7
// =============================================================================
import * as THREE from 'three';
import {
  makeBeveledExtrude,
  makeBeveledPanel,
  safeMergeGeometries,
  applyCreasedNormals,
  countStats
} from '../core/math_loft.js';

export function buildDetails(ctx) {
  const { datums, mats } = ctx;
  const {
    WING,
    TAIL,
    FUSELAGE_FEATURES,
    DETAIL_SOCKETS,
    SOCKETS,
    wingY,
    wingTeZ
  } = datums;

  const group = new THREE.Group();
  group.name = 'part_details';

  const buckets = {
    accentPanel: [],
    dielectricGreen: [],
    titanium: [],
    darkMetal: [],
    navRed: []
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
  // 1. ASYMMETRIC NOSE PITOT BOOMS: PVD-18G-3M (STARBOARD) & PVD-7 (PORT)
  //    Starboard tip reaches EXACT z = 6.56 + 1.54 = +8.10 m (15.53 m overall length!)
  // ---------------------------------------------------------------------------
  function addPitotBoom(spec, hasVanes) {
    const [px, py, pz] = spec.pos;
    const L = spec.length;

    // Aerodynamic root mounting flange & tapered boom base
    const baseCone = new THREE.CylinderGeometry(0.018, 0.036, 0.24, 20);
    baseCone.rotateX(Math.PI * 0.5);
    place(baseCone, 'accentPanel', [px, py, pz + 0.10]);
    baseCone.dispose();

    // Main stepped titanium pitot tube
    const mainLen = L * 0.68;
    const mainTube = new THREE.CylinderGeometry(0.010, 0.017, mainLen, 20);
    mainTube.rotateX(Math.PI * 0.5);
    place(mainTube, 'titanium', [px, py, pz + 0.20 + mainLen * 0.5]);
    mainTube.dispose();

    // Fine forward pitot sensor needle reaching exact tip pz + L!
    const needleLen = L - (0.20 + mainLen);
    const needle = new THREE.CylinderGeometry(0.003, 0.009, needleLen, 20);
    needle.rotateX(Math.PI * 0.5);
    place(needle, 'titanium', [px, py, pz + 0.20 + mainLen + needleLen * 0.5]);
    needle.dispose();

    // Static pressure collar ring
    const collar = new THREE.CylinderGeometry(0.015, 0.015, 0.035, 20);
    collar.rotateX(Math.PI * 0.5);
    place(collar, 'darkMetal', [px, py, pz + L * 0.62]);
    collar.dispose();

    // PVD-18G-3M iconic 4 cruciform AoA / sideslip aerodynamic vane blades!
    if (hasVanes) {
      const vanePts = [
        [0.00, 0.010],
        [0.085, 0.010],
        [0.072, 0.068],
        [0.025, 0.068]
      ];
      const vaneGeo = makeBeveledExtrude(vanePts, 0.004, 0.001, 1, 4);
      vaneGeo.rotateY(Math.PI * 0.5);
      for (let k = 0; k < 4; k++) {
        place(vaneGeo, 'titanium', [px, py, pz + L * 0.72], [0, 0, (k / 4) * Math.PI * 2]);
      }
      vaneGeo.dispose();
    }
  }

  addPitotBoom(DETAIL_SOCKETS.pitotStarboard, true); // PVD-18G-3M -> z = +8.10 m!
  addPitotBoom(DETAIL_SOCKETS.pitotPort, false);     // PVD-7 -> z = +7.74 m!

  // ---------------------------------------------------------------------------
  // 2. TWIN DUA-3 ANGLE-OF-ATTACK SENSOR VANES (Датчики ДУА-3)
  // ---------------------------------------------------------------------------
  const duaVanePts = [
    [0.00, 0.00],
    [0.095, 0.012],
    [0.085, 0.048],
    [0.015, 0.036]
  ];
  const duaVaneGeo = makeBeveledExtrude(duaVanePts, 0.008, 0.002, 1, 4);
  duaVaneGeo.rotateY(Math.PI * 0.5);
  duaVaneGeo.rotateZ(-Math.PI * 0.5); // protrudes laterally outward along +X

  for (const dua of [DETAIL_SOCKETS.duaPort, DETAIL_SOCKETS.duaStarboard]) {
    const [dx, dy, dz] = dua.pos;
    const s = dua.side;
    const flange = new THREE.CylinderGeometry(0.036, 0.042, 0.018, 20);
    flange.rotateZ(Math.PI * 0.5);
    place(flange, 'accentPanel', [dx, dy, dz]);
    flange.dispose();

    const shaft = new THREE.CylinderGeometry(0.008, 0.008, 0.055, 20);
    shaft.rotateZ(Math.PI * 0.5);
    place(shaft, 'titanium', [dx + s * 0.028, dy, dz]);
    shaft.dispose();

    place(duaVaneGeo, 'titanium', [dx + s * 0.025, dy, dz], [0, 0, s > 0 ? 0 : Math.PI]);
  }
  duaVaneGeo.dispose();

  // ---------------------------------------------------------------------------
  // 3. 8x ASO-2V CHAFF/FLARE CASSETTES (8 x 32 = 256 INSTANCED CELLS!)
  //    Seated on EXACT tailboom & rear-nacelle surface points + outward surface normal roll,
  //    with deep base skirt embedded 18 mm into curved airframe so ZERO corners float!
  // ---------------------------------------------------------------------------
  const asoSurfaceMounts = [
    // 4 dorsal tailboom cassettes (exact normal roll +/-32.4..33.0 deg!)
    { pos: [-0.401, 0.685, -2.75], rot: [0.04, 0.0,  0.566] },
    { pos: [ 0.401, 0.685, -2.75], rot: [0.04, 0.0, -0.566] },
    { pos: [-0.367, 0.650, -3.38], rot: [0.04, 0.0,  0.577] },
    { pos: [ 0.367, 0.650, -3.38], rot: [0.04, 0.0, -0.577] },
    // 4 rear engine nacelle shoulder cassettes (exact normal roll +/-11.5..12.1 deg!)
    { pos: [-1.286, 0.350, -2.55], rot: [0.05, 0.0,  0.201] },
    { pos: [ 1.286, 0.350, -2.55], rot: [0.05, 0.0, -0.201] },
    { pos: [-1.268, 0.306, -3.22], rot: [0.06, 0.0,  0.211] },
    { pos: [ 1.268, 0.306, -3.22], rot: [0.06, 0.0, -0.211] }
  ];

  const asoCellMatrices = [];
  const bankDummy = new THREE.Object3D();
  const cellLocal = new THREE.Vector3();
  const bankMat = new THREE.Matrix4();
  const cellMat = new THREE.Matrix4();
  const cellQuat = new THREE.Quaternion();
  const cellScale = new THREE.Vector3(1, 1, 1);

  for (const bank of asoSurfaceMounts) {
    const [bx, by, bz] = bank.pos;
    const [rx, ry, rz] = bank.rot;

    bankDummy.position.set(bx, by, bz);
    bankDummy.rotation.set(rx, ry, rz, 'XYZ');
    bankDummy.updateMatrix();
    bankMat.copy(bankDummy.matrix);
    cellQuat.setFromEuler(bankDummy.rotation);

    // Deep-skirted cassette fairing (height 0.072 m shifted -0.012 m down along local normal -> penetrates 24 mm into curved skin!)
    const housing = makeBeveledPanel(0.215, 0.072, 0.44, 0.008, 1);
    housing.translate(0, -0.012, 0);
    housing.applyMatrix4(bankMat);
    buckets.accentPanel.push(housing);

    // Dark recessed 4x8 cartridge tray seated flush on top face of cassette housing (local y = +0.022)
    const trayPts = [[-0.092, -0.185], [0.092, -0.185], [0.092, 0.185], [-0.092, 0.185]];
    const tray = makeBeveledExtrude(trayPts, 0.014, 0.003, 1, 4);
    tray.rotateX(Math.PI * 0.5);
    tray.translate(0, 0.023, 0);
    tray.applyMatrix4(bankMat);
    buckets.darkMetal.push(tray);

    // Compute world transforms for all 4 x 8 = 32 individual PPI-26 flare cells in this cassette!
    for (let col = 0; col < 4; col++) {
      for (let row = 0; row < 8; row++) {
        const lx = -0.066 + col * 0.044;
        const lz = -0.154 + row * 0.044;
        cellLocal.set(lx, 0.032, lz).applyMatrix4(bankMat);
        cellMat.compose(cellLocal, cellQuat, cellScale);
        asoCellMatrices.push(cellMat.clone());
      }
    }
  }

  // Single beveled square-packed flare cartridge cell geometry (28 tris x 256 = 7,168 tris, 1 draw call!)
  const cellPts = [
    [-0.014, -0.014],
    [ 0.014, -0.014],
    [ 0.014,  0.014],
    [-0.014,  0.014]
  ];
  const asoCellGeo = makeBeveledExtrude(cellPts, 0.016, 0.003, 1, 4);
  asoCellGeo.rotateX(Math.PI * 0.5); // vertical height along +Y
  const asoInst = new THREE.InstancedMesh(asoCellGeo, mats.titanium, asoCellMatrices.length);
  asoInst.name = 'details_aso2v_cells_instanced';
  for (let i = 0; i < asoCellMatrices.length; i++) {
    asoInst.setMatrixAt(i, asoCellMatrices[i]);
  }
  asoInst.instanceMatrix.needsUpdate = true;
  group.add(asoInst);

  // ---------------------------------------------------------------------------
  // 4. 4x SPO-15 "BEREZA" RWR DIELECTRIC FAIRINGS (2 nose cheeks + 2 aft fin)
  // ---------------------------------------------------------------------------
  for (const node of DETAIL_SOCKETS.spo15Nodes) {
    const [nx, ny, nz] = node.pos;
    if (node.kind === 'nose') {
      const pod = new THREE.SphereGeometry(0.052, 16, 10);
      pod.scale(0.68, 0.85, 2.35);
      place(pod, 'dielectricGreen', [nx, ny, nz], [0, node.dir * 0.14, 0]);
      pod.dispose();

      const collarPts = [[-0.016, -0.044], [0.016, -0.044], [0.016, 0.044], [-0.016, 0.044]];
      const collar = makeBeveledExtrude(collarPts, 0.24, 0.004, 1, 4);
      place(collar, 'accentPanel', [nx - node.dir * 0.012, ny, nz - 0.01], [0, node.dir * 0.14, 0]);
      collar.dispose();
    } else {
      // Aft vertical fin trailing-edge cylindrical RWR receiver pod
      const finPod = new THREE.CylinderGeometry(0.026, 0.032, 0.22, 20);
      finPod.rotateX(Math.PI * 0.5);
      place(finPod, 'dielectricGreen', [nx, ny, nz]);
      finPod.dispose();

      const cap = new THREE.SphereGeometry(0.026, 14, 8);
      place(cap, 'dielectricGreen', [nx, ny, nz - 0.11]);
      cap.dispose();
    }
  }

  // ---------------------------------------------------------------------------
  // 5. 6x COMMUNICATIONS / NAVIGATION BLADE & TRIPLE VENTRAL IFF ANTENNAS
  //    All blade/rod roots embedded 12-18 mm INTO airframe skin — ZERO wide floating plates!
  // ---------------------------------------------------------------------------
  for (const ant of DETAIL_SOCKETS.antennas) {
    const [ax, rawY, az] = ant.pos;
    if (ant.name.startsWith('IFF_ventral')) {
      // Iconic triple "Parol / SRO-2" ventral rod antennas embedded 12 mm into flat belly (-0.812 m)
      const hullY = -0.800;
      const rod = new THREE.CylinderGeometry(0.005, 0.008, ant.h + 0.02, 20);
      place(rod, 'titanium', [ax, hullY - ant.h * 0.45, az], [0.22, 0, 0]);
      rod.dispose();

      const foot = new THREE.CylinderGeometry(0.016, 0.019, 0.024, 20);
      place(foot, 'darkMetal', [ax, hullY - 0.008, az]);
      foot.dispose();
    } else {
      const isVentral = rawY < 0;
      const dirY = isVentral ? -1 : 1;
      // Embed blade root 15-20 mm deep into spine/nose/belly skin so zero gap or floating flange exists!
      let embedY = rawY;
      if (ant.name === 'RSBN_dorsal') embedY = 1.018;       // dorsal spine top at z=0.42 is 1.038 -> embedded 20 mm!
      else if (ant.name === 'SO-69_nose') embedY = 0.185;   // nose upper crown at z=5.68 is 0.200 -> embedded 15 mm!
      else if (ant.name === 'UHF_ventral') embedY = -0.798; // flat belly at z=3.22 is -0.815 -> embedded 17 mm!

      const bladePts = [
        [-ant.len * 0.55, -dirY * 0.025],
        [ ant.len * 0.45, -dirY * 0.025],
        [ ant.len * 0.62,  dirY * ant.h],
        [ ant.len * 0.05,  dirY * ant.h]
      ];
      const blade = makeBeveledExtrude(bladePts, 0.022, 0.005, 1, 4);
      blade.rotateY(Math.PI * 0.5);
      place(blade, ant.name === 'RSBN_dorsal' ? 'dielectricGreen' : 'accentPanel', [ax, embedY, az]);
      blade.dispose();

      // Slim narrow root collar matching dorsal spine / nose curvature (width 0.032 m, deeply seated!)
      const mbPts = [[-0.016, -0.018], [0.016, -0.018], [0.016, 0.018], [-0.016, 0.018]];
      const mountBase = makeBeveledExtrude(mbPts, ant.len * 0.96, 0.004, 1, 4);
      place(mountBase, 'accentPanel', [ax, embedY + dirY * 0.004, az]);
      mountBase.dispose();
    }
  }

  // ---------------------------------------------------------------------------
  // 6. GEAR-BAY EXTERIOR HINGE STRAPS & ANTI-COLLISION STROBE BEACONS (embedded 10mm!)
  // ---------------------------------------------------------------------------
  const ng = FUSELAGE_FEATURES.noseGearBay;
  const mg = FUSELAGE_FEATURES.mainGearBays;
  const strapPts = [[-0.024, -0.008], [0.024, -0.008], [0.024, 0.008], [-0.024, 0.008]];
  const hingeStrap = makeBeveledExtrude(strapPts, 0.068, 0.003, 1, 4);

  // Asymmetric nose gear bay door hinges + mudguard lip
  for (const dz of [-0.46, 0.0, 0.46]) {
    for (const s of [-1, 1]) {
      place(hingeStrap, 'accentPanel', [ng.pos[0] + s * (ng.width * 0.52), ng.pos[1] - 0.010, ng.pos[2] + dz]);
    }
  }
  // Main gear bay door exterior hinge straps bolted dead-flush onto fuselage lower chine rim
  for (const side of [-1, 1]) {
    for (const dz of [-0.38, 0.0, 0.38]) {
      place(hingeStrap, 'accentPanel', [side * 0.775, -0.605, mg.z + dz], [0, 0, side * 0.42]);
    }
  }
  hingeStrap.dispose();

  // Dorsal & ventral red anti-collision strobe beacons seated 10 mm into dorsal spine & lower hull skin!
  const beaconCoords = [
    [0.0,  1.028, 1.48,  1], // dorsal spine top at z=1.48 is +1.036 -> base embedded 10 mm!
    [0.0, -0.768, 0.85, -1]  // hull belly at z=0.85 is -0.776 -> base embedded 10 mm!
  ];
  for (const [bx, by, bz, dirY] of beaconCoords) {
    const bBase = new THREE.CylinderGeometry(0.036, 0.048, 0.024, 20);
    place(bBase, 'darkMetal', [bx, by, bz]);
    bBase.dispose();

    const bDome = new THREE.SphereGeometry(0.032, 16, 10);
    place(bDome, 'navRed', [bx, by + dirY * 0.018, bz]);
    bDome.dispose();
  }

  // ---------------------------------------------------------------------------
  // 7. 16x STATIC DISCHARGE WICKS (СТЕКАТЕЛИ СТАТИКИ) VIA THREE.InstancedMesh!
  // ---------------------------------------------------------------------------
  const wickPositions = [];
  // 4 per wing along outboard aileron & wingtip pod trailing edge (8 total)
  for (const side of [-1, 1]) {
    for (const wx of [5.35, 6.02, 6.64]) {
      wickPositions.push([side * wx, wingY(wx), wingTeZ(wx) - 0.09]);
    }
    wickPositions.push([side * WING.tipX, wingY(WING.tipX), SOCKETS.wingtip_pod_R[2] - 1.05]);
  }
  // 2 per horizontal stabilizer tip (4 total)
  const stab = TAIL.stabilizer;
  for (const side of [-1, 1]) {
    for (const sx of [1.95, 2.38]) {
      const dx = sx - stab.rootX;
      const f = dx / (stab.tipX - stab.rootX);
      const sy = stab.rootY + dx * Math.tan(stab.dihedralRad);
      const sz = stab.rootLeZ - dx * Math.tan((stab.leSweepDeg * Math.PI) / 180)
        - (stab.rootChord + (stab.tipChord - stab.rootChord) * f) - 0.09;
      wickPositions.push([side * sx, sy, sz]);
    }
  }
  // 4 along vertical fin & rudder trailing edge
  const fin = TAIL.fin;
  for (const fy of [1.45, 2.18, 2.95, 3.66]) {
    const f = (fy - fin.rootY) / (fin.tipY - fin.rootY);
    const fz = fin.rootLeZ + (fin.tipLeZ - fin.rootLeZ) * f
      - (fin.rootChord + (fin.tipChord - fin.rootChord) * f) - 0.09;
    wickPositions.push([0, fy, fz]);
  }

  // Open-ended tapered static wick needle (40 tris x 16 = 640 tris, 1 draw call!)
  const wickGeo = new THREE.CylinderGeometry(0.005, 0.0018, 0.19, 20, 1, true);
  wickGeo.rotateX(Math.PI * 0.5);
  const wicksInst = new THREE.InstancedMesh(wickGeo, mats.darkMetal, wickPositions.length);
  wicksInst.name = 'details_static_wicks_instanced';

  const wDummy = new THREE.Object3D();
  for (let i = 0; i < wickPositions.length; i++) {
    const p = wickPositions[i];
    wDummy.position.set(p[0], p[1], p[2]);
    wDummy.rotation.set(0, 0, 0);
    wDummy.scale.set(1, 1, 1);
    wDummy.updateMatrix();
    wicksInst.setMatrixAt(i, wDummy.matrix);
  }
  wicksInst.instanceMatrix.needsUpdate = true;
  group.add(wicksInst);

  // ---------------------------------------------------------------------------
  // 8. MERGE STATIC BUCKETS BY MATERIAL (5 merged + 2 InstancedMesh = 7 draw calls <= 14!)
  // ---------------------------------------------------------------------------
  const edgeLines = [];
  const bucketSpecs = [
    ['accentPanel', mats.accentPanel, 28, 32, true],
    ['dielectricGreen', mats.dielectricGreen, 28, 32, true],
    ['titanium', mats.titanium, false, 30, true],
    ['darkMetal', mats.darkMetal, false, 30, true],
    ['navRed', mats.navRed, false, null, false]
  ];

  for (const [key, material, edgeAngle, creaseDeg, castShadow] of bucketSpecs) {
    if (buckets[key].length === 0) continue;
    let merged = safeMergeGeometries(buckets[key]);
    buckets[key].forEach((g) => g.dispose());
    if (creaseDeg) merged = applyCreasedNormals(merged, creaseDeg);
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `details_${key}`;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    group.add(mesh);

    if (edgeAngle !== false) {
      const line = new THREE.LineSegments(new THREE.EdgesGeometry(merged, edgeAngle), mats.edgeLine);
      line.name = `details_${key}_edges`;
      mesh.add(line);
      edgeLines.push(line);
    }
  }

  group.userData.edgeLines = edgeLines;
  const stats = countStats(group);

  return {
    group,
    sockets: {
      details: SOCKETS.details,
      pitot_tip_R: [
        DETAIL_SOCKETS.pitotStarboard.pos[0],
        DETAIL_SOCKETS.pitotStarboard.pos[1],
        DETAIL_SOCKETS.pitotStarboard.pos[2] + DETAIL_SOCKETS.pitotStarboard.length
      ],
      aso2v_cells: asoCellMatrices.length,
      static_wicks: wickPositions.length
    },
    stats,
    animate(_t, _state) {
      // Static micro-details & sensors; beacon pulsing & explode handled in assembly/main
    }
  };
}
