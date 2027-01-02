# source: cxbyte/avatar .github/scripts/docs-drift.py 82ae6fe5efc519928d927679ab70bee52a14632b
#!/usr/bin/env python3
"""Docs drift: what a repo's docs mention but the repo no longer has (cxbyte/avatar#177, epic #181).

Design: decisions/designs/avatar-181-docs-freshness.md. Read only, stdlib only, no network.

Usage: python3 .github/scripts/docs-drift.py [DIR] [--env-prefix P ...] [--no-env] [--json]

Reads README*.md, CLAUDE.md and AGENTS.md at the root of DIR (default .) and docs/*.md, and checks:
  path    inline code spans of one token and relative Markdown links that name a repo path;
  make    `make <target>` in inline code and shell code blocks, against the Makefile;
  script  `python3|python|bash|sh <path>` in inline code and shell code blocks;
  env     ALL_CAPS names with the project prefix, against the repo's files that are not Markdown;
  cmd     `mcp-hub <subcommand>` (also ./mcp-hub, bin/mcp-hub, go run ./go/cmd/mcp-hub) in inline code and shell code
          blocks, against the `case "…"` words of `switch os.Args[1]` in go/cmd/mcp-hub/main.go; on only when DIR
          has that file (avatar#180).
Allowlist and env prefix: .docs-drift-ignore in DIR (see the design, Interfaces and files).

Prints `<doc>:<line>: <kind> <value>: <reason>` per drift (--json: a list of objects).
Exit 0 clean, 1 drift, 2 bad input or error (never 1).
"""
import argparse
import fnmatch
import json
import os
import pathlib
import re
import subprocess
import sys
import urllib.parse

IGNORE_FILE = ".docs-drift-ignore"
MAX_CODE_BYTES = 1_000_000
# Bare names (no slash) count as paths only with one of these extensions, so `claude.ai` or `mcp.cxbyte.com` do not.
FILE_EXTS = {
    "md", "py", "sh", "bash", "yaml", "yml", "json", "toml", "go", "mod", "sum", "txt", "html", "htm", "js", "mjs",
    "ts", "tsx", "jsx", "css", "scss", "xml", "svg", "plist", "cfg", "ini", "conf", "lock", "mk", "sql", "csv",
    "astro", "png", "jpg", "jpeg", "gif", "webp", "ico", "pdf", "patch", "bundle", "tmpl", "service", "env",
}
SHELL_LANGS = {"", "sh", "bash", "shell", "console", "zsh", "shell-session", "terminal"}
PLACEHOLDER = re.compile(r"[<>*?{}$~\[\]|]|://")
SEPARATORS = {"&&", "||", ";", "|", "&", "(", ")", "then", "do", "sudo", "time", "exec", "!"}
# In a block with no language, a line is read as a command only when it looks like one (avatar#248): a prompt, a
# path to a script, or one of these programs first. Other lines (a tree, prose, sample output) are not checked.
PLAIN_COMMANDS = {"make", "python3", "python", "bash", "sh", "zsh", "go", "git", "gh", "cd", "npm", "npx", "node",
                  "pnpm", "yarn", "pip", "pip3", "uv", "brew", "docker", "curl", "mcp-hub", "export", "source",
                  "launchctl", "tmux", "cargo", "env", "sudo", "cp", "mv", "echo", "mkdir", "cat", "tee", "nohup",
                  "time", "exec"}
# git clone flags that take the next word as their value (avatar#248).
GIT_CLONE_VALUE_FLAGS = {"--depth", "-b", "--branch", "-o", "--origin", "-c", "--config", "--reference", "--filter",
                         "-j", "--jobs", "--template", "--separate-git-dir", "--shallow-since", "--shallow-exclude",
                         "-u", "--upload-pack", "--server-option", "--revision", "--bundle-uri", "--ref-format",
                         "--reference-if-able"}
# make flags that take the next word as their value, so it is not a target (avatar#248).
MAKE_VALUE_FLAGS = {"-o", "--old-file", "--assume-old", "-W", "--what-if", "--new-file", "--assume-new", "-I",
                    "--include-dir"}
