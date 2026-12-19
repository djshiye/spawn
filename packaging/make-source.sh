#!/bin/sh
# Makes the source tarball the distro packages are built from: the repository (git archive of HEAD)
# plus the compiled release build in build/. Compiling happens once, here, on the machine that runs
# this (the Release workflow's build job), so the Fedora, Ubuntu and Arch builds ship the same bytes
# and need neither Node.js nor the npm registry.
#
#   packaging/make-source.sh OUT_DIR       writes OUT_DIR/spawn-<version>.tar.gz
#
# Run from the repository root with `npm ci --ignore-scripts` done. Needs git, node, tar, gzip, zip, glib-compile-schemas.
set -eu
out="$(mkdir -p "$1" && cd "$1" && pwd)"
ver="$(sh packaging/version.sh)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
tools/build.sh --release --out "$work/out" >&2
rm -f "$work/out/build/.built"
git archive --format=tar --prefix="spawn-$ver/" -o "$work/src.tar" HEAD
epoch="$(git log -1 --format=%ct)"
# One tarball: the git archive, then build/ under the same prefix (sorted, fixed owner and time).
mkdir -p "$work/pack/spawn-$ver"
tar -xf "$work/src.tar" -C "$work/pack"
cp -R "$work/out/build" "$work/pack/spawn-$ver/build"
(cd "$work/pack" && find "spawn-$ver" -mindepth 0 | LC_ALL=C sort \
    | tar --no-recursion --owner=0 --group=0 --numeric-owner --mtime="@$epoch" -cf - -T - | gzip -n > "$out/spawn-$ver.tar.gz")
echo "$out/spawn-$ver.tar.gz"
