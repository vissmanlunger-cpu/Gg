#!/usr/bin/env python3
"""
tools/qa_gate.py — Pure Python 3.12+ Static Engineering QA Gate for su25-procedural.
Validates:
  - JS lexical syntax (brackets, strings, template literals, regexes, comments)
  - Frozen datums.js aviation constants & attachment sockets
  - Zero raw THREE.BoxGeometry / BoxGeometry in src/parts/*.js
  - Zero low-poly CylinderGeometry (< 20 radial segments) in src/parts/*.js
  - Zero unflipped mirror scale (.scale(-1...) on geometry)
  - Zero Math.random() calls (deterministic PRNG required)
  - Part module contract: export function build<Name>(ctx), ctx.datums.sockets, return { group, sockets, stats, animate }
  - Triangle & draw-call budget verification against config/budgets.json
  - Final bundle dist/scene.html Colab v5 & Three.js 3D contract verification
"""
import argparse
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUDGETS_PATH = ROOT / "config" / "budgets.json"


def strip_js_comments(src: str) -> str:
    out = []
    i, n = 0, len(src)
    while i < n:
        c = src[i]
        if c == "/" and i + 1 < n and src[i + 1] == "/":
            nl = src.find("\n", i)
            if nl == -1:
                break
            out.append("\n")
            i = nl + 1
            continue
        if c == "/" and i + 1 < n and src[i + 1] == "*":
            end = src.find("*/", i + 2)
            if end == -1:
                break
            out.append("\n" * src[i : end + 2].count("\n"))
            i = end + 2
            continue
        if c in ("'", '"'):
            q = c
            out.append(c)
            i += 1
            while i < n:
                ch = src[i]
                out.append(ch)
                if ch == "\\" and i + 1 < n:
                    out.append(src[i + 1])
                    i += 2
                    continue
                i += 1
                if ch == q:
                    break
            continue
        out.append(c)
        i += 1
    return "".join(out)


def audit_js_syntax(src: str, label: str) -> list[str]:
    errors = []
    i, n = 0, len(src)
    stack = []
    in_tpl_expr = []
    line = 1

    def prev_non_ws(idx: int) -> str:
        j = idx - 1
        while j >= 0 and src[j] in " \t\r\n":
            j -= 1
        return src[j] if j >= 0 else ""

    while i < n:
        ch = src[i]
        if ch == "\n":
            line += 1
            i += 1
            continue
        if ch == "/" and i + 1 < n and src[i + 1] == "/":
            nl = src.find("\n", i)
            if nl == -1:
                break
            i = nl
            continue
        if ch == "/" and i + 1 < n and src[i + 1] == "*":
            end = src.find("*/", i + 2)
            if end == -1:
                errors.append(f"{label}:{line}: unclosed block comment")
                return errors
            line += src[i : end + 2].count("\n")
            i = end + 2
            continue
        if ch in ("'", '"'):
            q, sl = ch, line
            i += 1
            closed = False
            while i < n:
                if src[i] == "\\":
                    i += 2
                    continue
                if src[i] == "\n":
                    errors.append(f"{label}:{sl}: unescaped newline inside string literal")
                    return errors
                if src[i] == q:
                    i += 1
                    closed = True
                    break
                i += 1
            if not closed:
                errors.append(f"{label}:{sl}: unclosed string literal")
                return errors
            continue
        if ch == "`":
            sl = line
            i += 1
            closed = False
            while i < n:
                if src[i] == "\\":
                    i += 2
                    continue
                if src[i] == "\n":
                    line += 1
                    i += 1
                    continue
                if src[i] == "$" and i + 1 < n and src[i + 1] == "{":
                    stack.append(("{", line))
                    in_tpl_expr.append(len(stack))
                    i += 2
                    closed = True
                    break
                if src[i] == "`":
                    i += 1
                    closed = True
                    break
                i += 1
            if not closed:
                errors.append(f"{label}:{sl}: unclosed template literal")
                return errors
            continue
        if ch == "/" and prev_non_ws(i) in "=(,:;!?&|[{":
            sl = line
            i += 1
            in_cls = False
            closed = False
            while i < n:
                if src[i] == "\\":
                    i += 2
                    continue
                if src[i] == "[":
                    in_cls = True
                elif src[i] == "]":
                    in_cls = False
                elif src[i] == "/" and not in_cls:
                    i += 1
                    while i < n and src[i].isalpha():
                        i += 1
                    closed = True
                    break
                elif src[i] == "\n":
                    errors.append(f"{label}:{sl}: unclosed regex literal")
                    return errors
                i += 1
            if not closed:
                errors.append(f"{label}:{sl}: unclosed regex literal")
                return errors
            continue
        if ch in "([{":
            stack.append((ch, line))
        elif ch in ")]}":
            if not stack:
                errors.append(f"{label}:{line}: unexpected closing '{ch}'")
                return errors
            top, tline = stack.pop()
            if {"(": ")", "[": "]", "{": "}"}[top] != ch:
                errors.append(f"{label}:{line}: mismatched '{top}' (line {tline}) closed by '{ch}'")
                return errors
            if in_tpl_expr and len(stack) == in_tpl_expr[-1] - 1 and ch == "}":
                in_tpl_expr.pop()
                i += 1
                closed = False
                while i < n:
                    if src[i] == "\\":
                        i += 2
                        continue
                    if src[i] == "\n":
                        line += 1
                        i += 1
                        continue
                    if src[i] == "$" and i + 1 < n and src[i + 1] == "{":
                        stack.append(("{", line))
                        in_tpl_expr.append(len(stack))
                        i += 2
                        closed = True
                        break
                    if src[i] == "`":
                        i += 1
                        closed = True
                        break
                    i += 1
                if not closed:
                    errors.append(f"{label}:{line}: unclosed template literal after expression")
                    return errors
                continue
        i += 1

    if stack:
        errors.append(f"{label}: unclosed brackets remaining: {stack}")
    if in_tpl_expr:
        errors.append(f"{label}: unclosed template expression")
    return errors


