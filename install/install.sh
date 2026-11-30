#!/bin/sh
set -eu

repository="cloudwalksolutions/shannon-cli"
bin_dir="${SHANNON_INSTALL_DIR:-$HOME/.local/bin}"

say() {
  printf '%s\n' "$*" >&2
}

fail() {
  say "shannon: $*"
  exit 1
}

case "$(uname -s)" in
  Darwin) os=darwin ;;
  Linux) os=linux ;;
  *) fail "no shannon for $(uname -s); see https://github.com/$repository" ;;
esac

case "$(uname -m)" in
  x86_64 | amd64) arch=amd64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *) fail "no shannon for $(uname -m); see https://github.com/$repository" ;;
esac

latest=$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$repository/releases/latest")
tag=${latest##*/}
version=${tag#v}
archive="shannon-cli_${version}_${os}_${arch}.tar.gz"
download="https://github.com/$repository/releases/download/$tag"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

say "Downloading shannon $version for $os/$arch"
curl -fsSL -o "$work/$archive" "$download/$archive"
curl -fsSL -o "$work/checksums.txt" "$download/checksums.txt"

expected=$(awk -v archive="$archive" '$2 == archive { print $1 }' "$work/checksums.txt")
if command -v sha256sum >/dev/null 2>&1; then
  actual=$(sha256sum "$work/$archive" | awk '{ print $1 }')
else
  actual=$(shasum -a 256 "$work/$archive" | awk '{ print $1 }')
fi
[ -n "$expected" ] && [ "$expected" = "$actual" ] || fail "the download does not match its checksum"

tar -xzf "$work/$archive" -C "$work" shannon
mkdir -p "$bin_dir"
mv "$work/shannon" "$bin_dir/shannon"
chmod 755 "$bin_dir/shannon"
say "Installed shannon $version to $bin_dir/shannon"

case "$(basename "${SHELL:-sh}")" in
  zsh) rc="$HOME/.zshrc" line="export PATH=\"$bin_dir:\$PATH\"" ;;
  bash) rc="$HOME/.bashrc" line="export PATH=\"$bin_dir:\$PATH\"" ;;
  fish) rc="$HOME/.config/fish/config.fish" line="fish_add_path $bin_dir" ;;
  *) rc="$HOME/.profile" line="export PATH=\"$bin_dir:\$PATH\"" ;;
esac

case ":$PATH:" in
  *":$bin_dir:"*)
    found=$(command -v shannon || true)
    [ "$found" = "$bin_dir/shannon" ] || say "Another shannon at $found comes first on your PATH; remove it, or put $bin_dir before it."
    say "Next: shannon login"
    ;;
  *)
    answer=n
    if { true </dev/tty; } 2>/dev/null; then
      printf 'Add %s to your PATH in %s? [Y/n] ' "$bin_dir" "$rc" >&2
      read -r answer </dev/tty || answer=n
      [ -n "$answer" ] || answer=y
    fi
    case "$answer" in
      [Yy]*)
        mkdir -p "$(dirname "$rc")"
        printf '\n%s\n' "$line" >>"$rc"
        say "Added. Open a new terminal, then: shannon login"
        ;;
      *)
        say "$bin_dir is not on your PATH. Add this to $rc, open a new terminal, then run shannon login:"
        say "  $line"
        ;;
    esac
    ;;
esac
