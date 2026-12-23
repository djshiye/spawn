"""Spawn's signed publishing and packages.

    python3 -I tests/packaging/test_packaging.py -v      (or tools/test-packaging.sh)

Checks, with no network and no real key:
- the signer (packaging/spawn-sign) run against fake gh, gpg, rpm and curl: it signs only what the
  Release workflow built from a commit on main, carries older releases over only when they are already
  signed by Dino's key, publishes a draft only after every check passed, and in auto mode keeps
  publishing until the site has it;
- the apt and pacman indexes (packaging/repo_index.py, and the copy inside the signer);
- the .deb and the .rpm built from a stand-in compiled tree: file list, paths, Replaces/Breaks;
- the workflows: actions pinned by SHA, nothing signed in GitHub, the release is a draft with provenance.
"""
from __future__ import annotations

import gzip
import hashlib
import importlib.util
import io
import lzma
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
PKG = ROOT / "packaging"
SIGN = PKG / "spawn-sign"
WF = ROOT / ".github/workflows"
FPR = "D49A308168257FDBF9D5AE14BD1AC1C6F56A7252"
ASSETS = ("spawn.noarch.rpm", "spawn.deb", "spawn.pkg.tar.xz")
SHA = "a" * 40
PY = sys.executable
UUID = "spawn@djshiye.github.io"
SCHEMA = "org.gnome.shell.extensions.spawn.gschema.xml"


