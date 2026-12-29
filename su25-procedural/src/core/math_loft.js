// =============================================================================
// src/core/math_loft.js — CAD-Grade Procedural Hard-Surface Geometry Core
// - Superellipse (Lamé) lofting along CatmullRomCurve3 with true arc-length UVs
// - TsAGI SR-16 / NACA airfoils with cosine chord clustering & closed TE (-0.1036)
// - Safe X-mirroring (winding flip + normal recomputation)
// - Shell solidify (normal-offset wall thickness + boundary seam stitching)
// - Beveled ExtrudeGeometry & RoundedBoxGeometry helpers (zero raw BoxGeometry)
// - Safe attribute normalization + mergeGeometries & toCreasedNormals wrappers
// =============================================================================
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

export function lerp(a, b, u) {
  return a + (b - a) * u;
}

// Deterministic Mulberry32 PRNG (strictly zero Math.random usage)
export function createRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Evaluate Lamé superellipse point |x/a|^s + |y/b|^s = 1 with independent upper/lower exponents
// theta = 0 at top (+Y), PI/2 at starboard (+X), PI at bottom (-Y), 3PI/2 at port (-X)
export function superellipsePoint(theta, rx, ryTop, ryBot, sTop = 2.0, sBot = 2.0, spinePinch = 0.0) {
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  const isUpper = cosT >= 0;
  const s = Math.max(1.2, isUpper ? sTop : sBot);
  const exp = 2.0 / s;

  let x = Math.sign(sinT) * Math.pow(Math.abs(sinT), exp) * rx;
  const yMag = Math.pow(Math.abs(cosT), exp) * (isUpper ? ryTop : ryBot);
  const y = isUpper ? yMag : -yMag;

  // Optional dorsal spine narrowing (Su-25 armored turtledeck/spine transition)
  if (isUpper && spinePinch > 0 && cosT > 0.55) {
    const f = (cosT - 0.55) / 0.45;
    x *= (1 - f * f * spinePinch);
  }
  return [x, y];
}

// Generate a single cross-section ring in 3D space (centered at (cx, cy, z))
export function makeSuperellipseRing(station, radialSegs = 48) {
  const {
    z, cx = 0, cy = 0,
    rx, ryTop, ryBot,
    sTop = 2.0, sBot = 2.0,
    spinePinch = 0.0,
    cantRad = 0.0
  } = station;
  const ring = [];
  const tanCant = cantRad !== 0 ? Math.tan(cantRad) : 0;
  for (let i = 0; i < radialSegs; i++) {
    const theta = (i / radialSegs) * Math.PI * 2;
    const [lx, ly] = superellipsePoint(theta, rx, ryTop, ryBot, sTop, sBot, spinePinch);
    // Optional oblique plane cant (e.g. 7 deg Su-25 intake face cant)
    const lz = z + ly * tanCant;
    ring.push([cx + lx, cy + ly, lz]);
  }
  return ring;
}

// Smoothly resample an array of numeric station parameter objects using THREE.CatmullRomCurve3
export function resampleStationsCatmullRom(keyStations, targetCount) {
  if (keyStations.length < 2) return keyStations.slice();
  const keys = Object.keys(keyStations[0]).filter((k) => typeof keyStations[0][k] === 'number');
  const curves = {};

  // Use CatmullRomCurve3 by packing (u, val, 0) per parameter for C1-smooth aviation lofting
  for (const k of keys) {
    const pts = keyStations.map((st, idx) => new THREE.Vector3(
      idx / (keyStations.length - 1),
      st[k],
      0
    ));
    curves[k] = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
  }

  const out = [];
  for (let i = 0; i < targetCount; i++) {
    const t = i / (targetCount - 1);
    const st = {};
    for (const k of keys) {
      st[k] = curves[k].getPoint(t).y;
    }
    out.push(st);
  }
  return out;
}