INLINE_CODE = re.compile(r"(`+)(.+?)\1")
LINK = re.compile(r"\[(?:[^\[\]]|\[[^\]]*\])*\]\(\s*<?([^)\s>]+)>?(?:\s+[\"'][^)]*[\"'])?\s*\)")
FENCE = re.compile(r"^\s{0,3}(`{3,}|~{3,})\s*([\w+-]*)")
REF_LINK = re.compile(r"^\s{0,3}\[[^\]^][^\]]*\]:\s*<?(\S+?)>?(?:\s+[\"'(].*)?$")
MAKE_RULE = re.compile(r"^([^\s#:=][^:=#]*?)\s*::?(?!=)")


class Drift:
    def __init__(self, doc, line, kind, value, reason):
        self.doc, self.line, self.kind, self.value, self.reason = doc, line, kind, value, reason

    def key(self):
        return (self.doc, self.line, self.kind, self.value)

    def as_dict(self):
        return {"doc": self.doc, "line": self.line, "kind": self.kind, "value": self.value, "reason": self.reason}

    def text(self):
        return f"{self.doc}:{self.line}: {self.kind} {self.value}: {self.reason}"


# ---------- inputs ----------

def doc_files(root):
    names = sorted(p for p in root.iterdir() if p.is_file() and (
        (p.name.startswith("README") and p.suffix == ".md") or p.name in ("CLAUDE.md", "AGENTS.md")))
    docs = root / "docs"
    if docs.is_dir():
        names += sorted(p for p in docs.glob("*.md") if p.is_file())
    return names


def read_ignore(root):
    """Returns (patterns, prefixes); patterns are (doc or None, glob); prefixes is None when no env-prefix line."""
    patterns, prefixes = [], None
    f = root / IGNORE_FILE
    if not f.is_file():
        return patterns, prefixes
    for raw in f.read_text(encoding="utf-8").splitlines():
        line = raw.split(" #", 1)[0].strip() if not raw.lstrip().startswith("#") else ""
        if not line:
            continue
        if line == "env-prefix" or line.startswith("env-prefix "):
            prefixes = prefixes if prefixes is not None else []
            prefixes += line.split()[1:]
            continue
        doc, sep, rest = line.partition(": ")
        if sep and doc.endswith(".md"):
            patterns.append((doc.strip(), rest.strip()))
        else:
            patterns.append((None, line))
    return patterns, prefixes


def git(root, *args):
    try:
        r = subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.SubprocessError):
        return None
    return r.stdout if r.returncode == 0 else None


def is_git_root(root):
    top = git(root, "rev-parse", "--show-toplevel")
    return bool(top) and pathlib.Path(top.strip()).resolve() == root.resolve()


def default_prefix(root):
    name = None
    if is_git_root(root):
        url = (git(root, "config", "--get", "remote.origin.url") or "").strip()
        if url:
            name = re.sub(r"\.git$", "", url.rstrip("/").rsplit("/", 1)[-1].rsplit(":", 1)[-1])
    name = name or root.resolve().name
    return re.sub(r"[^A-Za-z0-9]+", "_", name).strip("_").upper() + "_"


def repo_files(root):
    """Tracked files (git ls-files), or every file but .git when DIR is not a git checkout."""
    if is_git_root(root):
        return [root / p for p in (git(root, "ls-files", "-z") or "").split("\0") if p]
    files = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d != ".git"]
        files += [pathlib.Path(dirpath) / f for f in filenames]
    return files


def code_texts(files, root):
    """Text of every repo file that is not Markdown, the allowlist or a test fixture."""
    texts = []
    for p in files:
        rel = p.relative_to(root)
        if p.suffix.lower() in (".md", ".markdown") or rel.as_posix() == IGNORE_FILE:
            continue
        if any(part in ("fixtures", "testdata") for part in rel.parts[:-1]):
            continue
        try:
            if not p.is_file() or p.stat().st_size > MAX_CODE_BYTES:
                continue
            data = p.read_bytes()
        except OSError:
            continue
        if b"\0" in data[:8192]:
            continue
        texts.append(data.decode("utf-8", "replace"))
    return texts


