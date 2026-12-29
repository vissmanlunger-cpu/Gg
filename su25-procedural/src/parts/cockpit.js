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
// QA_BUDGET: tris=17308 meshes=12
// =============================================================================
import * as THREE from 'three';
import {
  resampleStationsCatmullRom,
  loftRingsArcLengthUV,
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

// Smooth variable-radius organic flight-suit sleeve loft along a CatmullRomCurve3
function buildTaperedSleeve(curve, radii, steps = 10, radialSegs = 14) {
  const frames = curve.computeFrenetFrames(steps, false);
  const rings = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const pt = curve.getPointAt(u);
    const rIdx = u * (radii.length - 1);
    const i0 = Math.floor(rIdx);
    const i1 = Math.min(radii.length - 1, i0 + 1);
    const r = radii[i0] + (radii[i1] - radii[i0]) * (rIdx - i0);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const ring = [];
    for (let c = 0; c < radialSegs; c++) {
      const th = (c / radialSegs) * Math.PI * 2;
      const ct = Math.cos(th), st = Math.sin(th);
      ring.push([
        pt.x + (N.x * ct + B.x * st) * r,
        pt.y + (N.y * ct + B.y * st) * r,
        pt.z + (N.z * ct + B.z * st) * r
      ]);
    }
    rings.push(ring);
  }
  return loftRingsArcLengthUV(rings, { closeFront: true, closeBack: true, flipWinding: false });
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
    ordnanceOlive: [],
    ordnanceWhite: []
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
  // Curved wrap-around side quarter windows flowing smoothly from nose deck (z=4.90) to front bow (z=4.18)
  const wsStations = resampleStationsCatmullRom([
    { z: 4.90, rx: 0.250, sillY: 0.35, crownY: 0.39 },
    { z: 4.54, rx: 0.430, sillY: 0.40, crownY: 0.72 },
    { z: 4.18, rx: 0.545, sillY: 0.45, crownY: 1.08 }
  ], 8);
  const wsOpen = buildOpenCanopyShell(wsStations, 20);
  const wsSolid = solidifyShell(wsOpen, 0.028);
  addToBucket(tubBuckets, 'canopyGlass', wsSolid);
  wsOpen.dispose();

  // Exact full-chord 60 mm flat armored windscreen:
  //   Bottom edge seats flush onto nose deck (z=4.90, y=0.395),
  //   Top edge leans aft (-Z) directly into vertical front canopy arch (z=4.185, y=1.075).
  //   In Three.js right-handed XYZ Euler, rotX = atan2(dz, dy) < 0 sends local +Y -> (0, cos, sin) = (+Y, -Z aft)
  //   and local +Z outer normal -> (0, -sin, cos) = (+Y up, +Z forward).
  const wsBotY = 0.395, wsBotZ = 4.900;
  const wsTopY = 1.075, wsTopZ = 4.185;
  const wsDy = wsTopY - wsBotY;
  const wsDz = wsTopZ - wsBotZ; // -0.715 (aft toward -Z)
  const wsLen = Math.hypot(wsDy, wsDz); // 0.9867 m
  const wsRotX = Math.atan2(wsDz, wsDy); // -0.8105 rad (-46.44 deg from vertical)
  const wsMidY = 0.5 * (wsBotY + wsTopY);
  const wsMidZ = 0.5 * (wsBotZ + wsTopZ);
  const wsNormY = -Math.sin(wsRotX); // +0.7246 (upward)
  const wsNormZ =  Math.cos(wsRotX); // +0.6891 (forward)

  const flatWindscreen = makeBeveledPanel(0.40, wsLen, COCKPIT.windscreenThicknessM, 0.012, 1);
  addToBucket(tubBuckets, 'canopyGlass', flatWindscreen, [0, wsMidY, wsMidZ], [wsRotX, 0, 0]);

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
  // 2. HEAVY CANOPY FRAMING BOWS, FLUSH STARBOARD HINGES & REAR-VIEW PERISCOPE
  // ---------------------------------------------------------------------------
  // Vertical front structural bow at z=4.175 meeting topFrame & mainCanopyKey[0] with 0.0 mm wedge gap!
  const frontBow = new THREE.TorusGeometry(0.545, 0.044, 12, 28, Math.PI);
  addToBucket(tubBuckets, 'accentPanel', frontBow, [0, 0.45, 4.175], [0, 0, 0], [1.0, 1.22, 1.0]);

  // Armored windscreen 4-bar frame aligned EXACTLY to full nose-to-bow plane (wsRotX = -0.8105 rad)
  for (const side of [-1, 1]) {
    const sideFrame = makeBeveledPanel(0.036, wsLen + 0.02, 0.072, 0.008, 1);
    addToBucket(tubBuckets, 'accentPanel', sideFrame, [side * 0.214, wsMidY, wsMidZ], [wsRotX, 0, 0]);
  }
  const topFrame = makeBeveledPanel(0.46, 0.038, 0.072, 0.008, 1);
  addToBucket(tubBuckets, 'accentPanel', topFrame, [0, wsTopY, wsTopZ], [wsRotX, 0, 0]);
  const botFrame = makeBeveledPanel(0.46, 0.038, 0.072, 0.008, 1);
  addToBucket(tubBuckets, 'accentPanel', botFrame, [0, wsBotY, wsBotZ], [wsRotX, 0, 0]);

  // Sleek thin exterior windscreen wiper blade pressed strictly on OUTER face (+36 mm along normal)
  const wiperArm = makeBeveledExtrude([[-0.004, -0.14], [0.004, -0.14], [0.004, 0.14], [-0.004, 0.14]], 0.008, 0.002, 1, 4);
  addToBucket(
    tubBuckets,
    'darkMetal',
    wiperArm,
    [-0.04, wsMidY + 0.036 * wsNormY, wsMidZ + 0.036 * wsNormZ],
    [wsRotX, 0, 0.14]
  );

  const lidBows = [
    { z: 3.64, r: 0.562, y: 0.49, tilt: -0.04, tube: 0.040 },
    { z: 2.66, r: 0.505, y: 0.50, tilt:  0.14, tube: 0.050 },
    { z: 2.14, r: 0.415, y: 0.53, tilt:  0.22, tube: 0.046 }
  ];
  for (const b of lidBows) {
    const bow = new THREE.TorusGeometry(b.r, b.tube, 12, 28, Math.PI);
    addToBucket(lidBuckets, 'accentPanel', bow, [0, b.y, b.z], [b.tilt, 0, 0], [1.0, 1.24, 1.0], true);
  }

  // Tapered canopy sill rails following EXACT curved rim of mainCanopyKey (zero overhanging bar at rear!)
  for (const side of [-1, 1]) {
    const sillCurve = new THREE.CatmullRomCurve3(
      mainCanopyKey.map((st) => new THREE.Vector3(side * st.rx, st.sillY, st.z))
    );
    const sillTube = new THREE.TubeGeometry(sillCurve, 14, 0.034, 10, false);
    addToBucket(lidBuckets, 'titanium', sillTube, null, null, null, true);
  }

  // 3 Starboard Side-Opening Hinges strictly along straight mid-forward hinge rail (z = 3.92, 3.46, 3.00)
  for (const hz of [3.92, 3.46, 3.00]) {
    const knuckle = new THREE.CylinderGeometry(0.020, 0.020, 0.11, 20);
    knuckle.rotateX(Math.PI / 2);
    addToBucket(lidBuckets, 'titanium', knuckle, [hingeX + 0.012, hingeY, hz], null, null, true);

    const strap = makeBeveledPanel(0.064, 0.022, 0.082, 0.005, 1);
    addToBucket(lidBuckets, 'titanium', strap, [hingeX - 0.016, hingeY + 0.014, hz], null, null, true);
  }
  // Pneumatic canopy strut tucked neatly inside starboard cockpit bay rim
  const canopyStrut = new THREE.CylinderGeometry(0.012, 0.015, 0.42, 20);
  addToBucket(tubBuckets, 'titanium', canopyStrut, [0.43, 0.42, 2.92], [0.10, 0, 0.28]);

  // Iconic Su-25 Rear-View Periscope pressed solidly onto canopy crown bow (embedded 15 mm, zero gap!)
  const pPos = COCKPIT.periscopePos;
  const periZ = 3.70;
  const periY = 1.215; // canopy crown at z=3.70 is ~1.23 -> base embeds 18 mm cleanly into canopy bow!
  const periProfile = [
    [-0.16, -0.035], [0.14, -0.035], [0.09, 0.072], [-0.13, 0.082]
  ];
  const periHousing = makeBeveledExtrude(periProfile, 0.135, 0.014, 2);
  periHousing.rotateY(Math.PI / 2);
  addToBucket(lidBuckets, 'accentPanel', periHousing, [pPos[0], periY, periZ], null, null, true);
  addToBucket(lidBuckets, 'titanium', makeBeveledPanel(0.125, 0.018, 0.075, 0.004, 1), [pPos[0], periY + 0.078, periZ - 0.06], [-0.14, 0, 0], null, true);
  addToBucket(lidBuckets, 'klenOptic', makeBeveledPanel(0.098, 0.056, 0.016, 0.003, 1), [pPos[0], periY + 0.032, periZ - 0.092], [0.18, 0, 0], null, true);

  // ---------------------------------------------------------------------------
  // 3. ARMORED COCKPIT TUB, RECESSED CONSOLES (< sillY!), GLARE SHIELD & 3D PANEL
  // ---------------------------------------------------------------------------
  // Narrowed strictly inside ABVT-20 fuselage wall (max |x| <= 0.40, top y <= 0.34 < sillY 0.44!)
  addToBucket(tubBuckets, 'darkMetal', makeBeveledPanel(0.66, 0.07, 1.92, 0.016, 1), [0, 0.12, 3.24]);
  for (const side of [-1, 1]) {
    addToBucket(tubBuckets, 'darkMetal', makeBeveledPanel(0.11, 0.17, 1.32, 0.016, 1), [side * 0.34, 0.24, 3.34]);
    for (let s = 0; s < 4; s++) {
      addToBucket(tubBuckets, 'titanium', makeBeveledPanel(0.08, 0.022, 0.044, 0.005, 1), [side * 0.34, 0.335, 3.84 - s * 0.28]);
    }
  }
  addToBucket(tubBuckets, 'accentPanel', makeBeveledPanel(0.68, 0.50, 0.14, 0.028, 1), [0, 0.48, 2.48], [0.16, 0, 0]);

  const panPos = [COCKPIT.panelPos[0], COCKPIT.panelPos[1] - 0.01, COCKPIT.panelPos[2] - 0.10]; // z = 4.04 strictly inside!
  addToBucket(tubBuckets, 'darkMetal', makeBeveledPanel(0.58, 0.08, 0.38, 0.020, 1), [panPos[0], panPos[1] + 0.19, panPos[2] + 0.10], [0.18, 0, 0]);
  addToBucket(tubBuckets, 'darkMetal', makeBeveledPanel(0.56, 0.32, 0.08, 0.014, 1), [panPos[0], panPos[1], panPos[2]], [-0.22, 0, 0]);

  const dialFace = new THREE.PlaneGeometry(0.52, 0.26);
  dialFace.rotateY(Math.PI);
  addToBucket(tubBuckets, 'cockpitPanel', dialFace, [panPos[0], panPos[1] + 0.01, panPos[2] - 0.046], [-0.22, 0, 0]);

  // 8 physical 3D metallic gauge bezels across upper & lower instrument rows
  const bezelProto = new THREE.TorusGeometry(0.030, 0.006, 8, 18);
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 4; col++) {
      const gx = -0.165 + col * 0.11;
      const gy = panPos[1] + 0.060 - row * 0.100;
      const gz = panPos[2] - 0.050 - row * 0.022;
      addToBucket(tubBuckets, 'titanium', bezelProto, [gx, gy, gz], [-0.22, 0, 0]);
    }
  }

  // ---------------------------------------------------------------------------
  // 4. ASP-17BTs-8 OPTICAL SIGHT / HUD (100% INSIDE BEHIND WINDSCREEN!) + STICK & THROTTLES
  // ---------------------------------------------------------------------------
  const hudPos = [COCKPIT.hudPos[0], COCKPIT.hudPos[1] - 0.05, COCKPIT.hudPos[2] - 0.18]; // [0, 0.57, 4.00] strictly inside!
  addToBucket(tubBuckets, 'darkMetal', makeBeveledPanel(0.20, 0.09, 0.22, 0.014, 1), [hudPos[0], hudPos[1], hudPos[2]]);
  const hudBarrel = new THREE.CylinderGeometry(0.048, 0.054, 0.05, 24);
  addToBucket(tubBuckets, 'titanium', hudBarrel, [hudPos[0], hudPos[1] + 0.06, hudPos[2] + 0.01]);
  for (const side of [-1, 1]) {
    addToBucket(tubBuckets, 'titanium', makeBeveledPanel(0.014, 0.15, 0.028, 0.003, 1), [hudPos[0] + side * 0.088, hudPos[1] + 0.125, hudPos[2] - 0.02], [0.44, 0, 0]);
  }
  const gunCam = new THREE.CylinderGeometry(0.024, 0.028, 0.13, 20);
  gunCam.rotateX(Math.PI / 2);
  addToBucket(tubBuckets, 'darkMetal', gunCam, [hudPos[0] + 0.105, hudPos[1] + 0.035, hudPos[2] + 0.01]);
  addToBucket(tubBuckets, 'hudGlass', makeBeveledPanel(0.16, 0.14, 0.010, 0.003, 1), [hudPos[0], hudPos[1] + 0.130, hudPos[2] - 0.02], [0.44, 0, 0]);

  const stPos = COCKPIT.stickPos;
  const stickBoot = new THREE.CylinderGeometry(0.026, 0.052, 0.09, 20);
  addToBucket(tubBuckets, 'darkMetal', stickBoot, [stPos[0], stPos[1] - 0.12, stPos[2]]);
  const stickShaft = new THREE.CylinderGeometry(0.015, 0.018, 0.34, 20);
  addToBucket(tubBuckets, 'darkMetal', stickShaft, [stPos[0], stPos[1] + 0.04, stPos[2] - 0.02], [-0.14, 0, 0]);
  addToBucket(tubBuckets, 'titanium', makeBeveledPanel(0.044, 0.10, 0.058, 0.012, 1), [stPos[0], stPos[1] + 0.22, stPos[2] - 0.05], [-0.22, 0, 0]);

  // Twin throttles tucked strictly inside port console below sillY (0.44 m)!
  for (const tx of [-0.345, -0.315]) {
    const tLever = new THREE.CylinderGeometry(0.009, 0.011, 0.14, 20);
    addToBucket(tubBuckets, 'titanium', tLever, [tx, 0.36, 3.62], [0.26, 0, 0]);
    const tGrip = new THREE.CylinderGeometry(0.016, 0.016, 0.038, 20);
    tGrip.rotateZ(Math.PI / 2);
    addToBucket(tubBuckets, 'darkMetal', tGrip, [tx, 0.42, 3.65]);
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
  // 6. ANATOMICAL PILOT FIGURE (Sculpted Flight Suit, Tapered Sleeves, Glossy ZSh-7
  //    Helmet with Ear-Cups & Dark Lowered Tinted Visor, KM-34 Mask & Hose)
  // ---------------------------------------------------------------------------
  const pX = sPos[0], pY = sPos[1], pZ = sPos[2];

  // 6a. Smooth multi-station anatomical torso & sloping shoulder yoke (zero boxy edges!)
  const torsoKey = [
    { y: pY - 0.08, cz: pZ + 0.13, rx: 0.175, rzF: 0.135, rzB: 0.115, s: 2.2 }, // seated waist/pelvis
    { y: pY + 0.04, cz: pZ + 0.11, rx: 0.195, rzF: 0.145, rzB: 0.120, s: 2.3 }, // lower ribcage / vest
    { y: pY + 0.18, cz: pZ + 0.09, rx: 0.228, rzF: 0.148, rzB: 0.122, s: 2.3 }, // broad chest / life preserver
    { y: pY + 0.27, cz: pZ + 0.08, rx: 0.246, rzF: 0.128, rzB: 0.112, s: 2.2 }, // sculpted deltoid shoulder line
    { y: pY + 0.34, cz: pZ + 0.09, rx: 0.155, rzF: 0.100, rzB: 0.096, s: 2.0 }, // smooth sloping trapezius
    { y: pY + 0.39, cz: pZ + 0.11, rx: 0.082, rzF: 0.082, rzB: 0.082, s: 2.0 }  // flight-suit neck collar
  ];
  const torsoDense = resampleStationsCatmullRom(torsoKey, 12);
  const torsoRings = torsoDense.map((st) => {
    const ring = [];
    const exp = 2.0 / st.s;
    for (let c = 0; c < 20; c++) {
      const th = (c / 20) * Math.PI * 2;
      const sn = Math.sin(th), cs = Math.cos(th);
      const lx = Math.sign(sn) * Math.pow(Math.abs(sn), exp) * st.rx;
      const rz = cs >= 0 ? st.rzF : st.rzB;
      const lz = Math.sign(cs) * Math.pow(Math.abs(cs), exp) * rz;
      ring.push([pX + lx, st.y, st.cz + lz]);
    }
    return ring;
  });
  const torsoGeo = loftRingsArcLengthUV(torsoRings, { closeFront: true, closeBack: true, flipWinding: false });
  tubBuckets.ordnanceOlive.push(torsoGeo);

  // Parachute restraint harness straps curving cleanly over pilot chest
  for (const side of [-1, 1]) {
    const strapCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(pX + side * 0.11, pY + 0.33, pZ + 0.04),
      new THREE.Vector3(pX + side * 0.11, pY + 0.24, pZ + 0.22),
      new THREE.Vector3(pX + side * 0.07, pY + 0.06, pZ + 0.25)
    ]);
    addToBucket(tubBuckets, 'accentPanel', new THREE.TubeGeometry(strapCurve, 10, 0.018, 8, false));
  }

  // 6b. Tapered organic flight-suit sleeves (shoulder -> biceps -> elbow -> forearm -> wrist + gloved hand!)
  for (const side of [-1, 1]) {
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(pX + side * 0.215, pY + 0.255, pZ + 0.085),
      new THREE.Vector3(pX + side * 0.235, pY + 0.140, pZ + 0.210),
      new THREE.Vector3(pX + side * 0.220, pY + 0.060, pZ + 0.345),
      side < 0
        ? new THREE.Vector3(-0.325, 0.425, 3.635)
        : new THREE.Vector3(0.015, 0.515, 3.675)
    ]);
    const sleeveGeo = buildTaperedSleeve(armCurve, [0.074, 0.062, 0.054, 0.044, 0.036], 10, 14);
    tubBuckets.ordnanceOlive.push(sleeveGeo);

    // Gloved pilot hand gripping stick (right) & recessed twin throttles (left)
    const handGeo = new THREE.SphereGeometry(0.038, 12, 10);
    handGeo.scale(0.92, 0.86, 1.20);
    addToBucket(
      tubBuckets,
      'darkMetal',
      handGeo,
      side < 0 ? [-0.330, 0.425, 3.65] : [0.005, 0.525, 3.69]
    );
  }

  // 6c. Authentic Russian ZSh-7 glossy white flight helmet with side ear-cups & brow visor housing!
  const helmY = pY + 0.495;
  const helmZ = pZ + 0.125;
  const helmetShell = new THREE.SphereGeometry(0.154, 24, 16);
  addToBucket(tubBuckets, 'ordnanceWhite', helmetShell, [pX, helmY, helmZ], [-0.06, 0, 0], [0.92, 1.03, 1.08]);

  // Sculpted ZSh-7 side acoustic ear-cup fairings & upper visor cover brow ridge
  for (const side of [-1, 1]) {
    const earCup = new THREE.SphereGeometry(0.058, 14, 10);
    addToBucket(tubBuckets, 'ordnanceWhite', earCup, [pX + side * 0.122, helmY - 0.015, helmZ - 0.005], null, [0.58, 1.12, 1.15]);
  }
  const browHousing = new THREE.SphereGeometry(0.160, 18, 10, 0, Math.PI, 0.22, 0.54);
  const browSolid = solidifyShell(browHousing, 0.010);
  addToBucket(tubBuckets, 'ordnanceWhite', browSolid, [pX, helmY + 0.012, helmZ + 0.006], [-0.14, 0, 0]);
  browHousing.dispose();

  // Inner dark pilot balaclava/face recess behind lowered smoked visor
  const faceInner = new THREE.SphereGeometry(0.132, 16, 12);
  addToBucket(tubBuckets, 'darkMetal', faceInner, [pX, helmY - 0.015, helmZ + 0.025], null, [0.88, 0.96, 0.92]);

  // Sleek dark lowered smoked ZSh-7 visor (solidified curved visor tilted down cleanly over eyes!)
  const visorOpen = new THREE.SphereGeometry(0.163, 18, 12, 0, Math.PI, 0.54, 0.66);
  const visorSolid = solidifyShell(visorOpen, 0.007);
  addToBucket(tubBuckets, 'canopyGlass', visorSolid, [pX, helmY - 0.006, helmZ + 0.014], [0.06, 0, 0]);
  visorOpen.dispose();

  // Contoured KM-34 oxygen mask + twin titanium cheek bayonet clips + corrugated hose
  const oxyMask = new THREE.CylinderGeometry(0.036, 0.064, 0.115, 20);
  oxyMask.rotateX(Math.PI * 0.5 + 0.26);
  addToBucket(tubBuckets, 'darkMetal', oxyMask, [pX, helmY - 0.072, helmZ + 0.138]);

  for (const side of [-1, 1]) {
    const clip = makeBeveledExtrude([[-0.012, -0.010], [0.012, -0.010], [0.012, 0.010], [-0.012, 0.010]], 0.048, 0.002, 1, 4);
    addToBucket(tubBuckets, 'titanium', clip, [pX + side * 0.088, helmY - 0.064, helmZ + 0.095], [0, side * 0.55, 0]);
  }

  const hoseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(pX, helmY - 0.105, helmZ + 0.185),
    new THREE.Vector3(pX + 0.065, pY + 0.25, pZ + 0.285),
    new THREE.Vector3(pX + 0.115, pY + 0.14, pZ + 0.235)
  ]);
  addToBucket(tubBuckets, 'darkMetal', new THREE.TubeGeometry(hoseCurve, 14, 0.015, 10, false));

  // ---------------------------------------------------------------------------
  // 7. MERGE BUCKETS BY MATERIAL (8 tub meshes + 4 lid meshes = 12 draw calls total!)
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
    ['ordnanceOlive', mats.ordnanceOlive, false, null],
    ['ordnanceWhite', mats.ordnanceWhite, false, null]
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
