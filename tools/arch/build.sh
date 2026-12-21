#!/usr/bin/env bash
# Run only in a fresh archlinux:base-devel build container.
set -euo pipefail
pacman-key --init
pacman-key --populate archlinux
pacman -Syu --noconfirm --needed rust webkit2gtk-4.1 gtk3 librsvg libsoup3 dbus libsecret \
  ttf-dejavu desktop-file-utils weston libappindicator-gtk3
useradd -m builder
cd /home/builder
mkdir prodo
cp -R /source/{src,icons,ui,tests,docs,tools,Cargo.toml,Cargo.lock,README.md,build.rs,tauri.conf.json} prodo/
mkdir prodo/providers
cp -R /source/providers/{src,Cargo.toml} prodo/providers/
chown -R builder:builder prodo
cd prodo
runuser -u builder -- bash -ec '
  cargo build --release --locked
  cargo test --release --locked
  desktop-file-validate tools/arch/prodo.desktop
  cd tools/arch
  makepkg --noconfirm
'
# The container normally omits package documentation.
grep -v 'NoExtract.*usr/share/doc/' /etc/pacman.conf >/tmp/withdocs.conf
pacman --config /tmp/withdocs.conf -U --noconfirm tools/arch/*.pkg.tar.zst
pacman --config /tmp/withdocs.conf -Qkk prodo
cmp /usr/bin/prodo target/release/prodo
cmp /usr/bin/prodo-mcp target/release/prodo-mcp
runuser -u builder -- bash -ec '
  export XDG_RUNTIME_DIR=$(mktemp -d) WAYLAND_DISPLAY=wayland-test XDG_SESSION_TYPE=wayland GDK_BACKEND=wayland LIBGL_ALWAYS_SOFTWARE=1
  weston -B headless --socket=wayland-test --idle-time=0 >/tmp/weston.log 2>&1 &
  sleep 2
  cargo build --locked --release --features smoke --bin prodo
  status=0
  timeout 45s dbus-run-session -- target/release/prodo || status=$?
  cat target/native-check.log
  exit "$status"
'
cp tools/arch/*.pkg.tar.zst /out/