def check_common_rules(path: Path, is_part: bool, budgets: dict) -> list[str]:
    errs = []
    if not path.exists():
        return [f"Missing file: {path.relative_to(ROOT)}"]
    raw = path.read_text(encoding="utf-8")
    rel = str(path.relative_to(ROOT))
    errs.extend(audit_js_syntax(raw, rel))
    code = strip_js_comments(raw)

    # Zero Math.random()
    if budgets["global_budget"].get("forbid_math_random", True):
        for m in re.finditer(r"\bMath\.random\s*\(", code):
            ln = code[: m.start()].count("\n") + 1
            errs.append(f"{rel}:{ln}: forbidden Math.random() — use createRng(seed)")

    # Zero unflipped BufferGeometry.scale(-1, ...)
    if budgets["global_budget"].get("forbid_unflipped_mirror_scale", True):
        for m in re.finditer(r"\.scale\s*\(\s*-\s*1\b", code):
            ln = code[: m.start()].count("\n") + 1
            errs.append(f"{rel}:{ln}: forbidden .scale(-1, ...) without winding flip — use mirrorGeometryX()")

    if is_part:
        # Zero raw BoxGeometry
        if budgets["global_budget"].get("forbid_raw_box_geometry", True):
            for m in re.finditer(r"\b(?:THREE\.)?BoxGeometry\b", code):
                ln = code[: m.start()].count("\n") + 1
                errs.append(f"{rel}:{ln}: forbidden raw BoxGeometry — use makeBeveledPanel() / makeBeveledExtrude()")

        # CylinderGeometry radialSegments >= 20
        min_cyl = budgets["global_budget"].get("min_cylinder_radial_segments", 20)
        for m in re.finditer(r"new\s+(?:THREE\.)?CylinderGeometry\s*\(([^)]+)\)", code):
            args = [a.strip() for a in m.group(1).split(",")]
            ln = code[: m.start()].count("\n") + 1
            if len(args) < 4:
                errs.append(f"{rel}:{ln}: CylinderGeometry missing explicit radialSegments (>= {min_cyl})")
            else:
                seg_arg = args[3]
                if re.fullmatch(r"\d+", seg_arg) and int(seg_arg) < min_cyl:
                    errs.append(f"{rel}:{ln}: CylinderGeometry radialSegments={seg_arg} < {min_cyl}")

    return errs


