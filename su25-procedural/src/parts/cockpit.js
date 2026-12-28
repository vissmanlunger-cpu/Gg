// =============================================================================
// src/parts/cockpit.js — Sukhoi Su-25 / Su-25SM High-Poly Armored Cockpit Assembly
// Features:
//   - Solidified canopy glass shell (real 24 mm wall thickness) + 60 mm flat armored windscreen
//   - Heavy structural framing bows + 3 starboard (+X) side-opening hinges + hydraulic strut
//   - Streamlined top-mounted rear-view periscope (перископ заднего обзора) on canopy frame
//   - K-36L ejection seat (armored pan, rails, headrest, pull ring, harness bolsters)
//   - Glare shield, textured Russian instrument panel + 8 3D gauge bezels
//   - ASP-17BTs-8 optical sight / HUD + gun-camera housing + control stick (РУС) + throttles
//   - Detailed pilot figure in ZSh-7 flight helmet, visor, KM-34 oxygen mask & corrugated hose
// QA_BUDGET: tris=16342 meshes=11
// =============================================================================
import * as THREE from 'three';
import {
  resampleStationsCatmullRom,
  solidifyShell,
  makeBeveledExtrude,
  makeBeveledPanel,
  safeMergeGeometries,
  applyCreasedNormals,
  countStats
} from '../core/math_loft.js';