def _load_repo_index():
    spec = importlib.util.spec_from_file_location("repo_index", PKG / "repo_index.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _tar(files: dict) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as t:
        for name, data in files.items():
            i = tarfile.TarInfo(name)
            i.size = len(data)
            t.addfile(i, io.BytesIO(data))
    return buf.getvalue()


def _fake_deb(path: Path, version: str, name: str = "spawn", arch: str = "all"):
    control = (f"Package: {name}\nVersion: {version}\nArchitecture: {arch}\n"
               f"Depends: gnome-shell (>= 51), gjs\nDescription: x\n").encode()
    members = [("debian-binary", b"2.0\n"), ("control.tar.xz", lzma.compress(_tar({"./control": control}))),
               ("data.tar.xz", lzma.compress(_tar({})))]
    out = b"!<arch>\n"
    for n, data in members:
        out += f"{n:<16}{0:<12}{0:<6}{0:<6}{'100644':<8}{len(data):<10}`\n".encode() + data
        if len(data) & 1:
            out += b"\n"
    path.write_bytes(out)


def _fake_pkg(path: Path, version: str, arch: str = "any"):
    info = (f"pkgname = spawn\npkgbase = spawn\npkgver = {version}\npkgdesc = x\n"
            f"arch = {arch}\nsize = 10\ndepend = gnome-shell\ndepend = gjs\n").encode()
    path.write_bytes(lzma.compress(_tar({".PKGINFO": info})))
    (path.parent / (path.name + ".sig")).write_bytes(b"sig-" + version.encode())


# ---- the signer, against fake tools -------------------------------------------------------

FAKES = {
    "gh": r'''
import os, shutil, sys
F = os.environ["FAKE"]; a = sys.argv[1:]
open(f"{F}/gh.log", "a").write(" ".join(a) + "\n")
def rd(name, default=""):
    p = f"{F}/{name}"
    return open(p).read() if os.path.exists(p) else default
def opt(name):
    return a[a.index(name) + 1] if name in a else None
rel = f"{F}/releases"
if a[:2] == ["auth", "status"]: sys.exit(0)
if a[:2] == ["attestation", "verify"]:
    if "--help" in a: sys.exit(0)
    ref, ident = opt("--source-ref"), opt("--cert-identity")
    ok = (os.path.basename(a[2]) in rd("attested").split()
          and opt("--repo") == "djshiye/spawn" and opt("--source-digest") == rd("tagsha").strip()
          and ident == f"https://github.com/djshiye/spawn/.github/workflows/release.yml@{ref}"
          and ref == rd("attest_ref", ref) and "--deny-self-hosted-runners" in a)
    sys.exit(0 if ok else 1)
if a[0] == "api":
    path = [x for x in a[1:] if x.startswith("repos/")][0]
    if "/contents/packaging/" in path: print(rd("mainkey", "PUBLIC KEY")); sys.exit(0)
    if "/git/ref/tags/" in path: print("commit " + rd("tagsha").strip()); sys.exit(0)
    if "/compare/main..." in path:
        assert path.endswith("..." + rd("tagsha").strip()), path
        print(rd("compare", "behind").strip()); sys.exit(0)
    # The repository itself: what the signer asks to tell "GitHub does not answer" from "no provenance".
    if path == "repos/djshiye/spawn": sys.exit(0)
    sys.exit(1)
def newest_first():
    return sorted(os.listdir(rel), key=lambda t: [int(x) for x in t[1:].split(".")], reverse=True)
def drafts():
    return rd("drafts").split()
if a[:2] == ["release", "view"]:
    tags = sorted(os.listdir(rel), key=lambda t: [int(x) for x in t[1:].split(".")])
    if "isDraft" in a:
        print("true" if a[2] in drafts() else "false"); sys.exit(0)
    if "assets" in a:
        print("\n".join(sorted(os.listdir(f"{rel}/{a[2]}")))); sys.exit(0)
    print(tags[-1]); sys.exit(0)
if a[:2] == ["release", "list"]:
    # What `--json tagName,isDraft -q '.[] | "\\(.tagName) \\(.isDraft)"'` prints, newest first;
    # a plain `gh release view` and `--exclude-drafts` never show a draft.
    assert "--json" in a and "--exclude-drafts" not in a
    rows = [f"{t} {'true' if t in drafts() else 'false'}" for t in newest_first()]
    print("\n".join(rows[:int(opt("--limit"))])); sys.exit(0)
if a[:2] == ["release", "edit"]:
    assert a[2] in drafts() and "--draft=false" in a, a
    open(f"{F}/drafts", "w").write(" ".join(t for t in drafts() if t != a[2])); sys.exit(0)
if a[:2] == ["release", "download"]:
    src = f"{rel}/{a[2]}/{opt('-p')}"
    if not os.path.exists(src): sys.exit(1)
    shutil.copy(src, opt("-D")); sys.exit(0)
if a[:2] == ["release", "upload"]:
    os.makedirs(f"{F}/uploaded", exist_ok=True); shutil.copy(a[3], f"{F}/uploaded/"); sys.exit(0)
if a[:2] == ["workflow", "run"]:
    open(f"{F}/workflow_runs", "a").write(" ".join(a) + "\n"); sys.exit(0)
if a[:2] == ["run", "list"]:
    print(rd("runs").strip()); sys.exit(0)
sys.exit(f"fake gh: unexpected {a}")
''',
    "gpg": r'''
import os, sys
F = os.environ["FAKE"]; a = sys.argv[1:]; FPR = "{FPR}"
if "--list-secret-keys" in a:
    print(f"sec:u:4096:1:BD1AC1C6F56A7252:1::::::scESC:\nfpr:::::::::{FPR}:"); sys.exit(0)
if "show-only" in a:
    if "OTHERKEY" in open(a[-1]).read():
        print("pub:-:4096:1:AAAAAAAAAAAAAAAA:1::::::scESC:\nfpr:::::::::" + "B" * 40 + ":"); sys.exit(0)
    print(f"pub:-:4096:1:BD1AC1C6F56A7252:1::::::scESC:\nfpr:::::::::{FPR}:"); sys.exit(0)
if "--dearmor" in a:
    sys.stdout.write(sys.stdin.read()); sys.exit(0)
if "--detach-sign" in a or "--clearsign" in a:
    out = a[a.index("-o") + 1] if "-o" in a else a[-1] + ".asc"
    open(f"{F}/signed.log", "a").write(os.path.basename(a[-1]) + "\n")
    open(out, "w").write("SIG\n"); sys.exit(0)
sys.exit(f"fake gpg: unexpected {a}")
'''.replace("{FPR}", FPR),
    "gpgv": r'''
import sys
files = [x for x in sys.argv[1:] if not x.startswith("--") and "main.gpg" not in x]
sys.exit(1 if "BAD" in open(files[0]).read() else 0)
''',
    "rpmsign": r'''
import os, sys
F = os.environ["FAKE"]
for p in sys.argv[1:]:
    if p.endswith(".rpm"):
        open(f"{F}/rpmsign.log", "a").write(os.path.basename(p) + "\n")
        open(p, "a").write("SIGNED\n")
''',
    "rpmkeys": r'''
import sys
a = sys.argv[1:]
if "--import" in a: sys.exit(0)
sys.exit(0 if "SIGNED" in open(a[-1]).read() else 1)
''',
    "rpm": r'''
import sys
a = sys.argv[1:]
name, ver, rel, arch = open(a[-1]).read().split("\n")[0].split()
fmt = a[a.index("--qf") + 1].replace("\\n", "\n")
sys.stdout.write(fmt.replace("%{name}", name).replace("%{version}", ver).replace("%{release}", rel)
                 .replace("%{arch}", arch))
''',
    "createrepo_c": r'''
import os, sys
d = sys.argv[-1]; os.makedirs(f"{d}/repodata", exist_ok=True)
open(f"{d}/repodata/repomd.xml", "w").write(" ".join(sorted(n for n in os.listdir(d) if n.endswith(".rpm"))))
''',
    "curl": r'''
import os, sys
F = os.environ["FAKE"]
p = f"{F}/site_version"
if not os.path.exists(p): sys.exit(22)
sys.stdout.write(open(p).read())
''',
    "notify-send": r'''
import os, sys
open(os.environ["FAKE"] + "/notify.log", "a").write(sys.argv[-2] + " | " + sys.argv[-1] + "\n")
''',
}




def _rpm(path: Path, ver: str, signed=False, name="spawn"):
    path.write_text(f"{name} {ver} 1.fc45 noarch\n" + ("SIGNED\n" if signed else ""))


def _add_release(fake: Path, tag: str, files: dict):
    d = fake / "releases" / tag
    d.mkdir(parents=True)
    sums = []
    for name, src in files.items():
        data = src.read_bytes() if isinstance(src, Path) else src
        (d / name).write_bytes(data)
        if name != "dnf-repo.tar.gz":
            sums.append(f"{hashlib.sha256(data).hexdigest()}  {name}")
    (d / "SHA256SUMS").write_text("\n".join(sums) + "\n")


def _new_release(tmp: Path, fake: Path, ver: str):
    """A release as release.yml makes it: the three packages under fixed names, plus SHA256SUMS."""
    src = tmp / f"src-{ver}"
    src.mkdir()
    _rpm(src / "s.rpm", ver)
    _fake_deb(src / "s.deb", f"{ver}-1")
    _fake_pkg(src / "s.pkg.tar.xz", f"{ver}-1")
    _add_release(fake, f"v{ver}", {"spawn.noarch.rpm": src / "s.rpm", "spawn.deb": src / "s.deb",
                                   "spawn.pkg.tar.xz": src / "s.pkg.tar.xz"})


def _old_bundle(tmp: Path) -> bytes:
    """The signed repository published with 1.1: 1.1 and 1.0, with parts of 1.0 tampered with after
    signing (those must not be carried over)."""
    site = tmp / "oldsite"
    for d in ("rpms/repodata", "apt", "arch"):
        (site / d).mkdir(parents=True)
    _rpm(site / "rpms/spawn-1.1-1.fc45.noarch.rpm", "1.1", signed=True)
    _rpm(site / "rpms/spawn-1.0-1.fc45.noarch.rpm", "1.0", signed=True)
    _rpm(site / "rpms/spawn-0.9-1.fc45.noarch.rpm", "0.9", signed=True)          # out of the window
    _rpm(site / "rpms/evil-1.0-1.fc45.noarch.rpm", "1.0", signed=True, name="evil")
    (site / "rpms/repodata/repomd.xml").write_text("old")
    _fake_deb(site / "apt/spawn_1.1-1_all.deb", "1.1-1")
    _fake_deb(site / "apt/spawn_1.0-1_all.deb", "1.0-1")
    _load_repo_index().apt_index(str(site / "apt"))
    (site / "apt/Release.gpg").write_text("SIG\n")
    _fake_deb(site / "apt/spawn_1.0-1_all.deb", "1.0-1+evil")                    # changed after signing
    _fake_pkg(site / "arch/spawn-1.1-1-any.pkg.tar.xz", "1.1-1")
    _fake_pkg(site / "arch/spawn-1.0-1-any.pkg.tar.xz", "1.0-1")
    (site / "arch/spawn-1.0-1-any.pkg.tar.xz.sig").write_text("BAD\n")           # bad signature
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as t:
        for d in ("rpms", "apt", "arch"):
            t.add(site / d, arcname=d)
    return buf.getvalue()


def _read(p: Path) -> str:
    return p.read_text() if p.exists() else ""


# ---- the repository indexes ----------------------------------------------------------------

class RepoIndex(unittest.TestCase):
    def setUp(self):
        self.ri = _load_repo_index()
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)

    def test_signer_carries_the_same_repo_index(self):
        m = re.search(r"REPO_INDEX_PY=\$\(cat <<'REPO_INDEX_EOF'\n(.*?)REPO_INDEX_EOF\n\)", SIGN.read_text(), re.S)
        self.assertTrue(m)
        self.assertEqual(m.group(1), (PKG / "repo_index.py").read_text())

    def test_apt_index(self):
        _fake_deb(self.tmp / "spawn_1.0-1_all.deb", "1.0-1")
        _fake_deb(self.tmp / "spawn_1.1-1_all.deb", "1.1-1")
        self.assertEqual(self.ri.deb_info(str(self.tmp / "spawn_1.1-1_all.deb")), ("spawn", "1.1-1"))
        self.ri.apt_index(str(self.tmp))
        packages = (self.tmp / "Packages").read_bytes()
        self.assertEqual(gzip.decompress((self.tmp / "Packages.gz").read_bytes()), packages)
        self.assertEqual(packages.count(b"Package: spawn"), 2)
        self.assertIn(b"Filename: ./spawn_1.1-1_all.deb", packages)
        self.assertIn(f" {hashlib.sha256(packages).hexdigest()} {len(packages)} Packages\n", (self.tmp / "Release").read_text())

    def test_arch_db_has_only_the_newest_with_its_signature(self):
        for v in ("1.0-1", "1.9-1", "1.10-1"):
            _fake_pkg(self.tmp / f"spawn-{v}-any.pkg.tar.xz", v)
        self.ri.arch_db(str(self.tmp), "spawn")
        with tarfile.open(self.tmp / "spawn.db") as t:
            names = t.getnames()
        self.assertEqual(names, ["spawn-1.10-1", "spawn-1.10-1/desc"])

    def test_bad_names_are_refused(self):
        _fake_deb(self.tmp / "x.deb", "1.0; rm -rf /")
        with self.assertRaises(SystemExit):
            self.ri.deb_info(str(self.tmp / "x.deb"))