def check_phase0(budgets: dict) -> list[str]:
    errs = []
    # 1. Verify budgets.json total minimum >= 90,000 and within target envelope
    part_min_sum = sum(p["min_tris"] for p in budgets["parts"].values())
    part_tgt_sum = sum(p["target_tris"] for p in budgets["parts"].values())
    if part_min_sum < 90000:
        errs.append(f"config/budgets.json: sum(min_tris)={part_min_sum} < 90000")
    if not (100000 <= part_tgt_sum <= 150000):
        errs.append(f"config/budgets.json: sum(target_tris)={part_tgt_sum} outside 100k..150k")

    # 2. Check core JS modules
    core_files = [
        ROOT / "src" / "core" / "datums.js",
        ROOT / "src" / "core" / "math_loft.js",
        ROOT / "src" / "core" / "materials.js",
    ]
    for f in core_files:
        errs.extend(check_common_rules(f, is_part=False, budgets=budgets))

    # 3. Verify frozen Su-25 datums constants & required sockets in datums.js
    datums_src = (ROOT / "src" / "core" / "datums.js").read_text(encoding="utf-8")
    required_datums = [
        "15.53", "14.36", "4.80", "2.51", "3.57",
        "3.456", "1.023", "19.9", "-2.5", "TsAGI-SR-16",
        "7.0", "0.060", "2.5", "5.0",
        "2.450", "0.400", "1.924", "0.300", "2.760", "0.520", "2.138", "0.120", "0.390",
        "deepFreeze", "SOCKETS", "PYLON_STATIONS", "EXPLODE_VECTORS",
        "wing_root_L", "wing_root_R", "engine_mount_L", "engine_mount_R",
        "tail_fin_root", "parabrake_cone", "cockpit_bay", "gsh30_bay", "nose_gear_bay", "boarding_ladder"
    ]
    for tok in required_datums:
        if tok not in datums_src:
            errs.append(f"src/core/datums.js: missing required aviation datum/socket '{tok}'")

    # 4. Verify math_loft.js required CAD helpers
    loft_src = (ROOT / "src" / "core" / "math_loft.js").read_text(encoding="utf-8")
    for fn in [
        "superellipsePoint", "resampleStationsCatmullRom", "loftRingsArcLengthUV",
        "evalAirfoilPoint", "- 0.1036", "makeAirfoilRingCosine", "Math.cos(beta)",
        "mirrorGeometryX", "solidifyShell", "makeBeveledExtrude", "makeBeveledPanel",
        "normalizeForMerge", "safeMergeGeometries", "applyCreasedNormals", "countStats"
    ]:
        if fn not in loft_src:
            errs.append(f"src/core/math_loft.js: missing required CAD primitive/helper '{fn}'")

    # 5. Verify materials.js Sobel normalMap + colorSpace correctness
    mat_src = (ROOT / "src" / "core" / "materials.js").read_text(encoding="utf-8")
    for tok in ["THREE.NoColorSpace", "THREE.SRGBColorSpace", "normalMap", "roughnessMap", "createMaterialLibrary"]:
        if tok not in mat_src:
            errs.append(f"src/core/materials.js: missing required PBR surface token '{tok}'")

    # 6. Verify build_bundle.py syntax
    bundle_script = ROOT / "tools" / "build_bundle.py"
    if not bundle_script.exists():
        errs.append("Missing tools/build_bundle.py")
    else:
        try:
            compile(bundle_script.read_text(encoding="utf-8"), str(bundle_script), "exec")
        except SyntaxError as exc:
            errs.append(f"tools/build_bundle.py syntax error: {exc}")

    return errs


def check_part(part_name: str, budgets: dict) -> tuple[list[str], dict]:
    errs = []
    info = {"part": part_name, "declared_tris": None, "declared_meshes": None, "min_tris": 0}
    if part_name not in budgets["parts"]:
        return [f"Unknown part '{part_name}' (not in config/budgets.json)"], info
    spec = budgets["parts"][part_name]
    info["min_tris"] = spec["min_tris"]
    path = ROOT / "src" / "parts" / f"{part_name}.js"
    errs.extend(check_common_rules(path, is_part=True, budgets=budgets))
    if not path.exists():
        return errs, info

    src = path.read_text(encoding="utf-8")
    code = strip_js_comments(src)
    exp_fn = spec["export"]

    if not re.search(rf"export\s+function\s+{re.escape(exp_fn)}\s*\(\s*ctx\s*\)", code):
        errs.append(f"src/parts/{part_name}.js: missing required export `export function {exp_fn}(ctx)`")

    # Enforce single part export function
    all_exports = re.findall(r"export\s+function\s+(\w+)", code)
    if all_exports != [exp_fn]:
        errs.append(f"src/parts/{part_name}.js: must export exactly [{exp_fn}], found {all_exports}")

    if "datums" not in code or "sockets" not in code:
        errs.append(f"src/parts/{part_name}.js: must anchor geometry to ctx.datums.sockets")

    for req_field in ["group", "sockets", "stats", "animate"]:
        if req_field not in code:
            errs.append(f"src/parts/{part_name}.js: return object missing '{req_field}'")

    # Optional static budget declaration comment: // QA_BUDGET: tris=24000 meshes=12
    m_meta = re.search(r"QA_BUDGET:\s*tris=(\d+)\s+meshes=(\d+)", src)
    if m_meta:
        info["declared_tris"] = int(m_meta.group(1))
        info["declared_meshes"] = int(m_meta.group(2))
        if info["declared_tris"] < spec["min_tris"]:
            errs.append(
                f"src/parts/{part_name}.js: declared tris {info['declared_tris']} < min_tris {spec['min_tris']}"
            )
        if info["declared_meshes"] > spec["max_draw_calls"]:
            errs.append(
                f"src/parts/{part_name}.js: declared meshes {info['declared_meshes']} > max_draw_calls {spec['max_draw_calls']}"
            )

    return errs, info


