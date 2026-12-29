// =============================================================================
// src/parts/pylons.js — Sukhoi Su-25 / Su-25SM 10 Underwing Hardpoints Assembly
// Features:
//   - 8x BD3-25 heavy attack pylons (stations 1-4 L/R): swept chamfered blades,
//     wing-conforming -2.5 deg anhedral saddle fairings, ejector bomb racks,
//     suspension shackle hooks & umbilical connectors
//   - 32x detailed angled sway braces (4 per BD3-25) via THREE.InstancedMesh
//   - 32x structural shackle lugs / ejector pistons via THREE.InstancedMesh
//   - 2x outboard APU-60 missile launch rails (station 5 L/R) with machined T-rail,
//     nitrogen seeker-cooling bottle fairing & rear exhaust deflector
//   - Anchored strictly to ctx.datums.PYLON_STATIONS & SOCKETS.pylons
// QA_BUDGET: tris=9424 meshes=6
// =============================================================================
import * as THREE from 'three';
import {
  makeBeveledExtrude,
  makeBeveledPanel,
  safeMergeGeometries,
  applyCreasedNormals,
  countStats
} from '../core/math_loft.js';

export function buildPylons(ctx) {
  const { datums, mats } = ctx;
  const { WING, PYLON_STATIONS, SOCKETS } = datums;

  const group = new THREE.Group();
  group.name = 'part_pylons';

  const buckets = {
    airframeBelly: [],
    accentPanel: [],
    titanium: [],
    darkMetal: []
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

  const swayBraceTransforms = [];
  const boltTransforms = [];

  // ---------------------------------------------------------------------------
  // 1. BUILD ALL 10 PYLONS STRICTLY FROM PYLON_STATIONS (8x BD3-25 + 2x APU-60)
  // ---------------------------------------------------------------------------
  for (const ps of PYLON_STATIONS) {
    const [wx, wy, wz] = ps.wingMount;
    const [, ry] = ps.rackBottom;
    const h = wy - ry; // exact pylon drop from wing underside to rack bottom
    const L = ps.length;
    const halfL = L * 0.5;
    const isApu = ps.pylonType === 'APU-60';
    const rollAnhedral = ps.side * WING.anhedralRad; // matches starboard (-2.5) / port (+2.5) wing underside!

    if (!isApu) {
      // --- BD3-25 HEAVY ATTACK PYLON (Stations 1..4) ---
      const bladePts = [
        [-halfL * 1.06,  h + 0.02], // forward upper nose blending into wing pad
        [ halfL * 0.96,  h + 0.02], // aft upper wing junction
        [ halfL * 0.88,  0.055],    // aft lower rack step
        [-halfL * 0.82,  0.055],    // forward lower rack nose
        [-halfL * 1.04,  h * 0.42]  // 42 deg aerodynamic leading-edge sweep break
      ];
      const bladeGeo = makeBeveledExtrude(bladePts, 0.072, 0.012, 2, 6);
      bladeGeo.rotateY(Math.PI * 0.5);
      bladeGeo.translate(wx, ry, wz);
      buckets.airframeBelly.push(bladeGeo);

      // Wing-conforming aerodynamic upper saddle fairing (matches wing anhedral!)
      const saddle = makeBeveledPanel(0.118, 0.036, L * 0.94, 0.008, 1);
      place(saddle, 'airframeBelly', [wx, wy - 0.012, wz], [0, 0, rollAnhedral]);
      saddle.dispose();

      // BD3-25 lower ejector carriage beam (балочный держатель)
      const rackBeam = makeBeveledPanel(0.088, 0.076, L * 0.84, 0.010, 1);
      place(rackBeam, 'accentPanel', [wx, ry + 0.034, wz + 0.02]);
      rackBeam.dispose();

      // Tapered aerodynamic nose & tail caps on ejector beam
      const rackNose = new THREE.CylinderGeometry(0.018, 0.038, 0.14, 20);
      rackNose.rotateX(Math.PI * 0.5);
      place(rackNose, 'accentPanel', [wx, ry + 0.034, wz + 0.02 + L * 0.42 + 0.06]);
      rackNose.dispose();

      const rackTail = new THREE.CylinderGeometry(0.034, 0.014, 0.14, 20);
      rackTail.rotateX(Math.PI * 0.5);
      place(rackTail, 'accentPanel', [wx, ry + 0.034, wz + 0.02 - L * 0.42 - 0.06]);
      rackTail.dispose();

      // Recessed dark underside ejector channel
      const rackChannel = makeBeveledPanel(0.054, 0.020, L * 0.70, 0.004, 1);
      place(rackChannel, 'darkMetal', [wx, ry - 0.002, wz + 0.02]);
      rackChannel.dispose();

      // Side pylon avionics / fuzing service hatches (normal-offset >= 0.006 m!)
      const hHalfZ = L * 0.14;
      const hHalfY = h * 0.21;
      const hatchPts = [[-hHalfZ, -hHalfY], [hHalfZ, -hHalfY], [hHalfZ, hHalfY], [-hHalfZ, hHalfY]];
      const hatchGeo = makeBeveledExtrude(hatchPts, 0.010, 0.0025, 1, 4);
      hatchGeo.rotateY(Math.PI * 0.5);
      for (const flank of [-1, 1]) {
        place(hatchGeo, 'accentPanel', [wx + flank * 0.039, ry + h * 0.52, wz + 0.05]);
      }
      hatchGeo.dispose();

      // Forward & aft machined steel suspension shackle hooks (250 mm Soviet lug spacing!)
      const hookPts = [
        [-0.030,  0.025],
        [ 0.030,  0.025],
        [ 0.022, -0.048],
        [-0.022, -0.048]
      ];
      const hookGeo = makeBeveledExtrude(hookPts, 0.024, 0.004, 1, 4);
      hookGeo.rotateY(Math.PI * 0.5);
      for (const dz of [-0.125, 0.125]) {
        place(hookGeo, 'titanium', [wx, ry - 0.006, wz + 0.08 + dz]);
      }
      hookGeo.dispose();

      // Collect 4 angled sway-brace transforms per BD3-25 (8 x 4 = 32 instances!)
      // Compute exact contact point on each specific store's cylinder (PTB-800, FAB-500, B-8M1, FAB-250)
      // embedding braceFoot 5 mm INTO the store skin -> strictly 0.0 mm air gap!
      const storeSpec = datums.ORDNANCE_SPECS[ps.store];
      const storeR = storeSpec ? storeSpec.diameter * 0.5 : 0.20;
      const storeCy = ps.storeCenter[1];
      const contactPhi = 0.58; // ~33 deg off top vertical centerline
      const rEmbed = storeR - 0.005; // 5 mm solid engagement into casing
      const braceZOffsets = [-0.26, 0.26];
      for (const dz of braceZOffsets) {
        for (const sSide of [-1, 1]) {
          const rootX = wx + sSide * 0.038;
          const rootY = ry + 0.016;
          const hitX = wx + sSide * rEmbed * Math.sin(contactPhi);
          const hitY = storeCy + rEmbed * Math.cos(contactPhi);
          const vx = hitX - rootX;
          const vy = hitY - rootY; // strictly negative (downward)
          const braceLen = Math.hypot(vx, vy);
          const rotZ = Math.atan2(vx, -vy);
          swayBraceTransforms.push({
            pos: [rootX, rootY, wz + 0.08 + dz],
            rot: [0, 0, rotZ],
            scaleY: braceLen / 0.110
          });
          boltTransforms.push({
            pos: [wx + sSide * 0.044, ry + 0.048, wz + 0.08 + dz],
            rot: [0, 0, sSide * Math.PI * 0.5]
          });
        }
      }
    } else {
      // --- OUTBOARD APU-60 RAIL LAUNCHER (Station 5 L/R for R-60M) ---
      const apuBladePts = [
        [-halfL * 0.88,  h + 0.02],
        [ halfL * 0.78,  h + 0.02],
        [ halfL * 0.68,  0.048],
        [-halfL * 0.68,  0.048],
        [-halfL * 0.86,  h * 0.45]
      ];
      const apuBlade = makeBeveledExtrude(apuBladePts, 0.052, 0.009, 2, 6);
      apuBlade.rotateY(Math.PI * 0.5);
      apuBlade.translate(wx, ry, wz);
      buckets.airframeBelly.push(apuBlade);

      const apuSaddle = makeBeveledPanel(0.088, 0.028, L * 0.78, 0.006, 1);
      place(apuSaddle, 'airframeBelly', [wx, wy - 0.010, wz], [0, 0, rollAnhedral]);
      apuSaddle.dispose();

      // APU-60 narrow launch rail body + nitrogen cooling bottle cylinder at front!
      const railHousing = makeBeveledPanel(0.064, 0.056, L * 1.04, 0.008, 1);
      place(railHousing, 'accentPanel', [wx, ry + 0.024, wz + 0.06]);
      railHousing.dispose();

      // Machined titanium T-slot missile guide rail along bottom of APU-60
      const tRail = makeBeveledPanel(0.042, 0.022, L * 1.08, 0.004, 1);
      place(tRail, 'titanium', [wx, ry - 0.012, wz + 0.06]);
      tRail.dispose();

      // Front nitrogen seeker coolant bottle nose dome on APU-60
      const nitroBottle = new THREE.CylinderGeometry(0.026, 0.028, 0.24, 20);
      nitroBottle.rotateX(Math.PI * 0.5);
      place(nitroBottle, 'titanium', [wx, ry + 0.024, wz + 0.06 + L * 0.52 + 0.08]);
      nitroBottle.dispose();

      // Aft rocket-plume blast deflector plate
      const blastShield = makeBeveledPanel(0.068, 0.052, 0.032, 0.004, 1);
      place(blastShield, 'darkMetal', [wx, ry + 0.016, wz + 0.06 - L * 0.54]);
      blastShield.dispose();
    }
  }

  // ---------------------------------------------------------------------------
  // 2. INSTANCED SWAY BRACES (32 instances = 1 draw call!) & EJECTOR BOLTS (32 = 1 DC!)
  // ---------------------------------------------------------------------------
  // Canonical length = 0.110 m from pivot y=0 down to foot pad bottom y=-0.110 m (scaled per store!)
  const armPts = [[-0.013, -0.100], [0.013, -0.100], [0.015, 0.008], [-0.015, 0.008]];
  const braceArm = makeBeveledExtrude(armPts, 0.026, 0.004, 1, 4);
  const footPts = [[-0.024, -0.020], [0.024, -0.020], [0.024, 0.020], [-0.024, 0.020]];
  const braceFoot = makeBeveledExtrude(footPts, 0.014, 0.003, 1, 4);
  braceFoot.rotateX(Math.PI * 0.5);
  braceFoot.translate(0, -0.103, 0);
  const swayBraceGeo = safeMergeGeometries([braceArm, braceFoot]);
  braceArm.dispose();
  braceFoot.dispose();

  const swayInst = new THREE.InstancedMesh(swayBraceGeo, mats.titanium, swayBraceTransforms.length);
  swayInst.name = 'pylons_sway_braces_instanced';
  swayInst.castShadow = true;
  swayInst.receiveShadow = true;

  const boltGeo = new THREE.CylinderGeometry(0.012, 0.014, 0.020, 20, 1, true);
  const boltInst = new THREE.InstancedMesh(boltGeo, mats.darkMetal, boltTransforms.length);
  boltInst.name = 'pylons_shackle_bolts_instanced';

  const dummy = new THREE.Object3D();
  for (let i = 0; i < swayBraceTransforms.length; i++) {
    const tr = swayBraceTransforms[i];
    dummy.position.set(tr.pos[0], tr.pos[1], tr.pos[2]);
    dummy.rotation.set(tr.rot[0], tr.rot[1], tr.rot[2]);
    dummy.scale.set(1, tr.scaleY, 1);
    dummy.updateMatrix();
    swayInst.setMatrixAt(i, dummy.matrix);
  }
  swayInst.instanceMatrix.needsUpdate = true;
  group.add(swayInst);

  for (let i = 0; i < boltTransforms.length; i++) {
    const tr = boltTransforms[i];
    dummy.position.set(tr.pos[0], tr.pos[1], tr.pos[2]);
    dummy.rotation.set(tr.rot[0], tr.rot[1], tr.rot[2]);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    boltInst.setMatrixAt(i, dummy.matrix);
  }
  boltInst.instanceMatrix.needsUpdate = true;
  group.add(boltInst);

  // ---------------------------------------------------------------------------
  // 3. MERGE STATIC BUCKETS BY MATERIAL (4 merged + 2 InstancedMesh = 6 draw calls <= 10!)
  // ---------------------------------------------------------------------------
  const edgeLines = [];
  const bucketSpecs = [
    ['airframeBelly', mats.airframeBelly, 28, 32],
    ['accentPanel', mats.accentPanel, 28, 32],
    ['titanium', mats.titanium, false, 30],
    ['darkMetal', mats.darkMetal, false, 30]
  ];

  for (const [key, material, edgeAngle, creaseDeg] of bucketSpecs) {
    if (buckets[key].length === 0) continue;
    let merged = safeMergeGeometries(buckets[key]);
    buckets[key].forEach((g) => g.dispose());
    if (creaseDeg) merged = applyCreasedNormals(merged, creaseDeg);
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `pylons_${key}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    if (edgeAngle !== false) {
      const line = new THREE.LineSegments(new THREE.EdgesGeometry(merged, edgeAngle), mats.edgeLine);
      line.name = `pylons_${key}_edges`;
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
      stationCount: PYLON_STATIONS.length
    },
    stats,
    animate(_t, _state) {
      // Static underwing hardpoints; explode displacement handled by src/assembly.js
    }
  };
}