# ---- the signer, against fake tools ----------------------------------------------------------

@unittest.skipUnless(all(map(shutil.which, ("bash", "tar", "sha256sum", "flock"))), "needs bash, tar, sha256sum, flock")
class Signer(unittest.TestCase):
    def setUp(self):
        tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, tmp)
        fake, bin_, conf = tmp / "fake", tmp / "bin", tmp / "config"
        fake.mkdir()
        bin_.mkdir()
        (conf / "spawn-signing").mkdir(parents=True)
        (conf / "spawn-signing/key-fingerprint").write_text(FPR + "\n")
        for name, body in FAKES.items():
            p = bin_ / name
            p.write_text(f"#!{PY}\n{body}")
            p.chmod(0o755)
        (fake / "tagsha").write_text(SHA + "\n")
        for v in ("1.0", "1.1", "1.2"):
            _new_release(tmp, fake, v)
        (fake / "releases/v1.1/dnf-repo.tar.gz").write_bytes(_old_bundle(tmp))
        (fake / "attested").write_text(" ".join(ASSETS))
        self.env = dict(os.environ, PATH=f"{bin_}:{os.environ['PATH']}", FAKE=str(fake),
                        XDG_CONFIG_HOME=str(conf), XDG_RUNTIME_DIR=str(tmp), HOME=str(tmp))
        self.fake, self.conf = fake, conf / "spawn-signing"

    def run_sign(self, *args):
        return subprocess.run(["bash", str(SIGN), *args], env=self.env, capture_output=True, text=True,
                              timeout=90, check=False)

    def calls(self):
        return _read(self.fake / "gh.log").splitlines()

    def test_signs_only_the_attested_release_and_carries_over_only_signed_packages(self):
        r = self.run_sign("v1.2")
        self.assertEqual(r.returncode, 0, r.stderr + r.stdout)
        # Only the new release's package was signed; the older ones were not signed again.
        self.assertEqual(_read(self.fake / "rpmsign.log").split(), ["spawn-1.2-1.fc45.noarch.rpm"])
        with tarfile.open(self.fake / "uploaded/dnf-repo.tar.gz") as t:
            names = set(t.getnames())
        for n in ("rpms/spawn-1.2-1.fc45.noarch.rpm", "rpms/spawn-1.1-1.fc45.noarch.rpm",
                  "rpms/spawn-1.0-1.fc45.noarch.rpm", "rpms/repodata/repomd.xml.asc",
                  "apt/spawn_1.2-1_all.deb", "apt/spawn_1.1-1_all.deb", "apt/InRelease", "apt/Release.gpg",
                  "arch/spawn-1.2-1-any.pkg.tar.xz", "arch/spawn-1.1-1-any.pkg.tar.xz",
                  "arch/spawn.db", "arch/spawn.db.sig"):
            self.assertIn(n, names)
        # Another package, outside the window, changed after signing, or a bad signature: left out.
        for n in ("rpms/evil-1.0-1.fc45.noarch.rpm", "rpms/spawn-0.9-1.fc45.noarch.rpm",
                  "apt/spawn_1.0-1_all.deb", "arch/spawn-1.0-1-any.pkg.tar.xz"):
            self.assertNotIn(n, names)
        log = "\n".join(self.calls())
        self.assertGreaterEqual(log.count("attestation verify"), 3)
        self.assertIn(f"--source-digest {SHA}", log)
        self.assertIn("--repo djshiye/spawn", log)
        self.assertIn("workflow run repo.yml --repo djshiye/spawn --ref main -f tag=v1.2",
                      _read(self.fake / "workflow_runs"))

    def test_a_draft_is_published_only_after_it_is_signed_and_uploaded(self):
        (self.fake / "drafts").write_text("v1.2")
        r = self.run_sign("v1.2")
        self.assertEqual(r.returncode, 0, r.stderr + r.stdout)
        calls = self.calls()
        pos = {k: next(i for i, c in enumerate(calls) if c.startswith(k)) for k in
               ("attestation verify", "release upload", "release edit", "workflow run repo.yml")}
        self.assertLess(pos["attestation verify"], pos["release upload"])
        self.assertLess(pos["release upload"], pos["release edit"])
        self.assertLess(pos["release edit"], pos["workflow run repo.yml"])
        self.assertIn("release edit v1.2 --repo djshiye/spawn --draft=false", calls)

    def test_the_newest_release_is_the_default_even_as_a_draft(self):
        (self.fake / "drafts").write_text("v1.2")
        self.assertEqual(self.run_sign().returncode, 0)
        self.assertIn("release edit v1.2", "\n".join(self.calls()))

    def test_nothing_is_signed_without_build_provenance(self):
        for missing in ASSETS:
            with self.subTest(missing=missing):
                for f in ("rpmsign.log", "signed.log", "gh.log"):
                    (self.fake / f).unlink(missing_ok=True)
                (self.fake / "drafts").write_text("v1.2")
                (self.fake / "attested").write_text(" ".join(n for n in ASSETS if n != missing))
                r = self.run_sign("v1.2")
                self.assertEqual(r.returncode, 3, r.stderr)
                self.assertIn("NOT signed", r.stderr)
                self.assertIn(missing, r.stderr)
                self.assertFalse((self.fake / "rpmsign.log").exists())
                self.assertFalse((self.fake / "signed.log").exists())
                self.assertFalse((self.fake / "uploaded").exists())
                self.assertFalse((self.fake / "workflow_runs").exists())
                self.assertFalse(any(c.startswith("release edit") for c in self.calls()))

    def test_nothing_is_signed_when_the_attestation_is_for_another_commit_or_run(self):
        (self.fake / "attest_ref").write_text("refs/heads/some-branch")
        r = self.run_sign("v1.2")
        self.assertEqual(r.returncode, 3)
        self.assertFalse((self.fake / "rpmsign.log").exists())
        self.assertFalse((self.fake / "uploaded").exists())

    def test_nothing_is_signed_when_the_tag_is_not_on_main(self):
        for status in ("ahead", "diverged", ""):
            with self.subTest(status=status):
                (self.fake / "gh.log").unlink(missing_ok=True)
                (self.fake / "compare").write_text(status + "\n")
                r = self.run_sign("v1.2")
                self.assertEqual(r.returncode, 3)
                self.assertIn("is not on main", r.stderr)
                self.assertNotIn("release download", _read(self.fake / "gh.log"))
                self.assertFalse((self.fake / "rpmsign.log").exists())

    def test_the_key_on_main_must_be_the_signing_key(self):
        (self.fake / "mainkey").write_text("OTHERKEY")
        r = self.run_sign("v1.2")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("public key on main is not your key", r.stderr)
        self.assertFalse((self.fake / "rpmsign.log").exists())

    def test_a_package_that_does_not_match_the_checksums_stops_it(self):
        (self.fake / "releases/v1.2/spawn.deb").write_bytes(b"swapped")
        r = self.run_sign("v1.2")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("SHA256SUMS", r.stderr)
        self.assertFalse((self.fake / "rpmsign.log").exists())
        self.assertFalse((self.fake / "uploaded").exists())

    def test_a_package_of_another_version_stops_it(self):
        rel = self.fake / "releases/v1.2"
        _rpm(rel / "spawn.noarch.rpm", "1.1")
        sums = "".join(f"{hashlib.sha256((rel / n).read_bytes()).hexdigest()}  {n}\n" for n in ASSETS)
        (rel / "SHA256SUMS").write_text(sums)
        r = self.run_sign("v1.2")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("is not spawn v1.2", r.stderr)
        self.assertFalse((self.fake / "uploaded").exists())

    def test_auto_signs_then_says_published_once(self):
        (self.fake / "drafts").write_text("v1.2")
        (self.fake / "site_version").write_text("1.1-1\n")
        self.assertEqual(self.run_sign("auto").returncode, 0)
        last = _read(self.fake / "notify.log").splitlines()[-1]
        self.assertTrue(last.startswith("Spawn 1.2 is signed, publishing it now"))
        (self.fake / "releases/v1.2/dnf-repo.tar.gz").write_bytes(b"x")
        (self.fake / "drafts").write_text("")
        (self.fake / "runs").write_text("completed\n")
        (self.fake / "site_version").write_text("1.2-1\n")
        self.assertEqual(self.run_sign("auto").returncode, 0)
        self.assertTrue(_read(self.fake / "notify.log").splitlines()[-1].startswith("Spawn 1.2 is published"))
        self.assertEqual(self.run_sign("auto").returncode, 0)
        self.assertEqual(len(_read(self.fake / "notify.log").splitlines()), 2)

    def test_auto_says_not_signed_and_why(self):
        (self.fake / "attested").write_text("")
        self.assertEqual(self.run_sign("auto").returncode, 1)
        note = _read(self.fake / "notify.log")
        self.assertIn("Spawn 1.2 was NOT signed", note)
        self.assertIn("build provenance", note)
        self.assertTrue((self.conf / "auto-failed-v1.2").exists())

    def test_auto_retries_a_failed_publish_a_few_times_then_stops(self):
        (self.fake / "releases/v1.2/dnf-repo.tar.gz").write_bytes(b"x")
        (self.fake / "site_version").write_text("1.1-1\n")
        (self.fake / "runs").write_text("completed\n")
        marker = self.conf / "publishing-v1.2"
        for n in (1, 2, 3):
            self.assertEqual(self.run_sign("auto").returncode, 0)
            self.assertEqual(len(_read(self.fake / "workflow_runs").splitlines()), n)
            old = time.time() - 1300
            os.utime(marker, (old, old))
        self.assertEqual(self.run_sign("auto").returncode, 1)
        self.assertIn("signed but NOT published", _read(self.fake / "notify.log").splitlines()[-1])


