#!/usr/bin/env python3
"""
tools/build_bundle.py — Pure Python 3.12+ zero-dependency ES module bundler for su25-procedural.
Bundles src/core/*.js + src/parts/*.js + src/assembly.js + src/main.js into a single
standalone dist/scene.html compatible with Chrome on Android tablet & Google Colab v5
(window.renderAt(t, words), window.__SCENE_READY__, preserveDrawingBuffer: true).
"""
import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST_HTML = ROOT / "dist" / "scene.html"

ORDERED_MODULES = [
    "src/core/datums.js",
    "src/core/math_loft.js",
    "src/core/materials.js",
    "src/parts/fuselage.js",
    "src/parts/cockpit.js",
    "src/parts/wings.js",
    "src/parts/wing_mech.js",
    "src/parts/engines.js",
    "src/parts/tail.js",
    "src/parts/pylons.js",
    "src/parts/ordnance.js",
    "src/parts/details.js",
    "src/assembly.js",
    "src/main.js",
]

IMPORT_RE = re.compile(r"^\s*import\s+([\s\S]+?)\s+from\s+['\"]([^'\"]+)['\"];?\s*$", re.MULTILINE)
EXPORT_DEFAULT_RE = re.compile(r"^\s*export\s+default\s+[^;]+;?\s*$", re.MULTILINE)
EXPORT_PREFIX_RE = re.compile(r"^(\s*)export\s+(?=(?:const|let|var|function|class|async\s+function)\b)", re.MULTILINE)


def collect_and_strip_module(rel_path: str, src: str, cdn_imports: dict[str, set[str]], ns_imports: dict[str, str]) -> str:
    """Extract CDN Three.js imports, drop local relative imports, and strip export keywords."""
    def handle_import(match: re.Match) -> str:
        clause = match.group(1).strip()
        target = match.group(2).strip()
        if target.startswith(".") or target.startswith("/"):
            # Local module import — stripped because all modules are bundled into one scope
            return ""
        # External CDN module (e.g. 'three' or 'three/addons/...')
        m_ns = re.match(r"^\*\s+as\s+(\w+)$", clause)
        if m_ns:
            ns_imports[target] = m_ns.group(1)
            return ""
        m_named = re.match(r"^\{([\s\S]+)\}$", clause)
        if m_named:
            names = [n.strip() for n in m_named.group(1).split(",") if n.strip()]
            cdn_imports.setdefault(target, set()).update(names)
            return ""
        # Default import fallback
        ns_imports[target] = f"__DEFAULT__:{clause}"
        return ""

    body = IMPORT_RE.sub(handle_import, src)
    body = EXPORT_DEFAULT_RE.sub("", body)
    body = EXPORT_PREFIX_RE.sub(r"\1", body)
    return f"// ==================== MODULE: {rel_path} ====================\n{body.strip()}\n"


def check_top_level_collisions(chunks_with_paths: list[tuple[str, str]]) -> list[str]:
    seen: dict[str, str] = {}
    errs: list[str] = []
    for rel, chunk in chunks_with_paths:
        for line in chunk.splitlines():
            m = re.match(r"^(const|let|var|function|class)\s+(\w+)\b", line)
            if not m:
                continue
            name = m.group(2)
            if name in seen:
                errs.append(f"Top-level identifier collision '{name}' in {rel} (already declared in {seen[name]})")
            else:
                seen[name] = rel
        if re.search(r"^\s*import\s+", chunk, re.MULTILINE):
            errs.append(f"Unstripped import statement remaining in {rel}")
    return errs


def render_cdn_imports(cdn_imports: dict[str, set[str]], ns_imports: dict[str, str]) -> str:
    lines = []
    # Always put 'three' namespace import first if present
    if "three" in ns_imports:
        lines.append(f"import * as {ns_imports['three']} from 'three';")
    for mod, alias in sorted(ns_imports.items()):
        if mod == "three":
            continue
        if alias.startswith("__DEFAULT__:"):
            lines.append(f"import {alias.split(':', 1)[1]} from '{mod}';")
        else:
            lines.append(f"import * as {alias} from '{mod}';")
    for mod, names in sorted(cdn_imports.items()):
        sorted_names = ", ".join(sorted(names))
        lines.append(f"import {{ {sorted_names} }} from '{mod}';")
    return "\n".join(lines)


