#!/usr/bin/env bash
# Tests of the distro packages and the signed repository pipeline (docs/SIGNING.md): the scripts parse (and pass
# shellcheck when it is installed), the signer carries the same repo_index.py, and tests/packaging/test_packaging.py
# runs the signer against fake tools and builds the .deb and .rpm from a stand-in tree. No network, no key.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

for f in packaging/*.sh packaging/spawn-sign packaging/deb/*.sh packaging/deb/postinst packaging/deb/postrm packaging/arch/*.sh packaging/arch/PKGBUILD; do
    bash -n "$f"
done
python3 -I -m py_compile packaging/repo_index.py
if command -v shellcheck >/dev/null 2>&1; then
    shellcheck -S error packaging/spawn-sign packaging/make-source.sh packaging/install-tree.sh packaging/build-pages.sh \
        packaging/version.sh packaging/rpm-install-test.sh packaging/deb/build-deb.sh packaging/deb/postinst packaging/deb/postrm \
        packaging/arch/build-pkg.sh
fi
python3 -I tests/packaging/test_packaging.py "$@"
# The signer keeps itself up to date only from a release it has checked.
python3 -I packaging/sign-update-test.py
