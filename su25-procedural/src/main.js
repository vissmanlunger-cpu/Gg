// =============================================================================
// src/main.js — Su-25 Frogfoot Studio Scene, IBL/PMREM, Interactive UI & Colab v5 Contract
// Supports:
//   - 4 Rendering Modes: R&D Sketch / Clay / Wireframe / Metallic PBR (RoomEnvironment IBL)
//   - Interactive Tablet Chrome Inspector: 9-part visibility, Explode 0-100%, Wing Mechanization,
//     Contour Edges, Auto-Spin & 6 studio camera presets
//   - Strict Google Colab v5 Render Contract: 1080x1920, pixelRatio=1, preserveDrawingBuffer: true,
//     deterministic window.renderAt(t, words), window.__SCENE_READY__ = true,
//     !window.__COLAB_RENDER__ preview guard, 4-act choreographed showcase with zero dead frames
// =============================================================================
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { DATUMS } from './core/datums.js';
import { createMaterialLibrary } from './core/materials.js';
import { buildSu25Assembly } from './assembly.js';

function smoothstep01(x) {
  const c = x < 0 ? 0 : (x > 1 ? 1 : x);
  return c * c * (3 - 2 * c);
}

function mix3(a, b, u, out) {
  out.set(
    a[0] + (b[0] - a[0]) * u,
    a[1] + (b[1] - a[1]) * u,
    a[2] + (b[2] - a[2]) * u
  );
  return out;
}

const CAMERA_PRESETS = {
  concept:  { pos: [11.2, 4.6, 12.0],  target: [0.0, 0.35, 0.4] },
  cockpit:  { pos: [2.85, 1.85, 5.85], target: [0.0, 0.68, 3.55] },
  side:     { pos: [16.8, 0.95, 0.2],  target: [0.0, 0.45, 0.0] },
  top:      { pos: [0.0, 19.5, 0.25],  target: [0.0, 0.20, 0.0] },
  rear:     { pos: [-8.6, 2.8, -11.4], target: [0.0, 0.35, -2.0] },
  ordnance: { pos: [7.6, -1.05, 6.2],  target: [2.2, -0.35, 0.4] }
};

