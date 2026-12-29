// =============================================================================
// src/core/materials.js — Cohesive Procedural Aviation PBR Material System
// - Single deterministic heightfield -> Sobel OpenGL normalMap (NoColorSpace, +Y up)
//   + correlated roughnessMap (NoColorSpace) + AO + albedo (SRGBColorSpace)
// - Supports all 4 R&D / Production modes: sketch | clay | wireframe | pbr
// =============================================================================
import * as THREE from 'three';
import { createRng, clamp } from './math_loft.js';

// Generate coherent heightfield (panel seams, flush/raised rivet rows, hatches, brushed grain)
// Returns { albedoSketch, albedoPbr, normalMap, roughnessMap }
function generateAviationSkinMaps(size = 1024, seed = 25029) {
  const rng = createRng(seed);
  const height = new Float32Array(size * size);

  // Base neutral height = 0.5 + subtle brushed aluminum micro-grain & panel oil-canning
  const cols = 8;
  const rows = 8;
  const cellW = size / cols;
  const cellH = size / rows;
  const panelOffset = new Float32Array(cols * rows);
  for (let i = 0; i < panelOffset.length; i++) {
    panelOffset[i] = (rng() - 0.5) * 0.08;
  }

  for (let y = 0; y < size; y++) {
    const gy = Math.min(rows - 1, Math.floor(y / cellH));
    const ly = y - gy * cellH;
    const oilY = Math.sin((ly / cellH) * Math.PI);
    for (let x = 0; x < size; x++) {
      const gx = Math.min(cols - 1, Math.floor(x / cellW));
      const lx = x - gx * cellW;
      const oilX = Math.sin((lx / cellW) * Math.PI);
      const brushed = (Math.sin(x * 0.43 + y * 0.03) * 0.5 + Math.cos(y * 0.71) * 0.5) * 0.014;
      const idx = y * size + x;
      height[idx] = 0.5 + panelOffset[gy * cols + gx] + oilX * oilY * 0.035 + brushed;
    }
  }

  // Carve crisp recessed panel seams (2px dark groove) + secondary inspection hatches
  const carveHLine = (y0, x0, x1, depth) => {
    for (let dy = -1; dy <= 1; dy++) {
      const yy = (y0 + dy + size) % size;
      const w = dy === 0 ? 1.0 : 0.45;
      for (let x = x0; x < x1; x++) {
        const xx = (x + size) % size;
        height[yy * size + xx] -= depth * w;
      }
    }
  };
  const carveVLine = (x0, y0, y1, depth) => {
    for (let dx = -1; dx <= 1; dx++) {
      const xx = (x0 + dx + size) % size;
      const w = dx === 0 ? 1.0 : 0.45;
      for (let y = y0; y < y1; y++) {
        const yy = (y + size) % size;
        height[yy * size + xx] -= depth * w;
      }
    }
  };

  for (let c = 0; c < cols; c++) carveVLine(Math.round(c * cellW), 0, size, 0.34);
  for (let r = 0; r < rows; r++) carveHLine(Math.round(r * cellH), 0, size, 0.34);

  // Add staggered rectangular inspection hatch seams inside selected panels
  for (let h = 0; h < 10; h++) {
    const hx = Math.floor(rng() * (size - 96)) + 24;
    const hy = Math.floor(rng() * (size - 80)) + 24;
    const hw = 44 + Math.floor(rng() * 44);
    const hh = 32 + Math.floor(rng() * 36);
    carveHLine(hy, hx, hx + hw, 0.28);
    carveHLine(hy + hh, hx, hx + hw, 0.28);
    carveVLine(hx, hy, hy + hh, 0.28);
    carveVLine(hx + hw, hy, hy + hh, 0.28);
  }

  // Stamp micro-rivet rows along every panel seam (raised center + subtle countersink ring)
  const stampRivet = (cx, cy) => {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const d2 = dx * dx + dy * dy;
        if (d2 > 4) continue;
        const xx = (cx + dx + size) % size;
        const yy = (cy + dy + size) % size;
        if (d2 <= 1) height[yy * size + xx] += 0.16;
        else height[yy * size + xx] -= 0.06;
      }
    }
  };

  const rivetStep = Math.max(12, Math.round(size / 76));
  for (let c = 0; c < cols; c++) {
    const xBase = Math.round(c * cellW);
    for (let y = 7; y < size; y += rivetStep) {
      stampRivet(xBase + 6, y);
      stampRivet(xBase - 6, y);
    }
  }
  for (let r = 0; r < rows; r++) {
    const yBase = Math.round(r * cellH);
    for (let x = 7; x < size; x += rivetStep) {
      stampRivet(x, yBase + 6);
      stampRivet(x, yBase - 6);
    }
  }

  // 1. SOBEL 3x3 NORMAL MAP (OpenGL tangent-space: +X right, +Y UP, +Z out; THREE.NoColorSpace!)
  const normalData = new Uint8Array(size * size * 4);
  const strength = 2.6;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const tl = height[ym * size + xm];
      const tc = height[ym * size + x];
      const tr = height[ym * size + xp];
      const ml = height[y * size + xm];
      const mr = height[y * size + xp];
      const bl = height[yp * size + xm];
      const bc = height[yp * size + x];
      const br = height[yp * size + xp];

      const dX = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
      // Canvas Y grows downward; invert dY so tangent-space green channel is OpenGL +Y UP!
      const dY = (tl + 2 * tc + tr) - (bl + 2 * bc + br);

      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen; ny *= invLen; nz *= invLen;

      const p = (y * size + x) * 4;
      normalData[p]     = Math.round((nx * 0.5 + 0.5) * 255);
      normalData[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normalData[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normalData[p + 3] = 255;
    }
  }
  const normalMap = new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = 4;
  normalMap.needsUpdate = true;

  // 2. CORRELATED ROUGHNESS MAP (THREE.NoColorSpace: seams rough/matte, rivets & panel centers semi-gloss)
  const roughData = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const h = height[i];
    // Seam dip (h < 0.36) -> matte grime (~0.84), raised rivet (h > 0.58) -> glossy bare metal (~0.24)
    let rVal = 0.42 - (h - 0.5) * 1.15;
    if (h < 0.36) rVal = 0.82;
    const byte = Math.round(clamp(rVal, 0.20, 0.90) * 255);
    const p = i * 4;
    roughData[p] = byte;
    roughData[p + 1] = byte;
    roughData[p + 2] = byte;
    roughData[p + 3] = 255;
  }
  const roughnessMap = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 4;
  roughnessMap.needsUpdate = true;

  // 3. PBR ALBEDO CANVAS TEXTURE (SRGBColorSpace: weathered Russian VVS charcoal-grey aluminum)
  const pbrCanvas = document.createElement('canvas');
  pbrCanvas.width = size;
  pbrCanvas.height = size;
  const pCtx = pbrCanvas.getContext('2d');
  const pImg = pCtx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const h = height[i];
    const base = 76 + (h - 0.5) * 105;
    const grime = h < 0.36 ? -36 : 0;
    const r = clamp(Math.round(base + grime), 18, 225);
    const g = clamp(Math.round(base + 5 + grime), 22, 230);
    const b = clamp(Math.round(base + 12 + grime), 26, 238);
    const p = i * 4;
    pImg.data[p] = r;
    pImg.data[p + 1] = g;
    pImg.data[p + 2] = b;
    pImg.data[p + 3] = 255;
  }
  pCtx.putImageData(pImg, 0, 0);

  // Add subtle deterministic airflow weathering streaks
  for (let i = 0; i < 110; i++) {
    const sx = rng() * size;
    const sy = rng() * size;
    const slen = 36 + rng() * 110;
    const grad = pCtx.createLinearGradient(sx, sy, sx, sy + slen);
    grad.addColorStop(0, 'rgba(12, 16, 22, 0.26)');
    grad.addColorStop(1, 'rgba(12, 16, 22, 0)');
    pCtx.fillStyle = grad;
    pCtx.fillRect(sx, sy, 2 + rng() * 4, slen);
  }
  const albedoPbr = new THREE.CanvasTexture(pbrCanvas);
  albedoPbr.colorSpace = THREE.SRGBColorSpace;
  albedoPbr.wrapS = THREE.RepeatWrapping;
  albedoPbr.wrapT = THREE.RepeatWrapping;
  albedoPbr.anisotropy = 4;

  // 4. R&D SKETCH ALBEDO CANVAS TEXTURE (SRGBColorSpace: warm drafting graphite & ink lines)
  const skCanvas = document.createElement('canvas');
  skCanvas.width = size;
  skCanvas.height = size;
  const sCtx = skCanvas.getContext('2d');
  const sImg = sCtx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const h = height[i];
    let lum = 221 + (h - 0.5) * 44;
    if (h < 0.36) lum = 92; // dark drafting ink seam
    else if (h > 0.60) lum = 138; // subtle graphite rivet dot
    const p = i * 4;
    sImg.data[p] = clamp(Math.round(lum), 35, 242);
    sImg.data[p + 1] = clamp(Math.round(lum - 3), 34, 239);
    sImg.data[p + 2] = clamp(Math.round(lum - 10), 32, 232);
    sImg.data[p + 3] = 255;
  }
  sCtx.putImageData(sImg, 0, 0);
  // Deterministic diagonal pencil hatch strokes
  for (let i = 0; i < 3600; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 6 + rng() * 18;
    sCtx.strokeStyle = `rgba(38, 40, 44, ${(0.018 + rng() * 0.036).toFixed(4)})`;
    sCtx.lineWidth = 0.65;
    sCtx.beginPath();
    sCtx.moveTo(x, y);
    sCtx.lineTo(x + len * 0.85, y + len * 0.36);
    sCtx.stroke();
  }
  const albedoSketch = new THREE.CanvasTexture(skCanvas);
  albedoSketch.colorSpace = THREE.SRGBColorSpace;
  albedoSketch.wrapS = THREE.RepeatWrapping;
  albedoSketch.wrapT = THREE.RepeatWrapping;
  albedoSketch.anisotropy = 4;

  return { albedoSketch, albedoPbr, normalMap, roughnessMap };
}