def check_bundle(budgets: dict) -> list[str]:
    errs = []
    bundle_path = ROOT / "dist" / "scene.html"
    if not bundle_path.exists():
        return ["Missing dist/scene.html (run python3 tools/build_bundle.py)"]
    html = bundle_path.read_text(encoding="utf-8")
    im_match = re.search(r'<script type="importmap">([\s\S]*?)</script>', html)
    if not im_match:
        errs.append("dist/scene.html: missing Three.js importmap")
    else:
        try:
            im = json.loads(im_match.group(1))
            if "three" not in im.get("imports", {}):
                errs.append("dist/scene.html: importmap missing 'three'")
        except json.JSONDecodeError as exc:
            errs.append(f"dist/scene.html: invalid importmap JSON: {exc}")

    scripts = re.findall(r'<script(?: type="module")?>([\s\S]*?)</script>', html)
    if not scripts:
        errs.append("dist/scene.html: no JS script blocks found")
    for idx, js in enumerate(scripts):
        errs.extend(audit_js_syntax(js, f"dist/scene.html#script{idx}"))

    for tok in [
        "preserveDrawingBuffer: true",
        "window.renderAt",
        "window.__SCENE_READY__",
        "!window.__COLAB_RENDER__",
        "RoomEnvironment",
        "PMREMGenerator",
    ]:
        if tok not in html:
            errs.append(f"dist/scene.html: missing Colab v5 / Three.js 3D contract token '{tok}'")
    return errs


def main() -> int:
    parser = argparse.ArgumentParser(description="Su-25 Procedural 3D QA Gate")
    parser.add_argument("--phase0", action="store_true", help="Verify Phase 0 core & tooling")
    parser.add_argument("--part", action="append", default=[], help="Verify specific src/parts/<name>.js")
    parser.add_argument("--all", action="store_true", help="Verify entire project + dist/scene.html")
    args = parser.parse_args()

    if not BUDGETS_PATH.exists():
        print("[FAIL] Missing config/budgets.json")
        return 1
    budgets = json.loads(BUDGETS_PATH.read_text(encoding="utf-8"))

    all_errors = []

    if args.phase0 or args.all or not args.part:
        p0_errs = check_phase0(budgets)
        all_errors.extend(p0_errs)
        if not p0_errs:
            p_min = sum(p["min_tris"] for p in budgets["parts"].values())
            p_tgt = sum(p["target_tris"] for p in budgets["parts"].values())
            print(f"[PASS] Phase 0 core & tooling valid (9 parts budgeted: min={p_min:,}, target={p_tgt:,} tris, max draw calls={budgets['global_budget']['max_draw_calls']})")

    parts_to_check = list(budgets["parts"].keys()) if args.all else args.part
    part_infos = []
    for pname in parts_to_check:
        perrs, info = check_part(pname, budgets)
        part_infos.append(info)
        all_errors.extend(perrs)
        if not perrs:
            dt = f"{info['declared_tris']:,}" if info["declared_tris"] is not None else "runtime"
            dm = f"{info['declared_meshes']}" if info["declared_meshes"] is not None else "runtime"
            print(f"[PASS] Part '{pname}': contract OK (min={info['min_tris']:,}, declared={dt} tris, meshes={dm})")

    if args.all:
        for extra in [ROOT / "src" / "assembly.js", ROOT / "src" / "main.js"]:
            e = check_common_rules(extra, is_part=False, budgets=budgets)
            all_errors.extend(e)
            if not e:
                print(f"[PASS] Module '{extra.relative_to(ROOT)}' valid")
        b_errs = check_bundle(budgets)
        all_errors.extend(b_errs)
        if not b_errs:
            print("[PASS] Bundle 'dist/scene.html' passed Colab v5 + Three.js 3D WebGL contract!")

        if part_infos and all(i["declared_tris"] is not None for i in part_infos):
            tot_t = sum(i["declared_tris"] for i in part_infos)
            tot_m = sum(i["declared_meshes"] or 0 for i in part_infos)
            print(f"\n--- DECLARED ASSEMBLY TOTAL: {tot_t:,} tris | {tot_m} draw calls ---")
            if tot_t < budgets["global_budget"]["min_total_tris"]:
                all_errors.append(f"Total declared tris {tot_t} < {budgets['global_budget']['min_total_tris']}")
            if tot_m > budgets["global_budget"]["max_draw_calls"]:
                all_errors.append(f"Total declared draw calls {tot_m} > {budgets['global_budget']['max_draw_calls']}")

    if all_errors:
        print("\n[QA GATE FAILED]")
        for e in all_errors:
            print("  -", e)
        return 1

    print("\n[QA GATE PASSED 100%]")
    return 0


if __name__ == "__main__":
    sys.exit(main())