def make_targets(makedir):
    """Targets of the Makefile in makedir, or None when there is none. '%' in the set means a match-all rule."""
    for name in ("GNUmakefile", "makefile", "Makefile"):
        f = makedir / name
        if f.is_file():
            break
    else:
        return None
    targets = set()
    lines = f.read_text(encoding="utf-8", errors="replace").splitlines()
    for line in list(lines):
        m = re.match(r"^-?include\s+(.+)$", line)
        if m:
            for inc in m.group(1).split():
                g = makedir / inc
                if "$" not in inc and g.is_file():
                    lines += g.read_text(encoding="utf-8", errors="replace").splitlines()
    for line in lines:
        if line.startswith("\t"):
            continue
        m = MAKE_RULE.match(line)
        if not m:
            continue
        for t in m.group(1).split():
            if "$(" in t or "${" in t:
                continue
            targets.add(t)
    return targets


# ---------- mentions ----------

def path_candidate(token, root):
    """The repo path a code span names, or None when the span is not a path."""
    if not token or " " in token or "\t" in token or PLACEHOLDER.search(token):
        return None
    if token.startswith(("/", "-", "@", "#", "=")) or token in (".", ".."):
        return None
    t = re.sub(r":\d+(-\d+)?$", "", token.split("#", 1)[0])
    if not t:
        return None
    parts = [p for p in t.split("/") if p]
    if not parts:
        return None
    last = parts[-1]
    ext = last.rsplit(".", 1)[1].lower() if "." in last.strip(".") else ""
    if "/" not in t:
        # `Node.js` and `Next.js` are names, not files: a bare name needs a known extension other than js.
        return t if ext in FILE_EXTS and ext != "js" else None
    if t.endswith("/") or ext in FILE_EXTS or ((root / parts[0]).exists() and parts[0] not in (".", "..")):
        return t
    return None


def inside(root, p):
    try:
        p.resolve().relative_to(root.resolve())
        return True
    except ValueError:
        return False


def exists(root, bases, rel, tracked=None):
    """True when rel names a file or folder of the repo from one of bases, or points outside the repo.

    tracked: set of repo-relative paths (files and their folders) of a git checkout, so the answer does not depend on
    untracked or ignored files; None when DIR is not a git checkout (then the working tree counts).
    """
    any_inside = False
    for base in bases:
        p = base / rel
        if not inside(root, p):
            continue
        any_inside = True
        if tracked is None:
            if p.exists() or p.is_symlink():
                return True
        else:
            r = os.path.normpath(os.path.relpath(os.path.abspath(p), os.path.abspath(root))).replace(os.sep, "/")
            if r == "." or r in tracked:
                return True
    # A path outside the repo (../other) is out of scope, not drift.
    return not any_inside


def split_commands(text):
    """Token lists of the commands in one shell line."""
    text = text.strip()
    if text.startswith("#"):
        return []  # a shell comment, not a command
    text = re.sub(r"^(\$|%)\s+", "", text)
    text = text.split(" #", 1)[0]
    # Quoted strings stay one word, so `git commit -m "fix; make x"` holds no make command.
    # `2>&1` and `&>` are redirections, not separators; a lone `&` runs the command before it in the background and
    # ends it like `;` (avatar#248).
    tokens = re.findall(r"\"[^\"]*\"|'[^']*'|\d*>&\d*|&>>?|&&|\|\||[;|()&]"
                        r"|(?:[^\s;|()&\"']|\"[^\"]*\"|'[^']*')+", text)
    cmds, cur = [], []
    for tok in tokens:
        if tok in SEPARATORS:
            if cur:
                cmds.append(cur)
            cur = []
            if tok in ("(", ")"):
                cmds.append([tok])  # subshell marks: check_commands restores the folder on ")"
        else:
            cur.append(tok.strip("'\""))
    if cur:
        cmds.append(cur)
    out = []
    for c in cmds:
        while c and c[0] not in ("(", ")") and re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", c[0]):
            c = c[1:]
        if c:
            out.append(c)
    return out


