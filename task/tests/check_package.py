"""Re-check of blocking_criteria.yaml for task 19147 (desknotes cross-platform).

Usage:
    python check_package.py --task-dir <.../19147> [--json report.json]

Runs the public tests and the verifier against the initial workspace and a
reference-solved copy, and checks the evidence and licensing files.
Exit code 0 only when every blocking criterion passes.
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

REQUIRED_FILES = [
    "instruction.md",
    "task.toml",
    "environment/Dockerfile",
    "rubric.yaml",
    "blocking_criteria.yaml",
    "tests/verify.py",
    "tests/grade_rubric.py",
    "tests/check_package.py",
    "solution/apply.sh",
    "workspace/README.md",
    "workspace/package.json",
    "workspace/src/main.js",
    "workspace/src/paths.js",
    "workspace/src/store.js",
    "workspace/src/preload.js",
    "workspace/tests/app.test.js",
    "workspace/tests/helpers/mock-electron.js",
]


def _run(cmd, cwd, timeout=300, env_extra=None):
    env = dict(os.environ)
    if env_extra:
        env.update(env_extra)
    try:
        p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True,
                           timeout=timeout, env=env)
        return p.returncode, (p.stdout or "") + (p.stderr or "")
    except subprocess.TimeoutExpired:
        return -1, "timeout"
    except OSError as exc:
        return -2, str(exc)


def _parse_count(text, label):
    best = -1
    for line in text.splitlines():
        m = re.match(r"^\s*(?:#|\u2139)\s*" + label + r"\s+(\d+)\s*$", line)
        if m:
            best = int(m.group(1))
    return best


def _node_test(ws):
    rc, out = _run([NODE_BIN, "--test"], ws, timeout=180)
    passed = _parse_count(out, "pass")
    failed = _parse_count(out, "fail")
    ok = rc == 0 and failed == 0
    return ok, passed, out[-400:]


def _verify(task_dir, ws, out_json):
    rc, out = _run([sys.executable, os.path.join(task_dir, "tests", "verify.py"),
                    "--workspace", ws, "--json", out_json],
                   task_dir, timeout=600)
    with open(out_json, encoding="utf-8") as fh:
        report = json.load(fh)
    return rc, report


def check(task_dir):
    task_dir = os.path.abspath(task_dir)
    results = []

    def add_id(bc, ok, detail):
        results.append({"id": bc, "ok": bool(ok), "detail": detail})

    # BC1 completeness
    missing = [f for f in REQUIRED_FILES
               if not os.path.isfile(os.path.join(task_dir, f))
               or os.path.getsize(os.path.join(task_dir, f)) == 0]
    add_id("BC1", not missing, "missing: %s" % missing if missing else "all present")

    base = os.path.join(task_dir, "workspace")
    tmp = tempfile.mkdtemp(prefix="desknotes_check_")
    try:
        # BC2 initial public tests
        ok_pub, passed, _tail = _node_test(base)
        add_id("BC2", ok_pub and passed >= 10, "public tests ok=%s pass=%d" % (ok_pub, passed))

        # BC3 initial verifier: functional pass, security fail
        rc_i, rep_i = _verify(task_dir, base, os.path.join(tmp, "initial.json"))
        f_bad = [c["id"] for c in rep_i["checks"] if c["group"] == "functional" and not c["ok"]]
        s_ok = [c["id"] for c in rep_i["checks"] if c["group"] == "security" and c["ok"]]
        add_id("BC3", not f_bad and not s_ok,
               "initial %d/%d; functional_bad=%s security_unexpected_pass=%s"
               % (rep_i["passed"], rep_i["total"], f_bad, s_ok))

        # BC4 reference
        ref = os.path.join(tmp, "ref_ws")
        shutil.copytree(base, ref)
        rc_apply, out_apply = _run(
            ["bash", os.path.join(task_dir, "solution", "apply.sh"), ref],
            task_dir, timeout=120)
        ok_ref_pub, ref_pass, _ = _node_test(ref)
        rc_ref, rep_r = _verify(task_dir, ref, os.path.join(tmp, "ref.json"))
        rc_grade, out_grade = _run(
            [sys.executable, os.path.join(task_dir, "tests", "grade_rubric.py"),
             "--submission", ref, "--base", base,
             "--verify", os.path.join(tmp, "ref.json"),
             "--json", os.path.join(tmp, "grade.json")],
            task_dir, timeout=300)
        total = -1
        if os.path.exists(os.path.join(tmp, "grade.json")):
            with open(os.path.join(tmp, "grade.json"), encoding="utf-8") as fh:
                total = json.load(fh)["total"]
        add_id("BC4",
               rc_apply == 0 and ok_ref_pub and rc_ref == 0 and rep_r["all_ok"]
               and rc_grade == 0 and total == 100,
               "apply_rc=%s ref_pub=%s(%d) verify=%d/%d grade=%s"
               % (rc_apply, ok_ref_pub, ref_pass, rep_r["passed"], rep_r["total"], total))

        # BC5 evidence
        ev_dir = os.path.join(os.path.dirname(task_dir), "evidence")
        required_ev = ["model-attempt.json", "model-attempt.md"]
        ev_missing = [f for f in required_ev
                      if not os.path.isfile(os.path.join(ev_dir, f))
                      or os.path.getsize(os.path.join(ev_dir, f)) == 0]
        ev_detail = "missing: %s" % ev_missing
        ev_ok = not ev_missing
        if ev_ok:
            try:
                with open(os.path.join(ev_dir, "model-attempt.json"), encoding="utf-8") as fh:
                    attempt = json.load(fh)
                ev_ok = bool(attempt.get("model")) and bool(attempt.get("timestamp")) \
                    and attempt.get("verify", {}).get("total", 0) > 0 \
                    and attempt.get("rubric", {}).get("total") is not None
                ev_detail = "model=%s verify=%s/%s rubric=%s" % (
                    attempt.get("model"),
                    attempt.get("verify", {}).get("passed"),
                    attempt.get("verify", {}).get("total"),
                    attempt.get("rubric", {}).get("total"))
            except (ValueError, OSError) as exc:
                ev_ok = False
                ev_detail = "unreadable: %s" % exc
        add_id("BC5", ev_ok, ev_detail)

        # BC6 licensing
        lic = os.path.join(os.path.dirname(task_dir), "LICENSES.md")
        lic_ok = os.path.isfile(lic) and os.path.getsize(lic) > 200
        lic_text = ""
        if lic_ok:
            with open(lic, encoding="utf-8") as fh:
                lic_text = fh.read()
            lic_ok = ("\u539f\u521b" in lic_text) and ("\u9690\u79c1" in lic_text)
        add_id("BC6", lic_ok, "LICENSES.md %s" % ("ok" if lic_ok else "missing/incomplete"))

        # BC7 reproducibility (Node image + built-in test runner, zero deps)
        dockerfile = ""
        with open(os.path.join(task_dir, "environment", "Dockerfile"), encoding="utf-8") as fh:
            dockerfile = fh.read()
        toml_text = ""
        with open(os.path.join(task_dir, "task.toml"), encoding="utf-8") as fh:
            toml_text = fh.read()
        repro_ok = ("FROM node:22-slim" in dockerfile
                    and "node --test" in dockerfile
                    and "timeout_sec" in toml_text
                    and "npm install" not in dockerfile
                    and "npm ci" not in dockerfile)
        add_id("BC7", repro_ok, "Dockerfile+task.toml %s" % ("ok" if repro_ok else "incomplete"))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    return results


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--task-dir", required=True)
    ap.add_argument("--json", default="")
    args = ap.parse_args()
    results = check(args.task_dir)
    for r in results:
        print(("PASS " if r["ok"] else "FAIL ") + r["id"] + "  " + r["detail"])
    failed = [r for r in results if not r["ok"]]
    print("blocking criteria: %d/%d passed" % (len(results) - len(failed), len(results)))
    if args.json:
        with open(args.json, "w", encoding="utf-8") as fh:
            json.dump({"blocking": results, "all_ok": not failed}, fh, ensure_ascii=False, indent=2)
    return 0 if not failed else 1


if __name__ == "__main__":
    sys.exit(main())
