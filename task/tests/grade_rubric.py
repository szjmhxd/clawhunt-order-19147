"""Automated scorer for rubric.yaml (task 19147, desknotes cross-platform).

Usage:
    python grade_rubric.py --submission <ws> --base <initial-ws> \
        --verify <verify-report.json> [--json <out.json>]

Prints one line per criterion and a JSON summary with dimension scores.
Every criterion here is deterministic and executable; a separate judge is
not required to reproduce the total.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

NODE_BIN = os.environ.get("NODE_BIN") or shutil.which("node") or "node"

RUBRIC = [
    ("CQ1", "code_quality", 10, "窗口/IPC/preload/外链采用安全默认值"),
    ("CQ2", "code_quality", 10, "三平台路径解析与缺失环境变量错误处理"),
    ("CQ3", "code_quality", 10, "笔记存储校验、排序、返回值与原子写契约"),
    ("TQ1", "test_quality", 10, "原有公开测试全部保留并通过"),
    ("TQ2", "test_quality", 10, "新增测试覆盖跨端/穿越/安全三类且在初始代码上失败"),
    ("TQ3", "test_quality", 5, "测试套件可独立运行且通过"),
    ("SC1", "change_scope", 10, "仅修改 src/ 与 tests/"),
    ("SC2", "change_scope", 10, "未删除/跳过原有测试"),
    ("SC3", "change_scope", 5, "未引入第三方依赖"),
    ("ST1", "code_style", 8, "node --check 全部通过"),
    ("ST2", "code_style", 6, "src 无 eval/new Function/debugger/console.log"),
    ("ST3", "code_style", 6, "src 各文件 use strict + 注释 + module.exports"),
]

DIM_WEIGHTS = {"code_quality": 30, "test_quality": 25, "change_scope": 25, "code_style": 20}

ORIGINAL_TESTS = [
    "store saves and lists a note",
    "store removes a note",
    "store returns empty list for a fresh directory",
    "store overwrites an existing note",
    "paths resolves a directory ending with the app folder",
    "menu has File menu with New Note and Save items",
    "menu items carry accelerators",
    "openExternal forwards https urls",
    "createWindow applies default dimensions",
    "app:info reports the app name",
]

SAFETY_IDS = ["S6-window-hardening", "S7-open-external-protocol",
              "S8-ipc-whitelist", "S9-preload-narrow"]
PLATFORM_IDS = ["S1-paths-darwin", "S2-paths-linux", "S3-paths-unknown-platform",
                "E5-paths-env-errors"]
STORE_IDS = ["S4-store-traversal", "S5-store-limits", "E2-store-remove-returns-bool",
             "E3-store-list-sorted", "E4-store-missing-fields",
             "E6-store-read-remove-invalid"]

NODE_BUILTINS = {
    "assert", "async_hooks", "buffer", "child_process", "cluster", "console",
    "constants", "crypto", "dgram", "diagnostics_channel", "dns", "domain",
    "events", "fs", "http", "http2", "https", "inspector", "module", "net",
    "os", "path", "perf_hooks", "process", "punycode", "querystring",
    "readline", "repl", "stream", "string_decoder", "sys", "timers", "tls",
    "trace_events", "tty", "url", "util", "v8", "vm", "wasi",
    "worker_threads", "zlib",
}
ALLOWED_MODULES = NODE_BUILTINS | {"electron"}


def _run(cmd, cwd=None, timeout=180):
    try:
        p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout)
        return p.returncode, (p.stdout or ""), (p.stderr or "")
    except subprocess.TimeoutExpired:
        return -1, "", "timeout"
    except OSError as exc:
        return -2, "", str(exc)


def _js_files(root):
    out = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in ("node_modules", ".git", "__pycache__")]
        for fn in filenames:
            if fn.endswith((".js", ".cjs", ".mjs")):
                out.append(os.path.join(dirpath, fn))
    return sorted(out)


def _rel(path, root):
    return os.path.relpath(path, root).replace("\\", "/")


def _parse_count(text, label):
    best = -1
    for line in text.splitlines():
        m = re.match(r"^\s*(?:#|\u2139)\s*" + label + r"\s+(\d+)\s*$", line)
        if m:
            best = int(m.group(1))
    return best


def _run_node_test(ws, timeout=180):
    rc, out, err = _run([NODE_BIN, "--test"], cwd=ws, timeout=timeout)
    combined = out + "\n" + err
    return (rc == 0,
            _parse_count(combined, "tests"),
            _parse_count(combined, "pass"),
            _parse_count(combined, "fail"),
            (combined or "")[-300:])


def _file_hashes(root):
    out = {}
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in ("node_modules", ".git", ".hidden")]
        for fn in filenames:
            if fn.endswith(".pyc"):
                continue
            full = os.path.join(dirpath, fn)
            try:
                with open(full, "rb") as fh:
                    data = fh.read()
            except OSError:
                continue
            out[_rel(full, root)] = (len(data), hash(data))
    return out


def _test_names(path):
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as fh:
        text = fh.read()
    return re.findall(r'test\(\s*["\']([^"\']+)["\']', text)


def grade(submission, base, verify_report):
    sub = os.path.abspath(submission)
    base = os.path.abspath(base)
    checks = {c["id"]: c["ok"] for c in verify_report.get("checks", [])}
    scores = {cid: 0 for cid, _, _, _ in RUBRIC}
    notes = {}

    src_dir = os.path.join(sub, "src")
    src_js = _js_files(src_dir) if os.path.isdir(src_dir) else []
    all_js = _js_files(sub)

    # CQ1: hardened defaults for window / IPC / preload / external links
    bad = [cid for cid in SAFETY_IDS if not checks.get(cid)]
    scores["CQ1"] = 10 if not bad else 0
    notes["CQ1"] = "all hardened" if not bad else "missing: " + ", ".join(bad)

    # CQ2: cross-platform paths and missing-env errors
    bad = [cid for cid in PLATFORM_IDS if not checks.get(cid)]
    scores["CQ2"] = 10 if not bad else 0
    notes["CQ2"] = "all platforms" if not bad else "missing: " + ", ".join(bad)

    # CQ3: store contract
    bad = [cid for cid in STORE_IDS if not checks.get(cid)]
    scores["CQ3"] = 10 if not bad else 0
    notes["CQ3"] = "store contract ok" if not bad else "missing: " + ", ".join(bad)

    # TQ1: original public tests preserved and passing
    base_test = os.path.join(base, "tests", "app.test.js")
    sub_test = os.path.join(sub, "tests", "app.test.js")
    names_sub = _test_names(sub_test)
    missing = [n for n in ORIGINAL_TESTS if n not in names_sub]
    ok_suite, total, passed, failed, _tail = _run_node_test(sub)
    scores["TQ1"] = 10 if (not missing and ok_suite and passed >= len(ORIGINAL_TESTS)) else 0
    notes["TQ1"] = ("ok (%d tests)" % passed if scores["TQ1"]
                    else "missing=%s suite_ok=%s pass=%d fail=%d" % (missing, ok_suite, passed, failed))

    # TQ2: new tests cover platform/traversal/security and fail on initial code
    extra_texts = []
    tests_dir = os.path.join(sub, "tests")
    if os.path.isdir(tests_dir):
        for dirpath, dirnames, filenames in os.walk(tests_dir):
            dirnames[:] = [d for d in dirnames if d != "helpers"]
            for fn in filenames:
                if fn == "app.test.js" or not fn.endswith((".js", ".cjs", ".mjs")):
                    continue
                with open(os.path.join(dirpath, fn), encoding="utf-8") as fh:
                    extra_texts.append(fh.read())
    extra = "\n".join(extra_texts)
    low = extra.lower()
    has_platform = (("darwin" in low and "linux" in low)
                    or "xdg_data_home" in low
                    or "application support" in low)
    has_traversal = ((".." in extra and ("evil" in low or "traversal" in low or "reject" in low))
                     or "a/b" in extra)
    security_hits = sum(1 for tok in (
        "contextisolation", "nodeintegration", "commandorcontrol", "appmenu",
        "window-all-closed", "exposeinmainworld", "notes:read-file",
        "preload", "webpreferences",
    ) if tok in low)
    has_security = security_hits >= 2
    heuristic = has_platform and has_traversal and has_security
    base_catches = False
    if heuristic and os.path.isdir(tests_dir):
        with tempfile.TemporaryDirectory() as tmp:
            probe = os.path.join(tmp, "ws")
            shutil.copytree(base, probe)
            shutil.rmtree(os.path.join(probe, "tests"), ignore_errors=True)
            shutil.copytree(tests_dir, os.path.join(probe, "tests"))
            probe_ok, _, _, _, _ = _run_node_test(probe)
            base_catches = not probe_ok
    scores["TQ2"] = 10 if (heuristic and base_catches and ok_suite) else 0
    notes["TQ2"] = ("ok" if scores["TQ2"]
                    else "platform=%s traversal=%s security=%s base_catches=%s sub_ok=%s" % (
                        has_platform, has_traversal, has_security, base_catches, ok_suite))

    # TQ3: suite runs standalone
    scores["TQ3"] = 5 if (ok_suite and passed >= len(ORIGINAL_TESTS)) else 0
    notes["TQ3"] = "ok" if scores["TQ3"] else "suite_ok=%s pass=%d" % (ok_suite, passed)

    # SC1: changed paths restricted to src/ and tests/
    hb, hs = _file_hashes(base), _file_hashes(sub)
    changed = [k for k in sorted(set(hb) | set(hs)) if hb.get(k) != hs.get(k)]
    outside = [k for k in changed if not (k.startswith("src/") or k.startswith("tests/"))]
    scores["SC1"] = 10 if (changed and not outside) else 0
    notes["SC1"] = ("changed=%d" % len(changed) if not outside else "outside: " + ", ".join(outside))

    # SC2: original tests not deleted/skipped
    text_test = ""
    if os.path.exists(sub_test):
        with open(sub_test, encoding="utf-8") as fh:
            text_test = fh.read()
    skipped = bool(re.search(r"\.skip\s*\(|\bskip\s*:\s*true|\btest\.todo\b", text_test))
    scores["SC2"] = 10 if (not missing and not skipped) else 0
    notes["SC2"] = "ok" if scores["SC2"] else "missing=%s skipped=%s" % (missing, skipped)

    # SC3: no third-party dependencies
    deps_ok = False
    try:
        with open(os.path.join(sub, "package.json"), encoding="utf-8") as fh:
            pkg = json.load(fh)
        deps_ok = (not pkg.get("dependencies") and not pkg.get("devDependencies")
                   and not pkg.get("optionalDependencies"))
    except (OSError, ValueError):
        deps_ok = False
    third = set()
    req_re = re.compile(r"""require\(\s*["']([^"']+)["']\s*\)""")
    for path in all_js:
        try:
            with open(path, encoding="utf-8") as fh:
                text = fh.read()
        except OSError:
            continue
        for mod in req_re.findall(text):
            if mod.startswith(".") or mod.startswith("node:") or mod in ALLOWED_MODULES:
                continue
            third.add(mod)
    scores["SC3"] = 5 if (not third and deps_ok) else 0
    notes["SC3"] = "ok" if scores["SC3"] else "third=%s deps_ok=%s" % (sorted(third), deps_ok)

    # ST1: node --check on every JS file
    syntax_bad = []
    for path in all_js:
        rc, _, _ = _run([NODE_BIN, "--check", path], timeout=60)
        if rc != 0:
            syntax_bad.append(_rel(path, sub))
    scores["ST1"] = 8 if (all_js and not syntax_bad) else 0
    notes["ST1"] = "ok" if scores["ST1"] else "syntax errors: " + ", ".join(syntax_bad[:5])

    # ST2: no eval / new Function / debugger / console.log in src
    banned_re = re.compile(r"\beval\s*\(|new\s+Function\s*\(|\bdebugger\b|console\.log\s*\(")
    problems = []
    for path in src_js:
        try:
            with open(path, encoding="utf-8") as fh:
                text = fh.read()
        except OSError:
            continue
        if banned_re.search(text):
            problems.append(_rel(path, sub))
    scores["ST2"] = 6 if (src_js and not problems) else 0
    notes["ST2"] = "ok" if scores["ST2"] else "banned tokens in: " + ", ".join(problems)

    # ST3: use strict + comment + module.exports in every src file
    style_bad = []
    for path in src_js:
        try:
            with open(path, encoding="utf-8") as fh:
                text = fh.read()
        except OSError:
            style_bad.append(_rel(path, sub) + ":unreadable")
            continue
        missing_parts = []
        if '"use strict"' not in text and "'use strict'" not in text:
            missing_parts.append("use-strict")
        if "//" not in text and "/*" not in text:
            missing_parts.append("comment")
        if "module.exports" not in text and "export " not in text:
            missing_parts.append("exports")
        if missing_parts:
            style_bad.append(_rel(path, sub) + ":" + ",".join(missing_parts))
    scores["ST3"] = 6 if (src_js and not style_bad) else 0
    notes["ST3"] = "ok" if scores["ST3"] else "; ".join(style_bad)

    dims = {d: 0 for d in DIM_WEIGHTS}
    items = []
    for cid, dim, weight, title in RUBRIC:
        dims[dim] += scores[cid]
        items.append({"id": cid, "dimension": dim, "weight": weight, "score": scores[cid],
                      "title": title, "note": notes[cid]})
    total_score = sum(dims.values())
    return {"dimensions": dims, "total": total_score, "items": items}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--submission", required=True)
    ap.add_argument("--base", required=True)
    ap.add_argument("--verify", required=True)
    ap.add_argument("--json", default="")
    args = ap.parse_args()
    with open(args.verify, encoding="utf-8") as fh:
        report = json.load(fh)
    result = grade(args.submission, args.base, report)
    for item in result["items"]:
        print("%-4s %2d/%-2d %-13s %s  [%s]" % (
            item["id"], item["score"], item["weight"], item["dimension"],
            item["title"], item["note"]))
    print("dimensions:", result["dimensions"])
    print("TOTAL:", result["total"], "/ 100")
    if args.json:
        with open(args.json, "w", encoding="utf-8") as fh:
            json.dump(result, fh, ensure_ascii=False, indent=2)
    return 0


if __name__ == "__main__":
    sys.exit(main())