def script_of(cmd):
    """(script path, index) for python/bash/sh commands, else None."""
    prog = cmd[0].rsplit("/", 1)[-1]
    if not re.fullmatch(r"python(3(\.\d+)?)?|bash|sh", prog):
        return None
    i = 1
    takes_arg = {"-W", "-X"} if prog.startswith("python") else {"-o", "-O"}
    while i < len(cmd):
        a = cmd[i]
        if a in ("-m", "-c", "-", "--"):
            return None
        if a.startswith("-"):
            i += 2 if a in takes_arg else 1
            continue
        if PLACEHOLDER.search(a) or a.startswith("/"):
            return None
        if "/" in a or a.endswith((".py", ".sh")):
            return a
        return None
    return None


HUB_MAIN = "go/cmd/mcp-hub/main.go"
HUB_WORD = re.compile(r"[a-z][a-z0-9-]*")


def hub_subcommands(root):
    """The words of the `case` lines of `switch os.Args[1]` in go/cmd/mcp-hub/main.go, or None (no such file or
    no such switch)."""
    f = root / HUB_MAIN
    if not f.is_file():
        return None
    lines = f.read_text(encoding="utf-8", errors="replace").splitlines()
    for i, line in enumerate(lines):
        if re.match(r"^\s*switch\s+os\.Args\[1\]\s*\{", line):
            indent = line[:len(line) - len(line.lstrip())]
            words, open_case = set(), False
            for nxt in lines[i + 1:]:
                if nxt.startswith(indent + "}"):
                    return words
                if nxt.startswith(indent + "case ") or open_case:
                    head = nxt.split('":', 1)[0] + '"' if '":' in nxt else nxt  # a case may span lines (gofmt)
                    words |= set(re.findall(r'"([^"]+)"', head))
                    open_case = '":' not in nxt and not nxt.rstrip().endswith(":")
            return words
    print(f"docs-drift: warning: {HUB_MAIN} has no «switch os.Args[1] {{»; mcp-hub subcommands not checked",
          file=sys.stderr)
    return None


def hub_cmd_of(cmd):
    """The subcommand word of an mcp-hub command line, or None."""
    prog = cmd[0]
    if prog in ("mcp-hub", "./mcp-hub") or prog.endswith("bin/mcp-hub"):  # not a path like go/cmd/mcp-hub in a tree
        args = cmd[1:]
    elif cmd[:2] == ["go", "run"]:
        rest = [a for a in cmd[2:] if not a.startswith("-")]  # go run -race ./cmd/mcp-hub doctor
        if not rest or not rest[0].rstrip("/").endswith("cmd/mcp-hub"):
            return None
        args = cmd[cmd.index(rest[0]) + 1:]
    else:
        return None
    if not args or args[0].startswith("-") or PLACEHOLDER.search(args[0]) or not HUB_WORD.fullmatch(args[0]):
        return None
    return args[0]


def looks_like_command(line):
    """A line of a block with no language that reads as a shell command (avatar#248)."""
    t = line.strip()
    if re.match(r"^(\$|%)\s+\S", t):
        return True
    if re.match(r"^make\s+(sure|it|the|a|an|this|that|your|them|use|of)\b", t):
        return False  # English, as in «make sure the tree is right»
    words = t.split()
    first = words[0] if words else ""
    first = re.sub(r"^[A-Za-z_][A-Za-z0-9_]*=\S*$", "env", first)  # VAR=val cmd
    if first in PLAIN_COMMANDS or first.startswith("./") or re.match(r"^[\w.-]+/[\w./-]+\.(sh|py)$", first):
        return True
    # a later command of the line, as in «echo hi && make test», if the line is shell-shaped
    return bool(re.search(r"(?:&&|\|\||;|\|)\s*(?:make|python3?|bash|sh|cd|go|git|npm)\b", t))