HTML_TEMPLATE = """<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<title>Su-25 Frogfoot — High-Poly Modular Procedural Assembly (Three.js r170)</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600;700&display=swap" rel="stylesheet" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: #F6F4EF;
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
    user-select: none;
    -webkit-user-select: none;
    touch-action: none;
  }
  .mono { font-family: 'JetBrains Mono', 'DejaVu Sans Mono', monospace; }
  #viewport { position: fixed; inset: 0; width: 100%; height: 100%; cursor: grab; }
  #viewport:active { cursor: grabbing; }
  #webgl-canvas { display: block; width: 100%; height: 100%; }

  .glass-light {
    background: rgba(246, 244, 239, 0.88);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    border: 1px solid rgba(28, 28, 30, 0.14);
    color: #18181B;
  }
  .glass-dark {
    background: rgba(12, 16, 24, 0.84);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    border: 1px solid rgba(255, 255, 255, 0.14);
    color: #F4F4F5;
  }
  .ui-bar {
    position: fixed;
    z-index: 20;
    pointer-events: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  #topBar { top: 12px; left: 12px; right: 12px; }
  #bottomBar { bottom: 12px; left: 12px; right: 12px; }
  .panel {
    pointer-events: auto;
    border-radius: 12px;
    padding: 8px 12px;
    box-shadow: 0 4px 16px rgba(0,0,0,0.08);
  }
  .btn-group {
    pointer-events: auto;
    border-radius: 12px;
    padding: 4px;
    display: flex;
    gap: 4px;
    overflow-x: auto;
    max-width: 100%;
  }
  button.pill {
    border: none;
    background: transparent;
    color: inherit;
    padding: 6px 10px;
    border-radius: 8px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }
  button.pill.active-light { background: #18181B; color: #FFFFFF; }
  button.pill.active-dark { background: #F59E0B; color: #09090B; }

  #inspectorWrap {
    position: fixed;
    top: 72px;
    right: 12px;
    z-index: 20;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8px;
    pointer-events: none;
  }
  #inspectorPanel {
    width: 264px;
    max-height: 64vh;
    overflow-y: auto;
    padding: 12px;
    display: none;
    font-size: 12px;
  }
  #inspectorPanel.open { display: block; }
  .insp-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 0;
  }
  .insp-sep {
    margin: 8px 0;
    border-top: 1px solid rgba(128,128,128,0.22);
  }
  input[type="range"] { width: 100%; accent-color: #F59E0B; cursor: pointer; }
  input[type="checkbox"] { width: 16px; height: 16px; accent-color: #F59E0B; cursor: pointer; }

  /* Hide interactive chrome automatically during Colab v5 headless video render */
  body.colab-render #topBar,
  body.colab-render #inspectorWrap,
  body.colab-render #bottomBar { display: none !important; }

  #colabHud {
    display: none;
    position: fixed;
    left: 108px;
    right: 108px;
    top: 205px;
    bottom: 380px;
    pointer-events: none;
    z-index: 25;
  }
  body.colab-render #colabHud { display: flex; flex-direction: column; justify-content: space-between; }
  #colabProgressWrap { width: 100%; height: 2px; background: rgba(245,247,250,0.16); }
  #colabProgressBar { width: 0%; height: 2px; background: #FF6B35; }
  #colabTopRow {
    margin-top: 14px;
    display: flex;
    justify-content: space-between;
    font-size: 20px;
    font-weight: 600;
    letter-spacing: 0.14em;
    color: rgba(245,247,250,0.82);
  }
  #colabBottomRow {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    padding: 18px 24px;
    border-radius: 18px;
    background: rgba(10, 14, 22, 0.65);
    border: 1px solid rgba(245,247,250,0.16);
    color: #F5F7FA;
  }
  #errorBox {
    display: none;
    position: fixed;
    left: 24px; right: 24px; top: 88px;
    padding: 16px;
    border-radius: 12px;
    background: rgba(20, 10, 12, 0.94);
    border: 1px solid #EF4444;
    color: #FCA5A5;
    font-size: 13px;
    z-index: 99;
  }
</style>

<script>
  window.__SCENE_READY__ = false;
  if (typeof window.DURATION !== 'number' || !(window.DURATION > 0)) window.DURATION = 16.0;
  if (!Array.isArray(window.WORDS)) window.WORDS = [];
</script>

<script type="importmap">
{
  "imports": {
    "three": "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js",
    "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/"
  }
}
</script>
</head>
<body>
  <div id="viewport"><canvas id="webgl-canvas"></canvas></div>

  <header id="topBar" class="ui-bar">
    <div id="titleCard" class="panel glass-light">
      <div class="mono" style="font-size:12px;font-weight:700;letter-spacing:0.08em;">SU-25 FROGFOOT // MODULAR CAD ASSEMBLY</div>
      <div id="statsLine" class="mono" style="font-size:11px;opacity:0.75;margin-top:2px;">Сборка узлов...</div>
    </div>
    <div id="modeBar" class="btn-group glass-light">
      <button type="button" data-mode="sketch" class="pill mono mode-btn">R&amp;D Sketch</button>
      <button type="button" data-mode="clay" class="pill mono mode-btn">Clay</button>
      <button type="button" data-mode="wireframe" class="pill mono mode-btn">Wireframe</button>
      <button type="button" data-mode="pbr" class="pill mono mode-btn">Metallic PBR</button>
    </div>
  </header>

  <aside id="inspectorWrap">
    <button id="toggleInspectorBtn" type="button" class="panel glass-light mono" style="cursor:pointer;font-size:12px;font-weight:600;">
      <span id="inspectorArrow">▸</span> Узлы модели
    </button>
    <div id="inspectorPanel" class="panel glass-light">
      <div class="mono" style="font-size:11px;font-weight:700;opacity:0.65;margin-bottom:6px;">АГРЕГАТЫ СУ-25</div>
      <div id="layerList"></div>
      <div class="insp-sep"></div>
      <div class="insp-row">
        <span>Explode</span>
        <span id="explodeVal" class="mono">0%</span>
      </div>
      <input type="range" id="explodeSlider" min="0" max="100" value="0" />
      <label class="insp-row" style="margin-top:6px;">
        <span>Механизация крыла</span>
        <input type="checkbox" id="mechanicsToggle" checked />
      </label>
      <label class="insp-row">
        <span>Контурные рёбра</span>
        <input type="checkbox" id="edgesToggle" checked />
      </label>
      <label class="insp-row">
        <span>Автовращение</span>
        <input type="checkbox" id="spinToggle" />
      </label>
    </div>
  </aside>

  <footer id="bottomBar" class="ui-bar">
    <div id="camBar" class="btn-group glass-light">
      <button type="button" data-cam="concept" class="pill mono cam-btn">3/4 Нос</button>
      <button type="button" data-cam="cockpit" class="pill mono cam-btn">Кокпит</button>
      <button type="button" data-cam="side" class="pill mono cam-btn">Профиль</button>
      <button type="button" data-cam="top" class="pill mono cam-btn">Сверху</button>
      <button type="button" data-cam="rear" class="pill mono cam-btn">Сопла</button>
      <button type="button" data-cam="ordnance" class="pill mono cam-btn">Подвесы</button>
    </div>
  </footer>

  <div id="colabHud" class="mono">
    <div>
      <div id="colabProgressWrap"><div id="colabProgressBar"></div></div>
      <div id="colabTopRow">
        <span id="colabModeLabel">SU-25SM // METALLIC PBR</span>
        <span id="colabTimeLabel">00.00s</span>
      </div>
    </div>
    <div id="colabBottomRow">
      <div>
        <div style="font-size:14px;opacity:0.6;">SUKHOI SU-25 FROGFOOT</div>
        <div style="font-size:28px;font-weight:700;" id="colabStatsLabel">15.53M · 14.36M · 4.80M</div>
      </div>
      <div style="font-size:18px;color:#FF6B35;font-weight:700;" id="colabPhaseLabel">MODULAR CAD</div>
    </div>
  </div>

  <div id="errorBox" class="mono"></div>

<script type="module">
__CDN_IMPORTS__

__BUNDLED_MODULES__
</script>
</body>
</html>
"""


