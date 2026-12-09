#!/usr/bin/env python3
"""Test-integrity checks for CI.

Subcommands:
  list                    print the test ids found in the working tree
  ratchet --base REF      fail when a test present at REF is gone or newly
                          skipped, unless the waiver file lists it
  ran KIND FILE           fail when a finished test run reports zero passing
                          tests. KIND is go-json, vitest-json or node-tap.

Test ids come from a static scan (no test code runs). Settings live in
test-integrity.json next to this file. Only the waiver file on the head tree
can waive a finding, so a waiver is a reviewed change to that file.
"""
from __future__ import annotations

import argparse
import collections
import json
import os
import re
import subprocess
import sys

CONFIG_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "test-integrity.json")

GO_FUNC = re.compile(r"^func (?:Test|Fuzz)(?![a-z])\w*\(")
GO_NAME = re.compile(r"^func ((?:Test|Fuzz)\w*)\(")
GO_RUN = re.compile(r'\.Run\(\s*"((?:\\.|[^"\\])*)"')
GO_SKIP = re.compile(r"\b[tbf]\.(?:Skip|SkipNow|Skipf)\(")

JS_FILE = re.compile(r"\.(?:test|spec)\.[cm]?[jt]sx?$")
JS_QUOTE = r"""(['"`])((?:\\.|(?!\%d).)*)\%d"""
JS_SIMPLE = re.compile(
    r"^(\s*)(?:await\s+)?(describe|it|test|xit|xtest|xdescribe)((?:\.[A-Za-z]+)*)\s*\(\s*"
    + JS_QUOTE % (4, 4)
)
JS_CALLED = re.compile(
    r"^(\s*)(describe|it|test)\.(skipIf|runIf|each|for)\b.*?\)\s*\(\s*" + JS_QUOTE % (4, 4)
)
JS_RUNTIME_SKIP = re.compile(r"\b(?:ctx|context)\.skip\(|^\s*(?:test|it)\.(?:skip|fixme)\(\s*(?!['\"`])")
JS_SKIP_MODS = {"skip", "todo", "fixme"}
JS_NOT_TESTS = {"step", "use", "beforeEach", "afterEach", "beforeAll", "afterAll", "configure", "setTimeout", "info"}


def run_git(*args):
    return subprocess.run(["git", *args], check=True, stdout=subprocess.PIPE).stdout


class Tree:
    """Files of the working tree (ref None) or of a git ref."""

    def __init__(self, ref):
        self.ref = ref

    def files(self):
        if self.ref is None:
            out = run_git("ls-files", "-co", "--exclude-standard", "-z")
            return sorted(p for p in out.decode().split("\0") if p and os.path.isfile(p))
        out = run_git("ls-tree", "-r", "--name-only", "-z", self.ref)
        return sorted(p for p in out.decode().split("\0") if p)

    def read(self, path):
        if self.ref is None:
            with open(path, encoding="utf-8", errors="replace") as fh:
                return fh.read()
        return run_git("show", "%s:%s" % (self.ref, path)).decode("utf-8", "replace")


class Scan:
    def __init__(self):
        self.count = collections.Counter()
        self.skips = collections.Counter()
        self.only = []

    def add(self, ident, skipped=0):
        self.count[ident] += 1
        if skipped:
            self.skips[ident] += skipped


def in_roots(path, roots, excludes):
    if any(part in excludes for part in path.split("/")):
        return False
    return any(r in (".", "") or path == r or path.startswith(r.rstrip("/") + "/") for r in roots)


def scan_go(path, text, scan):
    directory = os.path.dirname(path) or "."
    current = None
    for line in text.splitlines():
        if current is None:
            if GO_FUNC.match(line):
                name = GO_NAME.match(line).group(1)
                current = "%s::%s" % (directory, name)
                scan.add(current)
            continue
        if line.startswith("}"):
            current = None
            continue
        code = line.strip()
        if code.startswith("//"):
            continue
        sub = GO_RUN.search(code)
        if sub:
            scan.add("%s/%s" % (current, sub.group(1).replace(" ", "_")))
        if GO_SKIP.search(code):
            scan.skips[current] += 1


def scan_js(path, text, scan):
    stack = []  # (indent, name, skipped)
    last = None
    for number, line in enumerate(text.splitlines(), 1):
        if line.lstrip().startswith("//"):
            continue
        indent = kind = mods = name = None
        m = JS_SIMPLE.match(line)
        if m:
            indent, kind, mods, name = len(m.group(1)), m.group(2), m.group(3), m.group(5)
            mod_list = [x for x in mods.split(".") if x]
        else:
            m = JS_CALLED.match(line)
            if m:
                indent, kind, name = len(m.group(1)), m.group(2), m.group(5)
                mod_list = [m.group(3)]
        if name is None:
            if JS_RUNTIME_SKIP.search(line) and last:
                scan.skips[last] += 1
            continue
        if any(x in JS_NOT_TESTS for x in mod_list):
            continue
        while stack and stack[-1][0] >= indent:
            stack.pop()
        is_describe = kind in ("describe", "xdescribe") or "describe" in mod_list
        skipped = (
            kind in ("xit", "xtest", "xdescribe")
            or any(x in JS_SKIP_MODS or x in ("skipIf",) for x in mod_list)
            or any(s[2] for s in stack)
        )
        if "only" in mod_list:
            scan.only.append("%s:%d" % (path, number))
        if is_describe:
            stack.append((indent, name, skipped))
            continue
        ident = "%s::%s" % (path, " > ".join([s[1] for s in stack] + [name]))
        scan.add(ident, 1 if skipped else 0)
        last = ident