def make_of(cmd):
    """(make dir or None, makefile or None, targets) for a make command, else None."""
    if cmd[0] != "make":
        return None
    mdir, mfile, targets, i = None, None, [], 1
    while i < len(cmd):
        a = cmd[i]
        if re.match(r"^(\d*>|&>)", a):
            break  # a redirection: the rest of the words are not targets
        if a in ("-C", "--directory", "-f", "--file", "--makefile"):
            if i + 1 < len(cmd):
                if a in ("-C", "--directory"):
                    mdir = cmd[i + 1]
                else:
                    mfile = cmd[i + 1]
            i += 2
            continue
        if a.startswith("--directory="):
            mdir = a.split("=", 1)[1]
        elif a.startswith("-C") and len(a) > 2:
            mdir = a[2:]
        elif a in ("-j", "--jobs", "-l", "--load-average", "--max-load"):
            if i + 1 < len(cmd) and re.fullmatch(r"\d+(\.\d+)?", cmd[i + 1]):
                i += 1  # the count is optional for these, so only a number is their value
        elif a in MAKE_VALUE_FLAGS:
            i += 1
        elif a.startswith("-") or "=" in a:
            pass
        else:
            targets.append(a)
        i += 1
    return mdir, mfile, targets


class Checker:
    def __init__(self, root, prefixes, patterns):
        self.root = root
        self.prefixes = prefixes
        self.patterns = patterns
        self.drifts = {}
        self._files = None
        self._code = None
        self._makefiles = {}
        self._cloned = set()  # folders this repo was cloned into earlier in the doc being checked (avatar#248)
        self._repo_names = None

    def files(self):
        if self._files is None:
            self._files = repo_files(self.root)
        return self._files

    def tracked(self):
        """Tracked paths and their folders in a git checkout, None otherwise."""
        if not hasattr(self, "_tracked"):
            self._tracked = None
            if is_git_root(self.root):
                t = set()
                for p in self.files():
                    rel = p.relative_to(self.root).as_posix()
                    t.add(rel)
                    while "/" in rel:
                        rel = rel.rsplit("/", 1)[0]
                        t.add(rel)
                self._tracked = t
        return self._tracked

    def basenames(self):
        return {p.name for p in self.files()} | {p.parent.name for p in self.files()}

    def ignored(self, doc, value):
        return any((d is None or fnmatch.fnmatchcase(doc, d)) and fnmatch.fnmatchcase(value, pat)
                   for d, pat in self.patterns)

    def add(self, doc, line, kind, value, reason):
        # The allowlist names a make mention as `make <target>`; the drift line prints `make <target>` too.
        if self.ignored(doc, f"make {value}" if kind == "make" else value):
            return
        d = Drift(doc, line, kind, value, reason)
        self.drifts.setdefault(d.key(), d)

    def code(self):
        if self._code is None:
            self._code = code_texts(self.files(), self.root)
        return self._code

    def check_path(self, doc, docdir, line, value, link=False):
        if link:
            v = value
            if re.match(r"^[A-Za-z][A-Za-z0-9+.-]*:", v) or v.startswith(("#", "/")):
                return
            v = urllib.parse.unquote(v.split("#", 1)[0].split("?", 1)[0])
            if not v or PLACEHOLDER.search(v):
                return
        else:
            v = path_candidate(value, self.root)
            if v is None:
                return
        if exists(self.root, (self.root, docdir), v.rstrip("/") or v, self.tracked()):
            return
        # A bare name (`standing.md`) points at a file somewhere in the repo, not at the doc's folder.
        if not link and "/" not in v and v in self.basenames():
            return
        self.add(doc, line, "path", v, "does not exist")

    def check_commands(self, doc, docdir, line, text, cwd=None):
        """Checks the commands of one shell line; returns the folder a `cd` left it in.

        cwd: the folder set by an earlier `cd` in the same code block, or None. A `cd` that cannot be followed
        (absolute, ~, a variable, outside the repo) stops the checks for the rest of the block: cwd becomes False.
        """
        stack = []
        for cmd in split_commands(text):
            if cmd == ["("]:
                stack.append(cwd)
                continue
            if cmd == [")"]:
                if stack:
                    cwd = stack.pop()
                continue
            if cmd[0] == "cd" and len(cmd) > 1 and self._cloned and cmd[1].rstrip("/") in self._cloned:
                cwd = self.root.resolve()  # `cd avatar` after cloning this repo: back at the repo root (avatar#248)
                continue
            if cwd is False:
                continue
            if cmd[:2] == ["git", "clone"]:
                args, rest = [], iter(cmd[2:])
                for a in rest:
                    if a in GIT_CLONE_VALUE_FLAGS:
                        next(rest, None)
                    elif not a.startswith("-"):
                        args.append(a)
                if args:
                    url_name = re.sub(r"\.git$", "", args[0].rstrip("/").rsplit("/", 1)[-1].rsplit(":", 1)[-1])
                    name = args[1] if len(args) > 1 else url_name
                    if url_name not in self.repo_names():
                        name = None  # another repo, whatever folder it is cloned into
                if args and name:
                    self._cloned.add(name.rstrip("/"))
                cwd = False  # the commands after a clone run in the cloned copy, which may not be this repo's layout
                continue
            if cmd[0] == "cd":
                arg = cmd[1] if len(cmd) > 1 else ""
                base = cwd or self.root
                # Only a cd into a folder of the repo is followed; `git clone …; cd demo` and the like end the checks.
                if (not arg or PLACEHOLDER.search(arg) or arg.startswith(("/", "-")) or not inside(self.root, base / arg)
                        or not exists(self.root, (base,), arg.rstrip("/") or arg, self.tracked())
                        or not (base / arg).is_dir()):
                    cwd = False
                    continue
                cwd = (base / arg).resolve()
                continue
            bases = (cwd,) if cwd else (self.root, docdir)
            s = script_of(cmd)
            if s and not exists(self.root, bases, s, self.tracked()):
                self.add(doc, line, "script", s, "does not exist")
            m = make_of(cmd)
            if m:
                self.check_make(doc, line, *m, cwd=cwd)
            sub = hub_cmd_of(cmd)
            if sub:
                self.check_hub_cmd(doc, line, sub)
        return stack[0] if stack else cwd

    def repo_names(self):
        """Folder names a clone of this repo gets: the root's own name and the remote's name."""
        if self._repo_names is not None:
            return self._repo_names
        names = {self.root.resolve().name}
        if is_git_root(self.root):
            url = (git(self.root, "config", "--get", "remote.origin.url") or "").strip()
            if url:
                names.add(re.sub(r"\.git$", "", url.rstrip("/").rsplit("/", 1)[-1].rsplit(":", 1)[-1]))
        self._repo_names = names
        return names

    def check_hub_cmd(self, doc, line, sub):
        if not hasattr(self, "_hub"):
            self._hub = hub_subcommands(self.root)
        if self._hub is not None and sub not in self._hub:
            self.add(doc, line, "cmd", f"mcp-hub {sub}", f"no subcommand {sub} in {HUB_MAIN}")

    def check_make(self, doc, line, mdir, mfile, targets, cwd=None):
        if not targets or mfile or (mdir and PLACEHOLDER.search(mdir)):
            return
        start = cwd or self.root
        base = start / mdir if mdir else start
        if not inside(self.root, base):
            return
        key = base.resolve()
        if key not in self._makefiles:
            self._makefiles[key] = make_targets(base) if base.is_dir() else None
        known = self._makefiles[key]
        rel = os.path.relpath(base.resolve(), self.root.resolve()).replace(os.sep, "/")
        where = "Makefile" if rel == "." else f"{rel}/Makefile"
        for t in targets:
            if PLACEHOLDER.search(t) or not re.fullmatch(r"[A-Za-z0-9_.%/-]+", t):
                continue
            if known is None:
                self.add(doc, line, "make", t, f"no {where}")
            elif t not in known and not any("%" in k and fnmatch.fnmatchcase(t, k.replace("%", "*")) for k in known):
                self.add(doc, line, "make", t, f"no target {t} in {where}")

    def check_env(self, doc, line, text):
        for prefix in self.prefixes:
            pat = re.compile(r"(?<![A-Za-z0-9_])" + re.escape(prefix) + r"[A-Z0-9_]*[A-Z0-9](?![A-Za-z0-9_])")
            for name in pat.findall(text):
                if not any(name in t for t in self.code()):
                    self.add(doc, line, "env", name, "not found outside Markdown")

    def check_doc(self, path):
        doc = path.relative_to(self.root).as_posix()
        docdir = path.parent
        fence, fence_lang, cwd, heredoc = None, "", None, None
        self._cloned = set()
        for n, line in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
            m = FENCE.match(line)
            if fence:
                if m and m.group(1)[0] == fence[0] and len(m.group(1)) >= len(fence) and not m.group(2):
                    fence = None
                    continue
                if heredoc:
                    if line.strip() == heredoc:
                        heredoc = None
                    continue
                if fence_lang in SHELL_LANGS:
                    # `<<<` is a here-string, not a heredoc (avatar#248). Every line is searched for a heredoc, also
                    # a line of a plain block that is not read as a command.
                    h = re.search(r"(?<!<)<<-?(?!<)\s*['\"]?([A-Za-z_][A-Za-z0-9_]*)['\"]?", line)
                    if fence_lang or looks_like_command(line):
                        cwd = self.check_commands(doc, docdir, n, line, cwd)
                    if h:
                        heredoc = h.group(1)  # the lines up to the terminator are data, not commands
                self.check_env(doc, n, line)
                continue
            if m:
                fence, fence_lang, cwd, heredoc = m.group(1), m.group(2).lower(), None, None
                continue
            ref = REF_LINK.match(line)
            if ref:
                self.check_path(doc, docdir, n, ref.group(1), link=True)
            for span in INLINE_CODE.finditer(line):
                code = span.group(2).strip()
                self.check_path(doc, docdir, n, code)
                self.check_commands(doc, docdir, n, code)
            for link in LINK.finditer(INLINE_CODE.sub("", line)):
                self.check_path(doc, docdir, n, link.group(1), link=True)
            self.check_env(doc, n, line)

    def run(self):
        for p in doc_files(self.root):
            self.check_doc(p)
        return sorted(self.drifts.values(), key=lambda d: (d.doc, d.line, d.kind, d.value))