// Cockpit Instrument Panel CanvasTexture (ADI, airspeed, altimeter, RPM, SPO-15 RWR)
function createCockpitInstrumentsTexture() {
  const w = 512, h = 256;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#181C22';
  ctx.fillRect(0, 0, w, h);

  const drawDial = (cx, cy, r, accent) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#0A0D12';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#4B5563';
    ctx.stroke();

    ctx.strokeStyle = '#E5E7EB';
    ctx.lineWidth = 1.6;
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r * 0.72), cy + Math.sin(a) * (r * 0.72));
      ctx.lineTo(cx + Math.cos(a) * (r * 0.90), cy + Math.sin(a) * (r * 0.90));
      ctx.stroke();
    }
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + r * 0.62, cy - r * 0.34);
    ctx.stroke();
  };

  drawDial(92, 86, 44, '#F59E0B');
  drawDial(198, 86, 50, '#38BDF8');
  drawDial(314, 86, 44, '#22C55E');
  drawDial(420, 86, 40, '#EF4444');
  drawDial(110, 186, 36, '#E5E7EB');
  drawDial(212, 186, 36, '#E5E7EB');
  drawDial(312, 186, 36, '#F59E0B');
  drawDial(412, 186, 36, '#22C55E');

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Create full material library + mode switcher (sketch / clay / wireframe / pbr)
export function createMaterialLibrary(texSize = 1024) {
  const maps = generateAviationSkinMaps(texSize, 25029);
  const cockpitTex = createCockpitInstrumentsTexture();

  const mats = {
    airframe: new THREE.MeshPhysicalMaterial({
      color: 0xD8D5CC,
      map: maps.albedoSketch,
      normalMap: maps.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: maps.roughnessMap,
      roughness: 0.85,
      metalness: 0.06,
      clearcoat: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1
    }),
    airframeBelly: new THREE.MeshPhysicalMaterial({
      color: 0xD6DDE4,
      map: maps.albedoSketch,
      normalMap: maps.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: maps.roughnessMap,
      roughness: 0.82,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1
    }),
    accentPanel: new THREE.MeshPhysicalMaterial({
      color: 0xB8B4AA,
      map: maps.albedoSketch,
      normalMap: maps.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: maps.roughnessMap,
      roughness: 0.78,
      metalness: 0.14,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1
    }),
    dielectricGreen: new THREE.MeshPhysicalMaterial({
      color: 0x2E7D32,
      normalMap: maps.normalMap,
      normalScale: new THREE.Vector2(0.25, 0.25),
      roughness: 0.56,
      metalness: 0.05,
      clearcoat: 0.15
    }),
    titanium: new THREE.MeshPhysicalMaterial({
      color: 0x6A707A,
      normalMap: maps.normalMap,
      normalScale: new THREE.Vector2(0.40, 0.40),
      roughnessMap: maps.roughnessMap,
      roughness: 0.36,
      metalness: 0.82,
      clearcoat: 0.22
    }),
    burntExhaust: new THREE.MeshPhysicalMaterial({
      color: 0x453C36,
      normalMap: maps.normalMap,
      normalScale: new THREE.Vector2(0.50, 0.50),
      roughness: 0.34,
      metalness: 0.92,
      clearcoat: 0.30
    }),
    darkMetal: new THREE.MeshPhysicalMaterial({
      color: 0x2A2E35,
      roughness: 0.46,
      metalness: 0.78
    }),
    canopyGlass: new THREE.MeshPhysicalMaterial({
      color: 0x1D2E3F,
      roughness: 0.06,
      metalness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.58,
      envMapIntensity: 1.9
    }),
    hudGlass: new THREE.MeshPhysicalMaterial({
      color: 0x22C55E,
      emissive: 0x16A34A,
      emissiveIntensity: 0.85,
      roughness: 0.08,
      metalness: 0.15,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide
    }),
    klenOptic: new THREE.MeshPhysicalMaterial({
      color: 0x071216,
      emissive: 0x0B2D28,
      emissiveIntensity: 0.22,
      roughness: 0.05,
      metalness: 0.25,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04
    }),
    cockpitPanel: new THREE.MeshStandardMaterial({
      map: cockpitTex,
      roughness: 0.45,
      metalness: 0.30
    }),
    ordnanceOlive: new THREE.MeshPhysicalMaterial({
      color: 0x626A5B,
      normalMap: maps.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.58,
      metalness: 0.32
    }),
    ordnanceAlum: new THREE.MeshPhysicalMaterial({
      color: 0xC6CFD9,
      normalMap: maps.normalMap,
      normalScale: new THREE.Vector2(0.30, 0.30),
      roughness: 0.28,
      metalness: 0.88,
      clearcoat: 0.28
    }),
    ordnanceWhite: new THREE.MeshPhysicalMaterial({
      color: 0xE2E7EC,
      roughness: 0.36,
      metalness: 0.22,
      clearcoat: 0.35
    }),
    exhaustGlow: new THREE.MeshStandardMaterial({
      color: 0x22262C,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.45,
      metalness: 0.72
    }),
    navRed: new THREE.MeshBasicMaterial({ color: 0xEF4444 }),
    navGreen: new THREE.MeshBasicMaterial({ color: 0x22C55E }),
    lampGlow: new THREE.MeshBasicMaterial({ color: 0xFFF7E0 }),
    edgeLine: new THREE.LineBasicMaterial({
      color: 0x1B1D21,
      transparent: true,
      opacity: 0.72
    })
  };

  function applyMode(mode, scene, lights, edgeLines = [], showEdges = true) {
    const isWire = mode === 'wireframe';
    const setWire = (m, hex) => {
      m.wireframe = isWire;
      if (isWire && hex !== undefined) m.color.setHex(hex);
    };
    const setMat = (m, hex, rough, metal, coat = 0.0) => {
      m.color.setHex(hex);
      m.roughness = rough;
      m.metalness = metal;
      if ('clearcoat' in m) m.clearcoat = coat;
      m.wireframe = false;
    };

    if (mode === 'sketch') {
      if (scene) scene.background = new THREE.Color('#F6F4EF');
      mats.airframe.map = maps.albedoSketch;
      mats.airframeBelly.map = maps.albedoSketch;
      mats.accentPanel.map = maps.albedoSketch;
      setMat(mats.airframe,        0xDCD9D0, 0.86, 0.05, 0.0);
      setMat(mats.airframeBelly,   0xE6E3DA, 0.86, 0.05, 0.0);
      setMat(mats.accentPanel,     0xBCB8AE, 0.82, 0.08, 0.0);
      setMat(mats.dielectricGreen, 0x7D937D, 0.78, 0.04, 0.0);
      setMat(mats.titanium,        0x8A8E96, 0.62, 0.28, 0.0);
      setMat(mats.burntExhaust,    0x5A5E66, 0.72, 0.18, 0.0);
      setMat(mats.darkMetal,       0x3A3C40, 0.76, 0.14, 0.0);
      setMat(mats.ordnanceOlive,   0xC2BEB4, 0.82, 0.06, 0.0);
      setMat(mats.ordnanceAlum,    0xD0CCC2, 0.76, 0.12, 0.0);
      setMat(mats.ordnanceWhite,   0xE2DFD6, 0.78, 0.06, 0.0);
      setMat(mats.canopyGlass,     0x2C3E50, 0.12, 0.12, 0.6);
      mats.canopyGlass.opacity = 0.56;
      setMat(mats.klenOptic,       0x1C282B, 0.14, 0.12, 0.4);
      mats.klenOptic.emissiveIntensity = 0.0;
      mats.exhaustGlow.color.setHex(0x363A40);
      mats.exhaustGlow.emissive.setHex(0x000000);
      mats.exhaustGlow.emissiveIntensity = 0;
      mats.edgeLine.color.setHex(0x1B1D21); mats.edgeLine.opacity = 0.72;
      edgeLines.forEach((l) => { l.visible = showEdges; });
    } else if (mode === 'clay') {
      // Uniform matte sculptural clay override across ALL materials (including InstancedMesh B-8M1 & nozzles!)
      if (scene) scene.background = new THREE.Color('#161922');
      mats.airframe.map = null;
      mats.airframeBelly.map = null;
      mats.accentPanel.map = null;
      setMat(mats.airframe,        0xD4D0C8, 0.78, 0.04, 0.0);
      setMat(mats.airframeBelly,   0xDCD8D0, 0.78, 0.04, 0.0);
      setMat(mats.accentPanel,     0xBCB8B0, 0.76, 0.04, 0.0);
      setMat(mats.dielectricGreen, 0xB8B6AE, 0.78, 0.04, 0.0);
      setMat(mats.titanium,        0xC0BCB4, 0.76, 0.05, 0.0);
      setMat(mats.burntExhaust,    0xAAA69E, 0.80, 0.05, 0.0);
      setMat(mats.darkMetal,       0x8E8A82, 0.82, 0.05, 0.0);
      setMat(mats.ordnanceOlive,   0xC8C4BC, 0.78, 0.04, 0.0);
      setMat(mats.ordnanceAlum,    0xD2CEC6, 0.76, 0.04, 0.0);
      setMat(mats.ordnanceWhite,   0xDCD8D0, 0.76, 0.04, 0.0);
      setMat(mats.canopyGlass,     0x2A323D, 0.24, 0.06, 0.2);
      mats.canopyGlass.opacity = 0.68;
      setMat(mats.klenOptic,       0x6A6862, 0.72, 0.04, 0.0);
      mats.klenOptic.emissiveIntensity = 0.0;
      mats.exhaustGlow.color.setHex(0x88847C);
      mats.exhaustGlow.roughness = 0.82;
      mats.exhaustGlow.metalness = 0.04;
      mats.exhaustGlow.emissive.setHex(0x000000);
      mats.exhaustGlow.emissiveIntensity = 0;
      mats.edgeLine.color.setHex(0x0F172A); mats.edgeLine.opacity = 0.22;
      edgeLines.forEach((l) => { l.visible = showEdges; });
    } else if (mode === 'wireframe') {
      if (scene) scene.background = new THREE.Color('#0B0E15');
      mats.airframe.map = null; mats.airframeBelly.map = null; mats.accentPanel.map = null;
      setWire(mats.airframe, 0xFACC15);
      setWire(mats.airframeBelly, 0xFDE047);
      setWire(mats.accentPanel, 0x38BDF8);
      setWire(mats.dielectricGreen, 0x34D399);
      setWire(mats.titanium, 0xA78BFA);
      setWire(mats.burntExhaust, 0xFB7185);
      setWire(mats.darkMetal, 0x94A3B8);
      setWire(mats.ordnanceOlive, 0xFB923C);
      setWire(mats.ordnanceAlum, 0xFDBA74);
      setWire(mats.ordnanceWhite, 0xFDE68A);
      setWire(mats.canopyGlass, 0x38BDF8);
      setWire(mats.klenOptic, 0x34D399);
      mats.klenOptic.emissiveIntensity = 0.0;
      mats.exhaustGlow.emissive.setHex(0x000000); mats.exhaustGlow.emissiveIntensity = 0;
      edgeLines.forEach((l) => { l.visible = false; });
    } else {
      // Metallic PBR (Russian VVS charcoal-grey aluminum + white belly + green dielectric fin cap + IBL)
      if (scene) scene.background = new THREE.Color('#0D121B');
      mats.airframe.map = maps.albedoPbr;
      mats.airframeBelly.map = maps.albedoPbr;
      mats.accentPanel.map = maps.albedoPbr;
      setMat(mats.airframe,        0x74808E, 0.42, 0.72, 0.26);
      setMat(mats.airframeBelly,   0xCBD4DE, 0.44, 0.56, 0.14);
      setMat(mats.accentPanel,     0x525C68, 0.40, 0.76, 0.22);
      setMat(mats.dielectricGreen, 0x2E7D32, 0.54, 0.06, 0.15);
      setMat(mats.titanium,        0x9AA3B0, 0.26, 0.90, 0.24);
      setMat(mats.burntExhaust,    0x4E4239, 0.30, 0.94, 0.30);
      setMat(mats.darkMetal,       0x1C2026, 0.44, 0.80, 0.08);
      setMat(mats.ordnanceOlive,   0x5A6354, 0.52, 0.36, 0.08);
      setMat(mats.ordnanceAlum,    0xCDD6E0, 0.24, 0.90, 0.30);
      setMat(mats.ordnanceWhite,   0xE4E9EE, 0.32, 0.18, 0.38);
      setMat(mats.canopyGlass,     0x0E1A28, 0.06, 0.18, 1.00);
      mats.canopyGlass.opacity = 0.62;
      setMat(mats.klenOptic,       0x071216, 0.05, 0.25, 1.00);
      mats.klenOptic.emissiveIntensity = 0.22;
      mats.exhaustGlow.color.setHex(0x22262C);
      mats.exhaustGlow.roughness = 0.45;
      mats.exhaustGlow.metalness = 0.72;
      mats.exhaustGlow.emissive.setHex(0xFF6B1A);
      mats.exhaustGlow.emissiveIntensity = 2.4;
      mats.edgeLine.color.setHex(0x090C12); mats.edgeLine.opacity = 0.16;
      edgeLines.forEach((l) => { l.visible = false; });
    }

    Object.values(mats).forEach((m) => { if (m && m.isMaterial) m.needsUpdate = true; });
    if (lights) {
      if (mode === 'sketch') {
        lights.hemi.intensity = 1.05; lights.key.intensity = 1.25; lights.rim.intensity = 0.55;
      } else if (mode === 'pbr') {
        lights.hemi.intensity = 0.85; lights.key.intensity = 1.95; lights.rim.intensity = 1.45;
      } else {
        lights.hemi.intensity = 0.80; lights.key.intensity = 1.35; lights.rim.intensity = 0.95;
      }
    }
  }

  return { mats, maps, applyMode };
}