# ---- the packages, built from a stand-in compiled tree ----------------------------------------

def _stand_in_source(dest: Path, version: str) -> Path:
    """What packaging/make-source.sh makes: the repository files the packaging needs plus build/."""
    root = dest / f"spawn-{version}"
    shutil.copytree(PKG, root / "packaging", ignore=shutil.ignore_patterns("__pycache__"))
    shutil.copy(ROOT / "LICENSE", root / "LICENSE")
    shutil.copy(ROOT / "README.md", root / "README.md")
    (root / "docs").mkdir()
    for n in ("INSTALL.md", "SIGNING.md"):
        if (ROOT / "docs" / n).exists():
            shutil.copy(ROOT / "docs" / n, root / "docs" / n)
    b = root / "build"
    (b / "schemas").mkdir(parents=True)
    (b / "data/migration/arcmenu").mkdir(parents=True)
    (b / "ui").mkdir()
    for f in ("extension.js", "prefs.js", "stylesheet.css", "ui/menu.js"):
        (b / f).write_text("// stand-in\n")
    (b / "ui/menu.d.ts").write_text("export {};\n")
    (b / ".built").write_text("")
    (b / "metadata.json").write_text(
        '{\n  "uuid": "%s",\n  "name": "Spawn",\n  "shell-version": ["51"],\n  "version-name": "%s"\n}\n' % (UUID, version))
    xml = (ROOT / "schemas" / SCHEMA).read_text()
    xml = re.sub(r'\s*<key name="dev-mode".*?</key>', "", xml, flags=re.S)
    (b / "schemas" / SCHEMA).write_text(xml)
    (b / "schemas/gschemas.compiled").write_bytes(b"x")
    (b / "data/migration/arcmenu/gschemas.compiled").write_bytes(b"arcmenu")
    return root