// Build an open-arch canopy loft (non-wrapping across bottom sill) so solidifyShell stitches clean glass rim!
function buildOpenCanopyShell(stations, arcSegs = 22) {
  const numSt = stations.length;
  const cols = arcSegs + 1;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let r = 0; r < numSt; r++) {
    const st = stations[r];
    const v = r / (numSt - 1);
    for (let c = 0; c < cols; c++) {
      // alpha from -PI/2 (port sill) -> 0 (crown) -> +PI/2 (starboard sill)
      const u = c / arcSegs;
      const alpha = (u - 0.5) * Math.PI;
      const sa = Math.sin(alpha);
      const ca = Math.cos(alpha);
      const x = Math.sign(sa) * Math.pow(Math.abs(sa), 0.86) * st.rx;
      const y = st.sillY + Math.pow(Math.max(0, ca), 0.82) * (st.crownY - st.sillY);
      positions.push(x, y, st.z);
      uvs.push(u, v);
    }
  }

  for (let r = 0; r < numSt - 1; r++) {
    for (let c = 0; c < arcSegs; c++) {
      const a = r * cols + c;
      const b = r * cols + c + 1;
      const d = (r + 1) * cols + c;
      const e = (r + 1) * cols + c + 1;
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

export function buildCockpit(ctx) {
  const { datums, mats } = ctx;
  const { COCKPIT, SOCKETS } = datums;

  const group = new THREE.Group();
  group.name = 'part_cockpit';
  const bayOrigin = SOCKETS.cockpit_bay;

  const tubBuckets = {
    darkMetal: [],
    titanium: [],
    accentPanel: [],
    cockpitPanel: [],
    hudGlass: [],
    canopyGlass: [],
    ordnanceOlive: []
  };
  const lidBuckets = {
    canopyGlass: [],
    accentPanel: [],
    titanium: [],
    klenOptic: []
  };

  // Starboard-opening hinge axis for Su-25 canopy lid (opens rightward around +X sill!)
  const hingeX = COCKPIT.hingeSide * (COCKPIT.halfWidth - 0.02); // +0.54 m
  const hingeY = COCKPIT.sillY + 0.02;                           // +0.46 m
  const hingeZ = bayOrigin[2];                                   //  3.35 m

  const canopyPivot = new THREE.Group();
  canopyPivot.name = 'cockpit_canopy_pivot_starboard';
  canopyPivot.position.set(hingeX, hingeY, hingeZ);
  group.add(canopyPivot);

  function addToBucket(bucketMap, key, geo, pos, rot, scale, localToPivot = false) {
    const g = geo.clone();
    if (scale) g.scale(scale[0], scale[1], scale[2]);
    if (rot) {
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rot[0], rot[1], rot[2], 'XYZ'));
      g.applyMatrix4(m);
    }
    if (pos) {
      if (localToPivot) g.translate(pos[0] - hingeX, pos[1] - hingeY, pos[2] - hingeZ);
      else g.translate(pos[0], pos[1], pos[2]);
    } else if (localToPivot) {
      g.translate(-hingeX, -hingeY, -hingeZ);
    }
    bucketMap[key].push(g);
    return g;
  }

  // ---------------------------------------------------------------------------
  // 1. FIXED 60 mm ARMORED WINDSCREEN + SOLIDIFIED HINGED CANOPY GLASS SHELL
  // ---------------------------------------------------------------------------
  const wsStations = resampleStationsCatmullRom([
    { z: 4.86, rx: 0.30, sillY: 0.38, crownY: 0.62 },
    { z: 4.54, rx: 0.46, sillY: 0.42, crownY: 0.90 },
    { z: 4.18, rx: 0.54, sillY: 0.44, crownY: 1.10 }
  ], 8);
  const wsOpen = buildOpenCanopyShell(wsStations, 20);
  const wsSolid = solidifyShell(wsOpen, 0.028);
  addToBucket(tubBuckets, 'canopyGlass', wsSolid);
  wsOpen.dispose();

  const flatWindscreen = makeBeveledPanel(0.46, 0.52, COCKPIT.windscreenThicknessM, 0.012, 1);
  addToBucket(tubBuckets, 'canopyGlass', flatWindscreen, [0, 0.80, 4.58], [-0.88, 0, 0]);

  const mainCanopyKey = [
    { z: 4.16, rx: 0.545, sillY: 0.45, crownY: 1.12 },
    { z: 3.65, rx: 0.560, sillY: 0.46, crownY: 1.24 },
    { z: 3.05, rx: 0.545, sillY: 0.46, crownY: 1.21 },
    { z: 2.52, rx: 0.490, sillY: 0.48, crownY: 1.10 },
    { z: 2.12, rx: 0.410, sillY: 0.52, crownY: 0.96 }
  ];
  const mainCanopyStations = resampleStationsCatmullRom(mainCanopyKey, 18);
  const mainOpen = buildOpenCanopyShell(mainCanopyStations, 22);
  const mainSolid = solidifyShell(mainOpen, 0.024);
  addToBucket(lidBuckets, 'canopyGlass', mainSolid, null, null, null, true);
  mainOpen.dispose();

  // ---------------------------------------------------------------------------
  // 2. HEAVY CANOPY FRAMING BOWS, STARBOARD HINGES & REAR-VIEW PERISCOPE
  // ---------------------------------------------------------------------------
  const frontBow = new THREE.TorusGeometry(0.555, 0.048, 12, 28, Math.PI);
  addToBucket(tubBuckets, 'accentPanel', frontBow, [0, 0.48, 4.18], [-0.22, 0, 0], [1.0, 1.18, 1.0]);
  for (const side of [-1, 1]) {
    const pillar = makeBeveledPanel(0.058, 0.058, 0.78, 0.014, 1);
    addToBucket(tubBuckets, 'accentPanel', pillar, [side * 0.25, 0.76, 4.54], [-0.74, side * -0.28, 0]);
  }

  const lidBows = [
    { z: 3.62, r: 0.570, y: 0.52, tilt: -0.04, tube: 0.044 },
    { z: 2.66, r: 0.515, y: 0.52, tilt:  0.14, tube: 0.056 },
    { z: 2.14, r: 0.425, y: 0.54, tilt:  0.22, tube: 0.052 }
  ];
  for (const b of lidBows) {
    const bow = new THREE.TorusGeometry(b.r, b.tube, 12, 28, Math.PI);
    addToBucket(lidBuckets, 'accentPanel', bow, [0, b.y, b.z], [b.tilt, 0, 0], [1.0, 1.18, 1.0], true);
  }
  for (const side of [-1, 1]) {
    const sill = makeBeveledPanel(0.072, 0.078, 2.08, 0.014, 1);
    addToBucket(lidBuckets, 'titanium', sill, [side * 0.55, 0.45, 3.12], null, null, true);
  }

  // 3 Starboard Side-Opening Hinges (+X sill) + Pneumatic Opening Strut
  for (const hz of [3.96, 3.22, 2.48]) {
    const knuckle = new THREE.CylinderGeometry(0.024, 0.024, 0.14, 20);
    knuckle.rotateX(Math.PI / 2);
    addToBucket(lidBuckets, 'titanium', knuckle, [hingeX + 0.02, hingeY, hz], null, null, true);

    const strap = makeBeveledPanel(0.08, 0.026, 0.09, 0.006, 1);
    addToBucket(lidBuckets, 'titanium', strap, [hingeX - 0.02, hingeY + 0.02, hz], null, null, true);
  }
  const canopyStrut = new THREE.CylinderGeometry(0.014, 0.018, 0.62, 20);
  addToBucket(tubBuckets, 'titanium', canopyStrut, [hingeX - 0.08, 0.52, 2.75], [0.12, 0, 0.34]);

  // Iconic Su-25 Rear-View Periscope (перископ заднего обзора) on top of main canopy frame
  const pPos = COCKPIT.periscopePos;
  const periProfile = [
    [-0.18, -0.02], [0.16, -0.02], [0.10, 0.095], [-0.14, 0.105]
  ];
  const periHousing = makeBeveledExtrude(periProfile, 0.15, 0.016, 2);
  periHousing.rotateY(Math.PI / 2);
  addToBucket(lidBuckets, 'accentPanel', periHousing, [pPos[0], pPos[1] + 0.03, pPos[2]], null, null, true);
  addToBucket(lidBuckets, 'titanium', makeBeveledPanel(0.14, 0.022, 0.10, 0.005, 1), [pPos[0], pPos[1] + 0.125, pPos[2] - 0.12], [-0.18, 0, 0], null, true);
  addToBucket(lidBuckets, 'klenOptic', makeBeveledPanel(0.11, 0.068, 0.018, 0.004, 1), [pPos[0], pPos[1] + 0.055, pPos[2] - 0.14], [0.24, 0, 0], null, true);

  // ---------------------------------------------------------------------------
  // 3. ARMORED COCKPIT TUB, CONSOLES, GLARE SHIELD & 3D INSTRUMENT PANEL
  // ---------------------------------------------------------------------------
  addToBucket(tubBuckets, 'darkMetal', makeBeveledPanel(0.92, 0.08, 2.38, 0.018, 1), [0, 0.12, 3.32]);
  for (const side of [-1, 1]) {
    addToBucket(tubBuckets, 'darkMetal', makeBeveledPanel(0.18, 0.24, 1.65, 0.020, 1), [side * 0.42, 0.28, 3.45]);
    for (let s = 0; s < 4; s++) {
      addToBucket(tubBuckets, 'titanium', makeBeveledPanel(0.12, 0.03, 0.05, 0.006, 1), [side * 0.42, 0.41, 4.02 - s * 0.30]);
    }
  }
  addToBucket(tubBuckets, 'accentPanel', makeBeveledPanel(0.84, 0.56, 0.18, 0.035, 1), [0, 0.54, 2.48], [0.16, 0, 0]);

  const panPos = COCKPIT.panelPos;
  addToBucket(tubBuckets, 'darkMetal', makeBeveledPanel(0.82, 0.12, 0.56, 0.028, 1), [panPos[0], panPos[1] + 0.20, panPos[2] + 0.18], [0.20, 0, 0]);
  addToBucket(tubBuckets, 'darkMetal', makeBeveledPanel(0.74, 0.36, 0.10, 0.016, 1), [panPos[0], panPos[1], panPos[2]], [-0.24, 0, 0]);

  const dialFace = new THREE.PlaneGeometry(0.68, 0.30);
  dialFace.rotateY(Math.PI);
  addToBucket(tubBuckets, 'cockpitPanel', dialFace, [panPos[0], panPos[1] + 0.01, panPos[2] - 0.058], [-0.24, 0, 0]);

  // 8 physical 3D metallic gauge bezels across upper & lower instrument rows
  const bezelProto = new THREE.TorusGeometry(0.036, 0.007, 8, 18);
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 4; col++) {
      const gx = -0.21 + col * 0.14;
      const gy = panPos[1] + 0.068 - row * 0.115;
      const gz = panPos[2] - 0.064 - row * 0.026;
      addToBucket(tubBuckets, 'titanium', bezelProto, [gx, gy, gz], [-0.24, 0, 0]);
    }
  }

  // ---------------------------------------------------------------------------
  // 4. ASP-17BTs-8 OPTICAL SIGHT / HUD (ИЛС) + GUN CAMERA (СШ-45) + STICK & THROTTLES
  // ---------------------------------------------------------------------------
  const hudPos = COCKPIT.hudPos;
  addToBucket(tubBuckets, 'darkMetal', makeBeveledPanel(0.24, 0.11, 0.28, 0.016, 1), [hudPos[0], hudPos[1], hudPos[2]]);
  const hudBarrel = new THREE.CylinderGeometry(0.058, 0.066, 0.06, 24);
  addToBucket(tubBuckets, 'titanium', hudBarrel, [hudPos[0], hudPos[1] + 0.07, hudPos[2] + 0.02]);
  for (const side of [-1, 1]) {
    addToBucket(tubBuckets, 'titanium', makeBeveledPanel(0.018, 0.19, 0.036, 0.004, 1), [hudPos[0] + side * 0.105, hudPos[1] + 0.15, hudPos[2] - 0.02], [0.46, 0, 0]);
  }
  const gunCam = new THREE.CylinderGeometry(0.028, 0.032, 0.16, 20);
  gunCam.rotateX(Math.PI / 2);
  addToBucket(tubBuckets, 'darkMetal', gunCam, [hudPos[0] + 0.13, hudPos[1] + 0.04, hudPos[2] + 0.04]);
  addToBucket(tubBuckets, 'hudGlass', makeBeveledPanel(0.19, 0.17, 0.012, 0.003, 1), [hudPos[0], hudPos[1] + 0.155, hudPos[2] - 0.02], [0.46, 0, 0]);

  const stPos = COCKPIT.stickPos;
  const stickBoot = new THREE.CylinderGeometry(0.028, 0.058, 0.09, 20);
  addToBucket(tubBuckets, 'darkMetal', stickBoot, [stPos[0], stPos[1] - 0.12, stPos[2]]);
  const stickShaft = new THREE.CylinderGeometry(0.016, 0.020, 0.34, 20);
  addToBucket(tubBuckets, 'darkMetal', stickShaft, [stPos[0], stPos[1] + 0.04, stPos[2] - 0.02], [-0.14, 0, 0]);
  addToBucket(tubBuckets, 'titanium', makeBeveledPanel(0.048, 0.11, 0.062, 0.014, 1), [stPos[0], stPos[1] + 0.22, stPos[2] - 0.05], [-0.22, 0, 0]);

  for (const tx of [-0.41, -0.37]) {
    const tLever = new THREE.CylinderGeometry(0.010, 0.012, 0.16, 20);
    addToBucket(tubBuckets, 'titanium', tLever, [tx, 0.44, 3.68], [0.28, 0, 0]);
    const tGrip = new THREE.CylinderGeometry(0.018, 0.018, 0.045, 20);
    tGrip.rotateZ(Math.PI / 2);
    addToBucket(tubBuckets, 'darkMetal', tGrip, [tx, 0.51, 3.71]);
  }

  // ---------------------------------------------------------------------------
  // 5. K-36L EJECTION SEAT (armored pan, guide rails, headrest, pull handle)
  // ---------------------------------------------------------------------------
  const sPos = COCKPIT.seatPos;
  addToBucket(tubBuckets, 'darkMetal', makeBeveledPanel(0.46, 0.11, 0.44, 0.024, 1), [sPos[0], sPos[1] - 0.14, sPos[2] + 0.14]);
  addToBucket(tubBuckets, 'darkMetal', makeBeveledPanel(0.44, 0.62, 0.14, 0.026, 1), [sPos[0], sPos[1] + 0.16, sPos[2] - 0.08], [-0.22, 0, 0]);
  addToBucket(tubBuckets, 'titanium', makeBeveledPanel(0.30, 0.26, 0.20, 0.032, 1), [sPos[0], sPos[1] + 0.56, sPos[2] - 0.15], [-0.18, 0, 0]);

  for (const side of [-1, 1]) {
    addToBucket(tubBuckets, 'titanium', makeBeveledPanel(0.056, 0.78, 0.068, 0.012, 1), [sPos[0] + side * 0.23, sPos[1] + 0.24, sPos[2] - 0.16], [-0.22, 0, 0]);
    addToBucket(tubBuckets, 'accentPanel', makeBeveledPanel(0.044, 0.18, 0.36, 0.012, 1), [sPos[0] + side * 0.23, sPos[1] - 0.04, sPos[2] + 0.16]);
    const stabBoom = new THREE.CylinderGeometry(0.024, 0.028, 0.24, 20);
    addToBucket(tubBuckets, 'accentPanel', stabBoom, [sPos[0] + side * 0.16, sPos[1] + 0.62, sPos[2] - 0.20], [-0.22, 0, 0]);
  }
  const pullRing = new THREE.TorusGeometry(0.042, 0.010, 8, 20);
  addToBucket(tubBuckets, 'titanium', pullRing, [sPos[0], sPos[1] - 0.06, sPos[2] + 0.38], [0.65, 0, 0]);

  // ---------------------------------------------------------------------------
  // 6. DETAILED PILOT FIGURE (ZSh-7 Helmet, Visor, KM-34 Mask, Corrugated Hose)
  // ---------------------------------------------------------------------------
  const pX = sPos[0], pY = sPos[1], pZ = sPos[2];
  addToBucket(tubBuckets, 'ordnanceOlive', makeBeveledPanel(0.38, 0.40, 0.24, 0.065, 1), [pX, pY + 0.16, pZ + 0.08], [-0.16, 0, 0]);
  for (const side of [-1, 1]) {
    const shoulder = new THREE.SphereGeometry(0.098, 16, 12);
    addToBucket(tubBuckets, 'ordnanceOlive', shoulder, [pX + side * 0.21, pY + 0.28, pZ + 0.08]);
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(pX + side * 0.21, pY + 0.26, pZ + 0.08),
      new THREE.Vector3(pX + side * 0.26, pY + 0.08, pZ + 0.28),
      side < 0
        ? new THREE.Vector3(-0.38, 0.50, 3.68)
        : new THREE.Vector3(0.02, 0.52, 3.68)
    ]);
    const armTube = new THREE.TubeGeometry(armCurve, 14, 0.056, 14, false);
    addToBucket(tubBuckets, 'ordnanceOlive', armTube);
  }
  const helmet = new THREE.SphereGeometry(0.158, 22, 16);
  addToBucket(tubBuckets, 'ordnanceOlive', helmet, [pX, pY + 0.49, pZ + 0.12], null, [0.94, 1.04, 1.06]);

  const visorOpen = new THREE.SphereGeometry(0.164, 16, 12, 0, Math.PI, 0.34, 0.88);
  const visorSolid = solidifyShell(visorOpen, 0.008);
  addToBucket(tubBuckets, 'darkMetal', visorSolid, [pX, pY + 0.49, pZ + 0.13]);
  visorOpen.dispose();

  const oxyMask = new THREE.ConeGeometry(0.064, 0.11, 20);
  oxyMask.rotateX(Math.PI * 0.5 + 0.25);
  addToBucket(tubBuckets, 'darkMetal', oxyMask, [pX, pY + 0.42, pZ + 0.26]);

  const hoseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(pX, pY + 0.38, pZ + 0.29),
    new THREE.Vector3(pX + 0.08, pY + 0.24, pZ + 0.28),
    new THREE.Vector3(pX + 0.14, pY + 0.16, pZ + 0.18)
  ]);
  addToBucket(tubBuckets, 'darkMetal', new THREE.TubeGeometry(hoseCurve, 16, 0.016, 12, false));

  // ---------------------------------------------------------------------------
  // 7. MERGE BUCKETS BY MATERIAL (7 tub meshes + 4 lid meshes = 11 draw calls total!)
  // ---------------------------------------------------------------------------
  const edgeLines = [];
  function finalizeBuckets(bucketMap, parent, prefix, specList) {
    for (const [key, material, edgeAngle, creaseDeg] of specList) {
      if (bucketMap[key].length === 0) continue;
      let merged = safeMergeGeometries(bucketMap[key]);
      bucketMap[key].forEach((g) => g.dispose());
      if (creaseDeg) merged = applyCreasedNormals(merged, creaseDeg);
      const mesh = new THREE.Mesh(merged, material);
      mesh.name = `${prefix}_${key}`;
      mesh.castShadow = key !== 'canopyGlass' && key !== 'hudGlass';
      mesh.receiveShadow = true;
      parent.add(mesh);

      if (edgeAngle !== false) {
        const line = new THREE.LineSegments(new THREE.EdgesGeometry(merged, edgeAngle), mats.edgeLine);
        line.name = `${prefix}_${key}_edges`;
        mesh.add(line);
        edgeLines.push(line);
      }
    }
  }

  finalizeBuckets(tubBuckets, group, 'cockpit_tub', [
    ['darkMetal', mats.darkMetal, 30, 32],
    ['titanium', mats.titanium, false, 30],
    ['accentPanel', mats.accentPanel, 28, 32],
    ['cockpitPanel', mats.cockpitPanel, false, null],
    ['hudGlass', mats.hudGlass, false, null],
    ['canopyGlass', mats.canopyGlass, 32, 36],
    ['ordnanceOlive', mats.ordnanceOlive, false, null]
  ]);

  finalizeBuckets(lidBuckets, canopyPivot, 'cockpit_lid', [
    ['canopyGlass', mats.canopyGlass, 32, 36],
    ['accentPanel', mats.accentPanel, 26, 30],
    ['titanium', mats.titanium, false, 30],
    ['klenOptic', mats.klenOptic, false, null]
  ]);

  group.userData.edgeLines = edgeLines;
  const stats = countStats(group);

  return {
    group,
    sockets: {
      cockpit_bay: SOCKETS.cockpit_bay,
      canopy_hinge_starboard: [hingeX, hingeY, hingeZ],
      periscope: COCKPIT.periscopePos,
      k36l_seat: COCKPIT.seatPos,
      asp17_hud: COCKPIT.hudPos
    },
    stats,
    animate(_t, state) {
      // Deterministic starboard canopy opening (0 = closed, 1 = open +52 deg to starboard)
      const openAmt = state && typeof state.canopyOpen === 'number' ? state.canopyOpen : 0;
      canopyPivot.rotation.z = -openAmt * (52 * Math.PI / 180);
    }
  };
}