def main(argv=None):
    ap = argparse.ArgumentParser(description="Docs drift check (cxbyte/avatar#177)")
    ap.add_argument("dir", nargs="?", default=".")
    ap.add_argument("--env-prefix", action="append", default=[])
    ap.add_argument("--no-env", action="store_true")
    ap.add_argument("--json", action="store_true")
    try:
        args = ap.parse_args(argv)
    except SystemExit as e:
        return 2 if e.code else 0
    try:
        root = pathlib.Path(args.dir)
        if not root.is_dir():
            print(f"docs-drift: not a directory: {args.dir}", file=sys.stderr)
            return 2
        patterns, file_prefixes = read_ignore(root)
        if args.no_env:
            prefixes = []
        elif args.env_prefix:
            prefixes = args.env_prefix
        elif file_prefixes is not None:
            prefixes = file_prefixes
        else:
            prefixes = [default_prefix(root)]
        drifts = Checker(root, prefixes, patterns).run()
    except Exception as e:  # noqa: BLE001 - any error is exit 2, never 1
        print(f"docs-drift: error: {e}", file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps([d.as_dict() for d in drifts], ensure_ascii=False, indent=2))
    else:
        for d in drifts:
            print(d.text())
    return 1 if drifts else 0


if __name__ == "__main__":
    sys.exit(main())