// Loft closed rings with TRUE ARC-LENGTH UV parameterization (perimeter U + axial V, zero stretch!)
export function loftRingsArcLengthUV(rings, options = {}) {
  const {
    closeFront = false,
    closeBack = false,
    uvScaleU = 0.25,
    uvScaleV = 0.25,
    flipWinding = false
  } = options;

  const numRings = rings.length;
  const segs = rings[0].length;
  const stride = segs + 1; // duplicate seam vertex at col=segs for seamless arc-length UV wrapping

  // 1. Compute cumulative axial arc length along ring centroids
  const centroids = rings.map((ring) => {
    let sx = 0, sy = 0, sz = 0;
    for (let i = 0; i < segs; i++) {
      sx += ring[i][0]; sy += ring[i][1]; sz += ring[i][2];
    }
    return [sx / segs, sy / segs, sz / segs];
  });
  const axialArc = [0];
  for (let r = 1; r < numRings; r++) {
    const c0 = centroids[r - 1];
    const c1 = centroids[r];
    axialArc.push(axialArc[r - 1] + Math.hypot(c1[0] - c0[0], c1[1] - c0[1], c1[2] - c0[2]));
  }

  // 2. Precompute cumulative perimeter arc length for every ring and reference perimeter
  //    Using normalized per-ring arc length × integer uTiles preserves arc-length spacing
  //    within each cross-section while keeping longitudinal seams straight, symmetric,
  //    and 100% seamless at c = segs on tapered hulls, nacelles, and wings!
  const ringPerimArcs = new Array(numRings);
  let refPerim = 0;
  for (let r = 0; r < numRings; r++) {
    const ring = rings[r];
    const perimArc = [0];
    for (let i = 1; i <= segs; i++) {
      const p0 = ring[(i - 1) % segs];
      const p1 = ring[i % segs];
      perimArc.push(perimArc[i - 1] + Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]));
    }
    ringPerimArcs[r] = perimArc;
    if (perimArc[segs] > refPerim) refPerim = perimArc[segs];
  }
  const uTiles = Math.max(1, Math.round(refPerim * uvScaleU));

  const positions = [];
  const uvs = [];
  const indices = [];

  for (let r = 0; r < numRings; r++) {
    const ring = rings[r];
    const perimArc = ringPerimArcs[r];
    const totalPerim = perimArc[segs];
    const vCoord = axialArc[r] * uvScaleV;
    for (let c = 0; c <= segs; c++) {
      const pt = ring[c % segs];
      positions.push(pt[0], pt[1], pt[2]);
      const uNorm = totalPerim > 1e-6 ? perimArc[c] / totalPerim : c / segs;
      const uCoord = uNorm * uTiles;
      uvs.push(uCoord, vCoord);
    }
  }

  for (let r = 0; r < numRings - 1; r++) {
    for (let c = 0; c < segs; c++) {
      const a = r * stride + c;
      const b = r * stride + c + 1;
      const d = (r + 1) * stride + c;
      const e = (r + 1) * stride + c + 1;
      if (!flipWinding) {
        indices.push(a, b, d);
        indices.push(b, e, d);
      } else {
        indices.push(a, d, b);
        indices.push(b, d, e);
      }
    }
  }

  // Optional front pole cap (ring 0)
  if (closeFront) {
    const c0 = centroids[0];
    const centerIdx = positions.length / 3;
    positions.push(c0[0], c0[1], c0[2]);
    uvs.push(0.5 * uTiles, 0);
    for (let c = 0; c < segs; c++) {
      if (!flipWinding) indices.push(centerIdx, c + 1, c);
      else indices.push(centerIdx, c, c + 1);
    }
  }

  // Optional back pole cap (ring numRings - 1)
  if (closeBack) {
    const cLast = centroids[numRings - 1];
    const centerIdx = positions.length / 3;
    const base = (numRings - 1) * stride;
    positions.push(cLast[0], cLast[1], cLast[2]);
    uvs.push(0.5 * uTiles, axialArc[numRings - 1] * uvScaleV);
    for (let c = 0; c < segs; c++) {
      if (!flipWinding) indices.push(centerIdx, base + c, base + c + 1);
      else indices.push(centerIdx, base + c + 1, base + c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Modified TsAGI SR-16 / NACA airfoil thickness distribution with WATERTIGHT closed trailing edge (-0.1036)
export function evalAirfoilPoint(xNorm, thickness, camber = 0.018, maxCamberPos = 0.42) {
  const x = clamp(xNorm, 0, 1);
  // Closed TE polynomial: 0.2969 - 0.1260 - 0.3516 + 0.2843 - 0.1036 = 0.0000 exact!
  const yt = 5 * thickness * (
    0.2969 * Math.sqrt(x)
    - 0.1260 * x
    - 0.3516 * x * x
    + 0.2843 * x * x * x
    - 0.1036 * x * x * x * x
  );
  let yc = 0;
  if (camber !== 0) {
    const p = maxCamberPos;
    if (x < p) yc = (camber / (p * p)) * (2 * p * x - x * x);
    else yc = (camber / ((1 - p) * (1 - p))) * ((1 - 2 * p) + 2 * p * x - x * x);
  }
  return { yt: Math.max(0, yt), yc };
}

// Build cosine-clustered airfoil ring: x = 0.5 * (1 - cos(beta)) concentrates vertices on leading edge!
export function makeAirfoilRingCosine(station, chordHalfSegs = 24, verticalFin = false) {
  const {
    x = 0, y = 0, leadZ = 0,
    chord = 1.0, thickness = 0.108, camber = 0.018,
    twistRad = 0
  } = station;

  const ring = [];
  const cosTw = Math.cos(twistRad);
  const sinTw = Math.sin(twistRad);

  const pushPt = (xNorm, sign) => {
    const { yt, yc } = evalAirfoilPoint(xNorm, thickness, camber);
    const localZ = -xNorm * chord;
    const localN = (yc + sign * yt) * chord;
    // Apply geometric washout/twist about quarter-chord
    const dz = localZ + chord * 0.25;
    const rz = dz * cosTw - localN * sinTw - chord * 0.25;
    const rn = dz * sinTw + localN * cosTw;
    if (!verticalFin) {
      ring.push([x, y + rn, leadZ + rz]);
    } else {
      ring.push([x + rn, y, leadZ + rz]);
    }
  };

  // Upper surface: LE (beta=0) -> TE (beta=PI)
  for (let i = 0; i <= chordHalfSegs; i++) {
    const beta = (i / chordHalfSegs) * Math.PI;
    const xNorm = 0.5 * (1 - Math.cos(beta));
    pushPt(xNorm, +1);
  }
  // Lower surface: TE -> LE (skip duplicate TE and LE endpoints)
  for (let i = chordHalfSegs - 1; i >= 1; i--) {
    const beta = (i / chordHalfSegs) * Math.PI;
    const xNorm = 0.5 * (1 - Math.cos(beta));
    pushPt(xNorm, -1);
  }
  return ring;
}

// Loft a wing/tail/fin airfoil surface from span stations with guaranteed outward normals
export function loftAirfoilSurface(spanStations, chordHalfSegs = 24, options = {}) {
  const {
    verticalFin = false,
    sideSign = 1,
    closeRoot = true,
    closeTip = true,
    uvScaleU = 0.35,
    uvScaleV = 0.35
  } = options;

  const rings = spanStations.map((st) => makeAirfoilRingCosine(st, chordHalfSegs, verticalFin));
  // Outward normal verification:
  //   verticalFin (+Y span, -Z chord on +X face): (-Z) x (+Y) = +X outward => flipWinding=false
  //   starboard wing (+X span, -Z chord on +Y face): (+X) x (-Z) = +Y outward => flipWinding=true
  //   port wing (-X span, -Z chord on +Y face): (-Z) x (-X) = +Y outward => flipWinding=false
  const flipWinding = verticalFin ? false : (sideSign > 0);
  return loftRingsArcLengthUV(rings, {
    closeFront: closeRoot,
    closeBack: closeTip,
    uvScaleU,
    uvScaleV,
    flipWinding
  });
}

// SAFE X-MIRRORING: mirrors X -> -X AND reverses triangle winding (i+1, i+2) + recomputes normals!
export function mirrorGeometryX(sourceGeo) {
  const geo = sourceGeo.clone();
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setX(i, -pos.getX(i));
  }
  pos.needsUpdate = true;

  if (geo.index) {
    const arr = geo.index.array;
    for (let i = 0; i < arr.length; i += 3) {
      const tmp = arr[i + 1];
      arr[i + 1] = arr[i + 2];
      arr[i + 2] = tmp;
    }
    geo.index.needsUpdate = true;
  } else {
    const attrs = Object.keys(geo.attributes);
    for (let i = 0; i < pos.count; i += 3) {
      for (const name of attrs) {
        const attr = geo.attributes[name];
        const itemSize = attr.itemSize;
        for (let k = 0; k < itemSize; k++) {
          const i1 = (i + 1) * itemSize + k;
          const i2 = (i + 2) * itemSize + k;
          const tmp = attr.array[i1];
          attr.array[i1] = attr.array[i2];
          attr.array[i2] = tmp;
        }
        attr.needsUpdate = true;
      }
    }
  }
  geo.computeVertexNormals();
  return geo;
}

// SOLIDIFY SHELL: gives open surfaces (canopy, intake ducts, doors) real wall thickness + stitched rim!
export function solidifyShell(openGeo, thickness = 0.025) {
  const base = openGeo.index ? openGeo.clone() : openGeo.clone();
  if (!base.attributes.normal) base.computeVertexNormals();

  const pos = base.attributes.position;
  const nrm = base.attributes.normal;
  const uv = base.attributes.uv;
  const vCount = pos.count;

  const outPos = new Float32Array(vCount * 2 * 3);
  const outUv = new Float32Array(vCount * 2 * 2);

  for (let i = 0; i < vCount; i++) {
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    const nx = nrm.getX(i), ny = nrm.getY(i), nz = nrm.getZ(i);
    // Outer shell
    outPos[i * 3] = px;
    outPos[i * 3 + 1] = py;
    outPos[i * 3 + 2] = pz;
    // Inner shell offset inward along averaged vertex normal
    const j = i + vCount;
    outPos[j * 3] = px - nx * thickness;
    outPos[j * 3 + 1] = py - ny * thickness;
    outPos[j * 3 + 2] = pz - nz * thickness;

    const u = uv ? uv.getX(i) : 0;
    const v = uv ? uv.getY(i) : 0;
    outUv[i * 2] = u; outUv[i * 2 + 1] = v;
    outUv[j * 2] = u; outUv[j * 2 + 1] = v;
  }

  const srcIdx = base.index
    ? Array.from(base.index.array)
    : Array.from({ length: vCount }, (_, k) => k);

  const outIdx = [];
  const edgeCount = new Map();

  const addEdge = (a, b) => {
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    const prev = edgeCount.get(key);
    if (!prev) edgeCount.set(key, { count: 1, a, b });
    else prev.count += 1;
  };

  for (let i = 0; i < srcIdx.length; i += 3) {
    const a = srcIdx[i], b = srcIdx[i + 1], c = srcIdx[i + 2];
    // Outer face
    outIdx.push(a, b, c);
    // Inner face (reversed winding!)
    outIdx.push(a + vCount, c + vCount, b + vCount);
    addEdge(a, b); addEdge(b, c); addEdge(c, a);
  }

  // Stitch every open boundary edge with a watertight rim quad
  for (const info of edgeCount.values()) {
    if (info.count === 1) {
      const a = info.a, b = info.b;
      const ai = a + vCount, bi = b + vCount;
      outIdx.push(a, ai, b);
      outIdx.push(b, ai, bi);
    }
  }

  const solid = new THREE.BufferGeometry();
  solid.setAttribute('position', new THREE.Float32BufferAttribute(outPos, 3));
  solid.setAttribute('uv', new THREE.Float32BufferAttribute(outUv, 2));
  solid.setIndex(outIdx);
  solid.computeVertexNormals();
  return solid;
}

// Chamfered 2D polygon extrusion (for pylons, control surfaces, antennas, brackets, hatches)
export function makeBeveledExtrude(pts2D, depth, bevel = 0.012, bevelSegments = 2, curveSegments = 12) {
  const shape = new THREE.Shape();
  shape.moveTo(pts2D[0][0], pts2D[0][1]);
  for (let i = 1; i < pts2D.length; i++) {
    shape.lineTo(pts2D[i][0], pts2D[i][1]);
  }
  shape.closePath();

  const b = Math.min(bevel, depth * 0.35);
  const coreDepth = Math.max(0.002, depth - b * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: coreDepth,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments,
    curveSegments
  });
  geo.translate(0, 0, -coreDepth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

// Hard-surface rounded/chamfered plate (strictly replaces raw THREE.BoxGeometry!)
export function makeBeveledPanel(width, height, depth, radius = 0.012, segments = 3) {
  const r = Math.min(radius, width * 0.35, height * 0.35, depth * 0.35);
  const geo = new RoundedBoxGeometry(width, height, depth, segments, Math.max(0.001, r));
  geo.computeVertexNormals();
  return geo;
}

// Normalize attributes (position, normal, uv) & convert to uniform non-indexed buffer for safe merging
export function normalizeForMerge(sourceGeo) {
  const g = sourceGeo.index ? sourceGeo.toNonIndexed() : sourceGeo.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const count = g.attributes.position.count;
    const uvArr = new Float32Array(count * 2);
    const pos = g.attributes.position;
    for (let i = 0; i < count; i++) {
      uvArr[i * 2] = pos.getZ(i) * 0.25;
      uvArr[i * 2 + 1] = pos.getX(i) * 0.25 + pos.getY(i) * 0.25;
    }
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
  }
  // Keep strictly identical attribute set so mergeGeometries never returns null!
  for (const attrName of Object.keys(g.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      g.deleteAttribute(attrName);
    }
  }
  g.clearGroups();
  return g;
}

export function safeMergeGeometries(geometries) {
  const valid = geometries.filter((g) => g && g.attributes && g.attributes.position && g.attributes.position.count > 0);
  if (valid.length === 0) {
    throw new Error('safeMergeGeometries: no valid geometries provided');
  }
  const normalized = valid.map((g) => normalizeForMerge(g));
  const merged = mergeGeometries(normalized, false);
  normalized.forEach((g) => g.dispose());
  if (!merged) {
    throw new Error('safeMergeGeometries: mergeGeometries returned null');
  }
  return merged;
}

export function applyCreasedNormals(geo, creaseAngleDeg = 32) {
  const creased = toCreasedNormals(geo, (creaseAngleDeg * Math.PI) / 180);
  return creased;
}

// Accurate runtime triangle & draw-call counters (supports Mesh & InstancedMesh)
export function countStats(root) {
  let tris = 0;
  let meshes = 0;
  root.traverse((obj) => {
    if (obj.isInstancedMesh && obj.geometry) {
      const g = obj.geometry;
      const baseTris = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
      tris += baseTris * obj.count;
      meshes += 1;
    } else if (obj.isMesh && obj.geometry) {
      const g = obj.geometry;
      tris += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
      meshes += 1;
    }
  });
  return { tris: Math.round(tris), meshes };
}
