# Releasing Spawn

Spawn is distributed as signed packages from repositories on GitHub Pages (https://djshiye.github.io/spawn/): an RPM for Fedora 45,
a `.deb` for Ubuntu 26.10 and an Arch package, all for GNOME 51. It is not published on extensions.gnome.org. The packages are
named `spawn` everywhere, which is also the name the Elite bundle depends on, so Elite and the system updater update the same
package.

How the signing works, and what it does and does not protect, is in [SIGNING.md](SIGNING.md). In short: the Release workflow
builds unsigned packages as a **draft** release with build provenance attestations; `packaging/spawn-sign`, on Dino's PC, checks
the provenance, signs, uploads `dnf-repo.tar.gz`, publishes the draft and starts the Repositories workflow, which has no key and
publishes only what verifies. The private key is never on GitHub.

## Versions

`package.json` `version` is the single source of truth. Two places mirror it and `tools/bump-version.sh --check` (run by CI and
the Release workflow) fails if any differs:

- `metadata.json` `version-name` (shown by GNOME's Extensions app; the `.deb`, the Arch package and the tag follow it),
- `packaging/spawn.spec` `Version:` and the newest `%changelog` entry.

`metadata.json` `"version"` (an integer) is GNOME's extension counter and is not used by the packages. The RPM release is
`1.fc45`, the `.deb` and Arch releases are `1`.

## Cut a release

1. Finish the work on `main`. CI (`.github/workflows/ci.yml`) must be green; the Release workflow runs it first. Also run
   `tools/dev-shell.sh all` locally for the shell scenarios CI does not run. Move the `CHANGELOG.md` "Unreleased" entries under
   the new version.
2. `tools/bump-version.sh 1.9.0 "what changed"` (updates package.json, package-lock.json, metadata.json, the spec and its
   changelog), review, commit, and get it onto GitHub's `main` through a pull request.
3. If the supported shell changed: edit `shell-version` in `metadata.json`, `%global min_shell` in `packaging/spawn.spec`,
   `Depends: gnome-shell (>= N)` in `packaging/deb/control.in`, `depends` in `packaging/arch/PKGBUILD`, and the pinned images in
   the two workflows.
4. Push the tag `v<version>` (for example `v1.9.0`) for a commit that is on `main`, or run **Actions, Release, Run workflow** on
   `main`. The tag must equal `version-name`, or the run stops.
5. Sign it on Dino's PC: `spawn-sign` (or let the `enable-auto` timer do it within 10 minutes). It publishes the draft and
   starts the Repositories workflow; the site serves the new version a few minutes later.

The Release workflow: `gate` (main only, version agrees), `checks` (ci.yml), `build` (`npm ci --ignore-scripts`, then
`packaging/make-source.sh`: the release build in `spawn-<version>.tar.gz` next to the sources, checked for test hooks), then
`rpm` (built with rpmbuild in Fedora 45 and installed, removed and upgraded there), `deb` (Ubuntu 26.10, installed and removed)
and `arch` (makepkg, installed and removed), and last `release` (the draft, `SHA256SUMS`, provenance). The compiled extension is
built once, so all three packages hold the same bytes.

## What the packages install

The same files on all three, laid out by `packaging/install-tree.sh` (the RPM spec calls it too):

- `/usr/share/gnome-shell/extensions/spawn@djshiye.github.io/`: the `build/` tree minus `schemas/`, `.built` and `*.d.ts`.
  `data/migration/arcmenu/gschemas.compiled` (ArcMenu's schema, read by the settings import) is shipped on purpose.
- `/usr/share/glib-2.0/schemas/org.gnome.shell.extensions.spawn.gschema.xml`, compiled by glib2's file trigger (rpm), dpkg's
  trigger (deb) or pacman's hook. It is in the system schema directory, not in the extension folder, so a defaults override
  there (Elite's) applies. `src/extension.ts` uses the default schema source when the extension has no `schemas/`.
- `/usr/bin/spawn-enable`.
- The update source and the key: RPM `/etc/yum.repos.d/spawn.repo` and `/etc/pki/rpm-gpg/RPM-GPG-KEY-spawn`; deb
  `/usr/share/keyrings/spawn.asc` (the apt source and pin are put in `/etc/apt` by postinst and taken out by postrm).

Replacing the old Elite package: Elite below 0.2.0 owns the extension and schema files. The `.deb` has
`Replaces: elite (<< 0.2.0~)` and `Breaks: elite (<< 0.2.0~)`; the RPM and Arch packages need nothing (one transaction moves
the files; Arch conflicts only matter for the same file in two packages in one transaction, which Elite 0.2.0's own package
handles by no longer shipping them). The RPM still `Obsoletes` and `Provides` the old name `gnome-shell-extension-spawn`.

## Local checks

```sh
tools/test-packaging.sh      # signer against fake gh/gpg/rpm, indexes, .deb and .rpm from a stand-in tree, workflow rules
tools/check-release.sh       # a release build has no test hooks
```

`packaging/make-source.sh out/` makes the tarball the packages are built from; `packaging/deb/build-deb.sh VERSION OUT` run from
the unpacked tarball makes a `.deb`.

## Open items

1. (Closed in 1.2.0.) Releases are built with `tools/build.sh --release`: the developer test code is replaced by empty stubs from
   `build-aux/release-stubs/` before compiling, and the `dev-mode` key is dropped from the packaged schema.
   `tools/check-release.sh` (run by `npm test`, CI and the Release workflow on the tree it packs) fails when a release artefact
   contains them.