def build(check_only: bool = False) -> int:
    cdn_imports: dict[str, set[str]] = {}
    ns_imports: dict[str, str] = {}
    chunks: list[tuple[str, str]] = []
    found = []
    missing = []

    for rel in ORDERED_MODULES:
        p = ROOT / rel
        if p.exists():
            src = p.read_text(encoding="utf-8")
            chunks.append((rel, collect_and_strip_module(rel, src, cdn_imports, ns_imports)))
            found.append(rel)
        else:
            missing.append(rel)

    if check_only:
        print(f"[build_bundle --check-only] Ready. Found {len(found)}/{len(ORDERED_MODULES)} modules.")
        if found:
            print("  Present:", ", ".join(found))
        if missing:
            print("  Pending phases:", ", ".join(missing))
        return 0

    if missing:
        print("[ERROR] Cannot build final dist/scene.html — missing modules:")
        for m in missing:
            print("  -", m)
        return 1

    col_errs = check_top_level_collisions(chunks)
    if col_errs:
        print("[ERROR] Bundle scope validation failed:")
        for e in col_errs:
            print("  -", e)
        return 1

    import_block = render_cdn_imports(cdn_imports, ns_imports)
    bundle_js = "\n".join(c for _, c in chunks)
    html = HTML_TEMPLATE.replace("__CDN_IMPORTS__", import_block).replace("__BUNDLED_MODULES__", bundle_js)

    DIST_HTML.parent.mkdir(parents=True, exist_ok=True)
    DIST_HTML.write_text(html, encoding="utf-8")
    print(f"[PASS] Bundled {len(found)} modules -> {DIST_HTML.relative_to(ROOT)} ({len(html.encode('utf-8')):,} bytes)")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Bundle su25-procedural ES modules into dist/scene.html")
    parser.add_argument("--check-only", action="store_true", help="Verify bundler readiness without requiring all phases")
    args = parser.parse_args()
    return build(check_only=args.check_only)


if __name__ == "__main__":
    sys.exit(main())