def scan_tree(tree, config):
    scan = Scan()
    excludes = set(config.get("exclude", ["node_modules", "dist", "vendor", ".git"]))
    go = config.get("go")
    js = config.get("js")
    for path in tree.files():
        if go and path.endswith("_test.go") and in_roots(path, go["roots"], excludes):
            scan_go(path, tree.read(path), scan)
        elif js and JS_FILE.search(path) and in_roots(path, js["roots"], excludes):
            scan_js(path, tree.read(path), scan)
    return scan


def load_config():
    with open(CONFIG_PATH, encoding="utf-8") as fh:
        return json.load(fh)


def to_root():
    os.chdir(run_git("rev-parse", "--show-toplevel").decode().strip())


def load_waivers(path):
    if not os.path.isfile(path):
        return {}
    with open(path, encoding="utf-8") as fh:
        entries = json.load(fh)
    waivers = {}
    for entry in entries:
        for key in ("kind", "id", "reason"):
            if not str(entry.get(key, "")).strip():
                sys.exit("::error::%s: every waiver needs kind, id and reason" % path)
        if entry["kind"] not in ("removed", "skipped"):
            sys.exit("::error::%s: kind must be removed or skipped" % path)
        waivers[(entry["kind"], entry["id"])] = entry["reason"]
    return waivers


def cmd_list(_args):
    scan = scan_tree(Tree(None), load_config())
    for ident in sorted(scan.count):
        print("%s%s" % (ident, " [skipped]" if scan.skips[ident] else ""))
    print("total %d tests, %d skipped" % (sum(scan.count.values()), sum(1 for k in scan.skips if scan.skips[k])))
    return 0 if scan.count else 1


def cmd_ratchet(args):
    config = load_config()
    base = scan_tree(Tree(args.base), config)
    head = scan_tree(Tree(None), config)
    waivers = load_waivers(config.get("waivers", ".github/test-waivers.json"))
    problems = []
    if not head.count:
        problems.append("no tests found in the working tree")
    for where in head.only:
        problems.append("%s: .only hides the other tests" % where)
    for ident, n in sorted(base.count.items()):
        if head.count[ident] < n and ("removed", ident) not in waivers:
            problems.append("removed test: %s" % ident)
    for ident in sorted(head.skips):
        if head.skips[ident] > base.skips[ident] and ("skipped", ident) not in waivers:
            problems.append("newly skipped test: %s" % ident)
    used = [k for k in waivers if k[1] in base.count or k[1] in head.count]
    for kind, ident in used:
        print("::notice::waiver %s %s: %s" % (kind, ident, waivers[(kind, ident)]))
    for p in problems:
        print("::error::%s" % p)
    if problems:
        print(
            "%d finding(s). To accept one on purpose, add it to the waiver file "
            "(%s) in this pull request and get it approved in review."
            % (len(problems), config.get("waivers", ".github/test-waivers.json"))
        )
        return 1
    print("ok: %d tests at head, %d at base" % (sum(head.count.values()), sum(base.count.values())))
    return 0


def cmd_ran(args):
    with open(args.file, encoding="utf-8", errors="replace") as fh:
        raw = fh.read()
    passed = failed = skipped = 0
    if args.kind == "go-json":
        for line in raw.splitlines():
            try:
                ev = json.loads(line)
            except ValueError:
                continue
            if not ev.get("Test"):
                continue
            action = ev.get("Action")
            passed += action == "pass"
            failed += action == "fail"
            skipped += action == "skip"
    elif args.kind == "vitest-json":
        data = json.loads(raw)
        passed = int(data.get("numPassedTests", 0))
        failed = int(data.get("numFailedTests", 0))
        skipped = int(data.get("numPendingTests", 0)) + int(data.get("numTodoTests", 0))
    elif args.kind == "node-tap":
        # node --test --test-reporter=tap prints "# pass N", "# fail N", "# skipped N".
        def total(label):
            return sum(int(n) for n in re.findall(r"^# %s (\d+)\s*$" % label, raw, re.M))
        passed, failed, skipped = total("pass"), total("fail"), total("skipped")
    else:
        sys.exit("unknown kind %s" % args.kind)
    print("%s: %d passed, %d failed, %d skipped" % (args.file, passed, failed, skipped))
    if passed == 0:
        print("::error::zero tests passed in %s" % args.file)
        return 1
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list").set_defaults(fn=cmd_list)
    r = sub.add_parser("ratchet")
    r.add_argument("--base", required=True)
    r.set_defaults(fn=cmd_ratchet)
    n = sub.add_parser("ran")
    n.add_argument("kind", choices=["go-json", "vitest-json", "node-tap"])
    n.add_argument("file")
    n.set_defaults(fn=cmd_ran)
    args = parser.parse_args()
    if args.cmd == "ran":
        args.file = os.path.abspath(args.file)
    to_root()
    return args.fn(args)


if __name__ == "__main__":
    sys.exit(main())
