#!/usr/bin/env bash
# Private key arrives only via stdin in an ephemeral release container.
set -euo pipefail
cd /assets
export GNUPGHOME=/run/keys
fingerprint=C9B43627158F6B50F286BA4839DA1D5A69733EB2
gpg --batch --import
gpg --batch --armor --export "$fingerprint" >prodo.asc
cmp prodo.asc /public.asc
pkg=(prodo-*-x86_64.pkg.tar.zst)
[[ ${#pkg[@]} == 1 && -f ${pkg[0]} ]]
gpg --batch --local-user "$fingerprint" --detach-sign "${pkg[0]}"
repo-add --sign --key "$fingerprint" --verify --include-sigs prodo.db.tar.gz "${pkg[0]}"
for file in prodo.db prodo.files; do
  for suffix in '' .sig; do
    cp -L "$file.tar.gz$suffix" "$file$suffix.tmp"
    mv -f "$file$suffix.tmp" "$file$suffix"
    rm -f "$file.tar.gz$suffix"
  done
  gpg --verify "$file.sig" "$file"
done
gpg --verify "${pkg[0]}.sig" "${pkg[0]}"
# Install from a local signed mirror on this throwaway system.
pacman-key --init
pacman-key --populate archlinux
pacman-key --add prodo.asc
pacman-key --lsign-key "$fingerprint"
printf '\n[prodo]\nSigLevel = Required TrustedOnly\nServer = file:///assets\n' >> /etc/pacman.conf
pacman -Sy --noconfirm
pacman -Si prodo/prodo
pacman -Swdd --noconfirm prodo/prodo