(function initSu25Studio() {
  const isColab = Boolean(window.__COLAB_RENDER__);
  if (isColab) {
    document.body.classList.add('colab-render');
  }

  const errorBox = document.getElementById('errorBox');
  function showError(err) {
    if (errorBox) {
      errorBox.style.display = 'block';
      errorBox.textContent = `WebGL Studio Error: ${err && err.message ? err.message : String(err)}`;
    }
    console.error(err);
  }

  try {
    const canvas = document.getElementById('webgl-canvas');
    const width = isColab ? 1080 : window.innerWidth;
    const height = isColab ? 1920 : window.innerHeight;

    // -------------------------------------------------------------------------
    // 1. RENDERER (strictly preserveDrawingBuffer: true & antialias: true!)
    // -------------------------------------------------------------------------
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(isColab ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // -------------------------------------------------------------------------
    // 2. SCENE, PROCEDURAL PMREM / RoomEnvironment IBL & STUDIO LIGHTING RIG
    // -------------------------------------------------------------------------
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#F6F4EF');

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(isColab ? 56 : 38, width / height, 0.15, 220);
    camera.position.set(...CAMERA_PRESETS.concept.pos);

    const lights = {
      hemi: new THREE.HemisphereLight(0xFFFDF8, 0x364152, 1.05),
      key: new THREE.DirectionalLight(0xFFF6EA, 1.35),
      rim: new THREE.DirectionalLight(0x93C5FD, 0.65),
      fill: new THREE.DirectionalLight(0xE2E8F0, 0.35)
    };
    lights.key.position.set(14, 18, 12);
    lights.key.castShadow = true;
    lights.key.shadow.mapSize.set(2048, 2048);
    lights.key.shadow.camera.near = 2;
    lights.key.shadow.camera.far = 48;
    lights.key.shadow.camera.left = -11;
    lights.key.shadow.camera.right = 11;
    lights.key.shadow.camera.top = 11;
    lights.key.shadow.camera.bottom = -11;
    lights.key.shadow.bias = -0.0005;
    lights.rim.position.set(-14, 9, -14);
    lights.fill.position.set(-8, -6, 10);
    scene.add(lights.hemi, lights.key, lights.rim, lights.fill);

    // Subtle studio floor shadow catcher & CAD polar drafting ring (y = -2.45 clears 100% Explode!)
    const floorGroup = new THREE.Group();
    floorGroup.name = 'studio_floor_helpers';
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(46, 46),
      new THREE.ShadowMaterial({ opacity: 0.18 })
    );
    shadowPlane.rotation.x = -Math.PI * 0.5;
    shadowPlane.position.y = -2.45;
    shadowPlane.receiveShadow = true;
    floorGroup.add(shadowPlane);

    const gridHelper = new THREE.PolarGridHelper(11.5, 12, 5, 64, 0x8E939B, 0xB8BDC4);
    gridHelper.position.y = -2.445;
    gridHelper.material.transparent = true;
    gridHelper.material.opacity = 0.24;
    floorGroup.add(gridHelper);
    scene.add(floorGroup);

    // -------------------------------------------------------------------------
    // 3. BUILD PROCEDURAL MATERIALS & 9-PART MODULAR SU-25 ASSEMBLY
    // -------------------------------------------------------------------------
    const matLib = createMaterialLibrary();
    const assembly = buildSu25Assembly(matLib);
    scene.add(assembly.root);
    window.__SU25_ASSEMBLY__ = assembly;

    // -------------------------------------------------------------------------
    // 4. POST-PROCESSING (EffectComposer + Subtle UnrealBloomPass + OutputPass)
    // -------------------------------------------------------------------------
    const composer = new EffectComposer(renderer);
    composer.setSize(width, height);
    const renderPass = new RenderPass(scene, camera);
    const bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.0, 0.55, 0.88);
    const outputPass = new OutputPass();
    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(outputPass);

    // -------------------------------------------------------------------------
    // 5. STUDIO UI STATE & MODE CONTROLLER
    // -------------------------------------------------------------------------
    const uiState = {
      mode: isColab ? 'sketch' : 'sketch',
      explode: 0.0,
      mechanicsEnabled: true,
      showEdges: true,
      autoSpin: false,
      activeCam: 'concept',
      camLerp: 1.0,
      camStartPos: new THREE.Vector3(...CAMERA_PRESETS.concept.pos),
      camStartTarget: new THREE.Vector3(...CAMERA_PRESETS.concept.target),
      camGoalPos: new THREE.Vector3(...CAMERA_PRESETS.concept.pos),
      camGoalTarget: new THREE.Vector3(...CAMERA_PRESETS.concept.target)
    };

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = !isColab;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2.6;
    controls.maxDistance = 42.0;
    controls.target.set(...CAMERA_PRESETS.concept.target);
    controls.update();

    function setVisualMode(mode) {
      uiState.mode = mode;
      matLib.applyMode(mode, scene, lights, assembly.edgeLines, uiState.showEdges);

      // Bloom active only in PBR & Wireframe so R&D Sketch paper remains razor sharp!
      if (mode === 'pbr') {
        bloomPass.strength = 0.32;
        bloomPass.threshold = 0.84;
        renderer.toneMappingExposure = 1.12;
        gridHelper.material.opacity = 0.14;
      } else if (mode === 'wireframe') {
        bloomPass.strength = 0.42;
        bloomPass.threshold = 0.62;
        renderer.toneMappingExposure = 1.05;
        gridHelper.material.opacity = 0.10;
      } else if (mode === 'clay') {
        bloomPass.strength = 0.0;
        renderer.toneMappingExposure = 1.02;
        gridHelper.material.opacity = 0.16;
      } else {
        bloomPass.strength = 0.0;
        renderer.toneMappingExposure = 1.04;
        gridHelper.material.opacity = 0.24;
      }

      if (!isColab) {
        const isDark = mode !== 'sketch';
        document.body.style.background = isDark ? '#0D121B' : '#F6F4EF';
        const glassEls = [
          document.getElementById('titleCard'),
          document.getElementById('modeBar'),
          document.getElementById('toggleInspectorBtn'),
          document.getElementById('inspectorPanel'),
          document.getElementById('camBar')
        ];
        for (const el of glassEls) {
          if (!el) continue;
          el.classList.toggle('glass-dark', isDark);
          el.classList.toggle('glass-light', !isDark);
        }
        document.querySelectorAll('.mode-btn').forEach((btn) => {
          const on = btn.dataset.mode === mode;
          btn.classList.toggle('active-light', on && !isDark);
          btn.classList.toggle('active-dark', on && isDark);
        });
        document.querySelectorAll('.cam-btn').forEach((btn) => {
          const on = btn.dataset.cam === uiState.activeCam;
          btn.classList.toggle('active-light', on && !isDark);
          btn.classList.toggle('active-dark', on && isDark);
        });
      }
    }

    // -------------------------------------------------------------------------
    // 6. POPULATE TABLET INTERACTIVE UI (Stats, 9-Part Inspector, Sliders, Cameras)
    // -------------------------------------------------------------------------
    const statsLine = document.getElementById('statsLine');
    if (statsLine) {
      statsLine.textContent = `${assembly.stats.total.tris.toLocaleString('ru-RU')} треуг. · ${assembly.stats.total.meshes} draw calls · ${assembly.partOrder.length} узлов · ${DATUMS.DIMENSIONS.lengthWithPitot}м`;
    }

    const layerList = document.getElementById('layerList');
    if (layerList) {
      for (const key of assembly.partOrder) {
        const p = assembly.parts[key];
        const row = document.createElement('label');
        row.className = 'insp-row';
        row.style.cursor = 'pointer';
        const left = document.createElement('span');
        left.innerHTML = `${p.label} <span class="mono" style="opacity:0.55;font-size:10px;">(${(p.stats.tris / 1000).toFixed(1)}k)</span>`;
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = true;
        cb.addEventListener('change', () => assembly.setPartVisibility(key, cb.checked));
        row.appendChild(left);
        row.appendChild(cb);
        layerList.appendChild(row);
      }
    }

    const toggleInspBtn = document.getElementById('toggleInspectorBtn');
    const inspPanel = document.getElementById('inspectorPanel');
    const inspArrow = document.getElementById('inspectorArrow');
    if (toggleInspBtn && inspPanel) {
      toggleInspBtn.addEventListener('click', () => {
        const open = inspPanel.classList.toggle('open');
        if (inspArrow) inspArrow.textContent = open ? '▾' : '▸';
      });
    }

    const explodeSlider = document.getElementById('explodeSlider');
    const explodeVal = document.getElementById('explodeVal');
    if (explodeSlider) {
      explodeSlider.addEventListener('input', () => {
        const pct = Number(explodeSlider.value);
        uiState.explode = pct / 100;
        if (explodeVal) explodeVal.textContent = `${pct}%`;
        assembly.setExplode(uiState.explode);
      });
    }

    const mechanicsToggle = document.getElementById('mechanicsToggle');
    if (mechanicsToggle) {
      mechanicsToggle.addEventListener('change', () => {
        uiState.mechanicsEnabled = mechanicsToggle.checked;
      });
    }

    const edgesToggle = document.getElementById('edgesToggle');
    if (edgesToggle) {
      edgesToggle.addEventListener('change', () => {
        uiState.showEdges = edgesToggle.checked;
        setVisualMode(uiState.mode);
      });
    }

    const spinToggle = document.getElementById('spinToggle');
    if (spinToggle) {
      spinToggle.addEventListener('change', () => {
        uiState.autoSpin = spinToggle.checked;
      });
    }

    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => setVisualMode(btn.dataset.mode));
    });

    document.querySelectorAll('.cam-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = CAMERA_PRESETS[btn.dataset.cam];
        if (!preset) return;
        uiState.activeCam = btn.dataset.cam;
        uiState.camStartPos.copy(camera.position);
        uiState.camStartTarget.copy(controls.target);
        uiState.camGoalPos.set(...preset.pos);
        uiState.camGoalTarget.set(...preset.target);
        uiState.camLerp = 0.0;
        setVisualMode(uiState.mode);
      });
    });

    controls.addEventListener('start', () => {
      uiState.camLerp = 1.0; // user touch/drag takes immediate priority
    });

    if (!isColab) {
      window.addEventListener('resize', () => {
        const nw = window.innerWidth;
        const nh = window.innerHeight;
        camera.aspect = nw / nh;
        camera.updateProjectionMatrix();
        renderer.setSize(nw, nh, false);
        composer.setSize(nw, nh);
      });
    }

    // -------------------------------------------------------------------------
    // 7. DETERMINISTIC RENDER ENGINE: window.renderAt(t, words)
    //    - In Colab v5 mode: 4-act choreographed 9:16 vertical breakdown (zero dead frames!)
    //    - In Interactive Chrome mode: live interactive studio with deterministic mechanics
    // -------------------------------------------------------------------------
    const colabProgressBar = document.getElementById('colabProgressBar');
    const colabModeLabel = document.getElementById('colabModeLabel');
    const colabTimeLabel = document.getElementById('colabTimeLabel');
    const colabPhaseLabel = document.getElementById('colabPhaseLabel');
    const colabStatsLabel = document.getElementById('colabStatsLabel');
    if (colabStatsLabel) {
      colabStatsLabel.textContent = `${(assembly.stats.total.tris / 1000).toFixed(1)}K TRIS · ${assembly.stats.total.meshes} DC · 15.53M`;
    }

    const _camPos = new THREE.Vector3();
    const _camLook = new THREE.Vector3();
    let lastColabMode = '';

    function renderColabChoreography(t) {
      const dur = typeof window.DURATION === 'number' && window.DURATION > 0 ? window.DURATION : 16.0;
      const p = Math.max(0, Math.min(1, t / dur));

      let targetMode = 'sketch';
      let modeTitle = '01 // R&D SKETCH CAD';
      let phaseTag = 'CANOPY & KLEN-PS';
      let explodeAmt = 0.0;
      let mechAmt = 0.0;
      let canopyAmt = 0.0;
      let aileronVal = 0.0;
      let rudderVal = 0.0;
      let bankZ = 0.0;

      if (p < 0.25) {
        // ACT 1 (0..25%): R&D Sketch — Hero front-3/4 nose push-in & starboard canopy reveal
        const u = smoothstep01(p / 0.25);
        targetMode = 'sketch';
        modeTitle = '01 // R&D SKETCH CAD';
        phaseTag = 'NOSE · KLEN-PS · K-36L';
        canopyAmt = Math.sin(u * Math.PI) * 0.88;
        mix3([13.5, 4.4, 15.2], [7.8, 2.5, 11.4], u, _camPos);
        mix3([0.0, 0.35, 1.4], [0.0, 0.55, 3.2], u, _camLook);
        bankZ = Math.sin(u * Math.PI) * 0.04;
      } else if (p < 0.50) {
        // ACT 2 (25..50%): Clay Shader — Smooth Explode Breakdown of all 9 modular assemblies
        const u = smoothstep01((p - 0.25) / 0.25);
        targetMode = 'clay';
        modeTitle = '02 // CLAY ASSEMBLY';
        phaseTag = 'EXPLODE 9 MODULES';
        explodeAmt = Math.sin(u * Math.PI) * 0.82;
        mix3([20.5, 4.8, 11.2], [21.0, 6.2, -7.8], u, _camPos);
        mix3([0.0, 0.25, 0.2], [0.0, 0.30, -0.4], u, _camLook);
      } else if (p < 0.72) {
        // ACT 3 (50..72%): Glowing Wireframe Topology — Full Wing Mechanization + Crocodile Airbrakes!
        const u = smoothstep01((p - 0.50) / 0.22);
        targetMode = 'wireframe';
        modeTitle = '03 // TOPOLOGY MESH';
        phaseTag = 'SLATS · FLAPS · AIRBRAKES';
        mechAmt = Math.sin(u * Math.PI * 0.85);
        aileronVal = Math.sin(u * Math.PI * 2) * 0.75;
        rudderVal = Math.sin(u * Math.PI * 2) * 0.55;
        mix3([14.2, 4.8, -11.4], [12.4, 7.2, -9.2], u, _camPos);
        mix3([1.4, 0.30, -1.2], [0.2, 0.55, -1.6], u, _camLook);
      } else {
        // ACT 4 (72..100%): Full Metallic PBR + IBL — Rear nozzles -> Low Ordnance -> High Top-Down Outro
        const u = smoothstep01((p - 0.72) / 0.28);
        targetMode = 'pbr';
        modeTitle = '04 // METALLIC PBR IBL';
        phaseTag = 'R-95SH · 10 HARDPOINTS';
        mechAmt = (1 - u) * 0.35;
        bankZ = Math.sin(u * Math.PI) * -0.14;
        if (u < 0.52) {
          const u1 = smoothstep01(u / 0.52);
          mix3([-12.4, 3.2, -14.2], [13.2, 1.8, 12.2], u1, _camPos);
          mix3([0.0, 0.20, -1.2], [0.0, -0.10, 0.4], u1, _camLook);
        } else {
          const u2 = smoothstep01((u - 0.52) / 0.48);
          mix3([13.2, 1.8, 12.2], [6.4, 24.5, 7.8], u2, _camPos);
          mix3([0.0, -0.10, 0.4], [0.0, 0.25, 0.0], u2, _camLook);
        }
      }

      if (targetMode !== lastColabMode) {
        setVisualMode(targetMode);
        lastColabMode = targetMode;
      }

      assembly.root.rotation.set(0, 0, bankZ);
      assembly.update(t, {
        explode: explodeAmt,
        mech: mechAmt,
        canopyOpen: canopyAmt,
        aileron: aileronVal,
        rudder: rudderVal,
        throttle: targetMode === 'pbr' ? 1.0 : 0.45
      });

      camera.position.copy(_camPos);
      camera.lookAt(_camLook);

      if (colabProgressBar) colabProgressBar.style.width = `${(p * 100).toFixed(2)}%`;
      if (colabModeLabel) colabModeLabel.textContent = modeTitle;
      if (colabTimeLabel) colabTimeLabel.textContent = `${t.toFixed(2).padStart(5, '0')}s`;
      if (colabPhaseLabel) colabPhaseLabel.textContent = phaseTag;
    }

    function renderInteractiveFrame(t) {
      if (uiState.camLerp < 1.0) {
        uiState.camLerp = Math.min(1.0, uiState.camLerp + 0.065);
        const e = smoothstep01(uiState.camLerp);
        camera.position.lerpVectors(uiState.camStartPos, uiState.camGoalPos, e);
        controls.target.lerpVectors(uiState.camStartTarget, uiState.camGoalTarget, e);
      }
      if (uiState.autoSpin) {
        const ang = 0.0045;
        const dx = camera.position.x - controls.target.x;
        const dz = camera.position.z - controls.target.z;
        const c = Math.cos(ang), s = Math.sin(ang);
        camera.position.x = controls.target.x + dx * c - dz * s;
        camera.position.z = controls.target.z + dx * s + dz * c;
      }
      controls.update();

      const mechWave = uiState.mechanicsEnabled ? 0.5 - 0.5 * Math.cos(t * 0.72) : 0.0;
      const canopyWave = uiState.mechanicsEnabled ? Math.max(0, Math.sin(t * 0.42)) * 0.85 : 0.0;
      const ailWave = uiState.mechanicsEnabled ? Math.sin(t * 1.35) * 0.65 : 0.0;

      assembly.update(t, {
        explode: uiState.explode,
        mech: mechWave,
        canopyOpen: canopyWave,
        aileron: ailWave,
        rudder: uiState.mechanicsEnabled ? Math.sin(t * 0.9) * 0.4 : 0,
        throttle: uiState.mode === 'pbr' ? 1.0 : 0.5
      });
    }

    window.renderAt = function renderAt(t, _words) {
      const safeT = typeof t === 'number' && Number.isFinite(t) ? t : 0;
      if (window.__COLAB_RENDER__) {
        renderColabChoreography(safeT);
      } else {
        renderInteractiveFrame(safeT);
      }
      composer.render();
    };

    // Initialize default mode & render frame 0 synchronously before signaling ready
    setVisualMode(uiState.mode);
    window.renderAt(0, window.WORDS);
    window.__SCENE_READY__ = true;

    // Auto-preview loop ONLY when viewing interactively in browser (!window.__COLAB_RENDER__)
    if (!window.__COLAB_RENDER__) {
      const t0 = performance.now();
      const tick = (now) => {
        const elapsed = (now - t0) / 1000;
        window.renderAt(elapsed, window.WORDS);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
  } catch (err) {
    showError(err);
  }
})();