def _spec_version() -> str:
    return re.search(r"^Version:\s+(\S+)", (PKG / "spawn.spec").read_text(), re.M).group(1)


class Packages(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.ver = _spec_version()
        self.src = _stand_in_source(self.tmp, self.ver)

    def _check_tree(self, files: set):
        ext = f"usr/share/gnome-shell/extensions/{UUID}"
        for f in ("extension.js", "prefs.js", "metadata.json", "stylesheet.css", "ui/menu.js",
                  "data/migration/arcmenu/gschemas.compiled"):
            self.assertIn(f"{ext}/{f}", files)
        self.assertIn(f"usr/share/glib-2.0/schemas/{SCHEMA}", files)
        self.assertIn("usr/bin/spawn-enable", files)
        # The schema is the system one only, and nothing of the build leaks in.
        self.assertFalse([f for f in files if f.startswith(ext + "/schemas")], "schemas/ must not be in the extension")
        self.assertFalse([f for f in files if f.endswith(".d.ts") or f.endswith("/.built")])
        # Only the arcmenu compiled schema.
        self.assertEqual([f for f in files if f.endswith("gschemas.compiled")],
                         [f"{ext}/data/migration/arcmenu/gschemas.compiled"])

    @unittest.skipUnless(shutil.which("dpkg-deb"), "needs dpkg-deb")
    def test_deb(self):
        out = self.tmp / "out"
        r = subprocess.run(["sh", "packaging/deb/build-deb.sh", self.ver, str(out)], cwd=self.src, capture_output=True,
                           text=True, env=dict(os.environ, SOURCE_DATE_EPOCH="1700000000"))
        self.assertEqual(r.returncode, 0, r.stderr)
        deb = out / f"spawn_{self.ver}-1_all.deb"
        info = subprocess.run(["dpkg-deb", "-f", str(deb)], capture_output=True, text=True).stdout
        fields = dict(l.split(": ", 1) for l in info.splitlines() if not l.startswith(" ") and ": " in l)
        self.assertEqual(fields["Package"], "spawn")
        self.assertEqual(fields["Version"], f"{self.ver}-1")
        self.assertEqual(fields["Architecture"], "all")
        # The old Elite package (below 0.2.0) owns the same files: spawn replaces it in one apt transaction.
        self.assertEqual(fields["Replaces"], "elite (<< 0.2.0~)")
        self.assertEqual(fields["Breaks"], "elite (<< 0.2.0~)")
        self.assertIn("gnome-shell (>= 51)", fields["Depends"])
        self.assertNotIn("Conflicts", fields)
        listing = subprocess.run(["dpkg-deb", "-c", str(deb)], capture_output=True, text=True).stdout
        files = {l.split()[-1].lstrip("./") for l in listing.splitlines() if not l.startswith("d")}
        self._check_tree(files)
        self.assertIn("usr/share/keyrings/spawn.asc", files)
        self.assertIn("usr/share/spawn/apt/spawn.sources", files)
        self.assertIn("usr/share/spawn/apt/spawn.pref", files)
        self.assertNotIn("etc/yum.repos.d/spawn.repo", files)
        # control scripts parse
        for script in ("postinst", "postrm"):
            d = self.tmp / "ctl"
            subprocess.run(["dpkg-deb", "-e", str(deb), str(d)], check=True)
            self.assertEqual(subprocess.run(["sh", "-n", str(d / script)]).returncode, 0)

    @unittest.skipUnless(shutil.which("rpmbuild") and shutil.which("glib-compile-schemas"), "needs rpmbuild and glib-compile-schemas")
    def test_rpm(self):
        top = self.tmp / "rpmbuild"
        (top / "SOURCES").mkdir(parents=True)
        tarball = top / "SOURCES" / f"spawn-{self.ver}.tar.gz"
        with tarfile.open(tarball, "w:gz") as t:
            t.add(self.src, arcname=self.src.name)
        r = subprocess.run(["rpmbuild", "-bb", "--nodeps", "--define", f"_topdir {top}", "--define", "dist .fc45",
                            str(self.src / "packaging/spawn.spec")], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout[-2000:] + r.stderr[-2000:])
        rpm = next((top / "RPMS/noarch").glob("spawn-*.noarch.rpm"))
        q = lambda *a: subprocess.run(["rpm", "-qp", "--nosignature", *a, str(rpm)], capture_output=True, text=True).stdout
        self.assertEqual(q("--qf", "%{name} %{version}-%{release} %{arch}").strip(), f"spawn {self.ver}-1.fc45 noarch")
        files = {f.lstrip("/") for f in q("-l").split()}
        self._check_tree(files)
        self.assertIn("etc/yum.repos.d/spawn.repo", files)
        self.assertIn("etc/pki/rpm-gpg/RPM-GPG-KEY-spawn", files)
        self.assertIn("gnome-shell >= 51", q("-R"))
        # The old gnome-shell-extension-spawn name still moves to this package, and nothing needs elite.
        self.assertIn("gnome-shell-extension-spawn", q("--obsoletes"))
        self.assertNotIn("elite", q("-R") + q("--obsoletes") + q("--conflicts"))


# ---- the files and workflows around it ---------------------------------------------------------

class PublishingFiles(unittest.TestCase):
    def test_the_key_is_dinos(self):
        key = PKG / "RPM-GPG-KEY-spawn"
        self.assertIn("BEGIN PGP PUBLIC KEY BLOCK", key.read_text())
        if shutil.which("gpg"):
            out = subprocess.run(["gpg", "--batch", "--with-colons", "--show-keys", str(key)], capture_output=True, text=True).stdout
            fprs = [l.split(":")[9] for l in out.splitlines() if l.startswith("fpr:")]
            self.assertEqual(fprs[0], FPR)
        # Same key as trayicons and fedora-glass: the file is one and the same.
        self.assertNotIn("PRIVATE", key.read_text())

    def test_the_fingerprint_is_the_same_everywhere(self):
        pretty = " ".join(FPR[i:i + 4] for i in range(0, 40, 4))
        for f in (ROOT / "docs/SIGNING.md", ROOT / "docs/INSTALL.md", ROOT / "pages/index.html", ROOT / "README.md"):
            text = f.read_text()
            self.assertTrue(FPR in text or pretty in re.sub(r" +", " ", text), f"{f.name} lacks the fingerprint")
            for m in re.findall(r"\b[0-9A-F]{40}\b", text):
                self.assertEqual(m, FPR, f.name)

    def test_packages_carry_the_repository_and_key(self):
        repo = (PKG / "spawn.repo").read_text()
        self.assertIn("baseurl=https://djshiye.github.io/spawn/rpms/", repo)
        self.assertIn("includepkgs=spawn", repo)
        self.assertIn("gpgcheck=1", repo)
        self.assertIn("repo_gpgcheck=1", repo)
        self.assertIn("gpgkey=file:///etc/pki/rpm-gpg/RPM-GPG-KEY-spawn", repo)
        self.assertNotIn("gpgcheck=0", repo)
        self.assertIn("URIs: https://djshiye.github.io/spawn/apt/", (PKG / "deb/spawn.sources").read_text())
        self.assertIn("Signed-By: /usr/share/keyrings/spawn.asc", (PKG / "deb/spawn.sources").read_text())
        pref = (PKG / "deb/spawn.pref").read_text()
        self.assertIn("Package: *\nPin: origin \"djshiye.github.io\"\nPin-Priority: -1", pref)

    def test_arch_packages_are_xz_for_the_signer(self):
        self.assertIn("PKGEXT=.pkg.tar.xz", (PKG / "arch/build-pkg.sh").read_text())
        pkgbuild = (PKG / "arch/PKGBUILD").read_text()
        self.assertIn("pkgname=spawn", pkgbuild)
        self.assertIn("'gnome-shell>=51'", pkgbuild)
        self.assertNotIn("conflicts", pkgbuild)    # nothing about elite is needed on Arch
        self.assertNotIn("replaces", pkgbuild)

    def test_versions_agree(self):
        meta = re.search(r'"version-name":\s*"([^"]+)"', (ROOT / "metadata.json").read_text()).group(1)
        r = subprocess.run(["sh", str(PKG / "version.sh")], capture_output=True, text=True)
        self.assertEqual(r.stdout.strip(), meta)
        self.assertEqual(_spec_version(), meta)

    def test_workflows_pin_every_action(self):
        for wf in sorted(WF.glob("*.yml")):
            for m in re.finditer(r"^\s*(?:-\s+)?uses:\s*(\S+)", wf.read_text(), re.M):
                ref = m.group(1)
                if ref.startswith("./"):
                    continue
                self.assertRegex(ref, r"@(?:[0-9a-f]{40}|[0-9a-f]{64})$", f"{wf.name}: {ref} is not pinned by commit")

    def test_workflow_containers_are_pinned_by_digest(self):
        for wf in sorted(WF.glob("*.yml")):
            for m in re.finditer(r"^\s*container:\s*(\S+)", wf.read_text(), re.M):
                self.assertRegex(m.group(1), r"@sha256:[0-9a-f]{64}$", f"{wf.name}: {m.group(1)}")
        text = (WF / "release.yml").read_text() + (WF / "repo.yml").read_text()
        self.assertNotRegex(text, r"ubuntu:26\.04|fedora:4[34]")

    def test_nothing_is_signed_in_github(self):
        for wf in sorted(WF.glob("*.yml")):
            text = wf.read_text()
            self.assertNotRegex(text, r"secrets\.(?!GITHUB_TOKEN)", f"{wf.name} uses a secret")
            self.assertNotRegex(text, r"--import-secret|--secret-keys|--detach-sign|rpmsign|PRIVATE KEY|--import\s+<\(echo", f"{wf.name} signs")
            self.assertNotIn("GPG_PRIVATE", text)
            self.assertNotIn("pull_request_target", text)

    def test_release_is_a_draft_with_provenance_and_the_names_the_signer_wants(self):
        rel = (WF / "release.yml").read_text()
        self.assertRegex(rel, r"tags:\s*\[\"v\*\"\]")
        self.assertIn("workflow_dispatch:", rel)
        self.assertIn("gh release create", rel)
        self.assertIn("--draft", rel)
        self.assertIn("actions/attest-build-provenance@", rel)
        self.assertIn("id-token: write", rel)
        self.assertIn("attestations: write", rel)
        for n in ("spawn.noarch.rpm", "spawn.deb", "spawn.pkg.tar.xz", "SHA256SUMS"):
            self.assertIn(n, rel)
        # The only job allowed to write is the last one.
        self.assertEqual(rel.count("contents: write"), 1)
        self.assertIn("is not on main", rel)
        self.assertIn("git merge-base --is-ancestor", rel)
        # GNOME 51 only: Fedora 45, Ubuntu 26.10, Arch.
        self.assertIn("fedora:45@", rel)
        self.assertIn("ubuntu:26.10@", rel)
        self.assertIn("archlinux@", rel)
        # The packages come from the one compiled tarball.
        self.assertIn("packaging/make-source.sh", rel)

    def test_signer_checks_provenance_before_signing(self):
        s = SIGN.read_text()
        self.assertIn("gh attestation verify", s)
        self.assertIn("--deny-self-hosted-runners", s)
        self.assertIn("--draft=false", s)
        self.assertLess(s.index("attested \"$f\""), s.index("rpmsign --define"))
        self.assertIn("REPO=djshiye/spawn", s)
        self.assertIn("CONF=\"${XDG_CONFIG_HOME:-$HOME/.config}/spawn-signing\"", s)
        self.assertIn("spawn-sign.timer", s)
        self.assertIn("enable-auto", s)

    def test_repo_workflow_checks_before_it_publishes(self):
        repo = (WF / "repo.yml").read_text()
        self.assertIn("permissions: {}", repo)
        self.assertIn("workflow_dispatch:", repo)
        self.assertIn("gpgv --keyring ./key.gpg site/rpms/repodata/repomd.xml.asc", repo)
        self.assertIn("rpmkeys --root", repo)
        self.assertIn("pacman -Swdd --noconfirm spawn", repo)
        self.assertIn("apt-get download \"spawn=", repo)
        self.assertIn("github.repository == 'djshiye/spawn' && github.ref == 'refs/heads/main'", repo)
        self.assertIn("Never go back to an older version", repo)
        # The only job with pages/id-token write is the one after the apt and pacman checks.
        self.assertEqual(repo.count("pages: write"), 1)
        self.assertIn("needs: [apt, pacman]", repo)
        self.assertIn("SITE: https://djshiye.github.io/${{ github.event.repository.name }}", repo)

    def test_old_local_publishing_is_gone(self):
        for f in ("tools/publish.sh", "tools/release.sh", "tools/lib/signing.sh", "tools/make-signing-key.sh"):
            self.assertFalse((ROOT / f).exists(), f"{f} would publish around the new pipeline")


if __name__ == "__main__":
    unittest.main()
