const CLI_RELEASES = 'https://github.com/JustMarkDev/cobalt/releases'
const CLI_LIST =
  'https://api.github.com/repos/JustMarkDev/cobalt/releases?per_page=100'
const CLI_TAG = 'cli-blood-v'

export const installCommand = (origin: string) =>
  `curl -fsSL ${origin}/install.sh | sh`

const installCommandWindows = (origin: string) =>
  `irm ${origin}/install.ps1 | iex`

export function installSh(origin: string): string {
  return `#!/bin/sh
# Installs cb, the cobalt command line: ${installCommand(origin)}
# CB_VERSION=0.2.0 picks a release; CB_INSTALL=/some/dir picks where it goes.
set -eu

fail() { printf 'cb install: %s\\n' "$1" >&2; exit 1; }

case "$(uname -s)" in
  Darwin) os=darwin ;;
  Linux) os=linux ;;
  *) fail "$(uname -s) is not supported here; on Windows run: ${installCommandWindows(origin)}" ;;
esac
case "$(uname -m)" in
  arm64 | aarch64) arch=arm64 ;;
  x86_64 | amd64) arch=x64 ;;
  *) fail "$(uname -m) processors are not supported yet." ;;
esac
# Rosetta: an Intel shell on Apple silicon still gets the native binary.
if [ "$os" = darwin ] && [ "$arch" = x64 ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" = 1 ]; then
  arch=arm64
fi

[ "$os-$arch" != darwin-x64 ] || fail "Macs with an Intel processor are not supported. Use the MCP server: ${origin}/docs/mcp"

command -v curl >/dev/null 2>&1 || fail "curl is needed to download cb."
asset="cb-blood-$os-$arch.tar.gz"
version="\${CB_VERSION:-}"
if [ -z "$version" ]; then
  version="$(curl -fsSL "${CLI_LIST}" | grep -o '"tag_name": *"${CLI_TAG}[^"]*"' | head -n 1 | cut -d'"' -f4)"
  [ -n "$version" ] || fail "could not find the latest release."
fi
version="\${version#${CLI_TAG}}"
base="${CLI_RELEASES}/download/${CLI_TAG}\${version#v}"
dir="\${CB_INSTALL:-$HOME/.cobalt/bin}"
mkdir -p "$dir"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
printf 'Downloading cb %s...\\n' "\${version#v}"
curl -fSL --progress-bar "$base/$asset" -o "$tmp/$asset" || fail "could not download $base/$asset"
curl -fsSL "$base/SHA256SUMS" -o "$tmp/SHA256SUMS" || fail "could not download the checksums."

want="$(grep " $asset\\$" "$tmp/SHA256SUMS" | cut -d' ' -f1)"
if command -v sha256sum >/dev/null 2>&1; then
  have="$(sha256sum "$tmp/$asset" | cut -d' ' -f1)"
else
  have="$(shasum -a 256 "$tmp/$asset" | cut -d' ' -f1)"
fi
[ -n "$want" ] && [ "$want" = "$have" ] || fail "the download does not match its checksum; nothing was installed."

tar -xzf "$tmp/$asset" -C "$tmp" || fail "could not unpack $asset."
"$tmp/cb" --version >/dev/null 2>&1 || fail "cb does not run on this machine. It needs macOS 15, or Linux with glibc 2.35."
rm -rf "$dir/cb-tools"
mv "$tmp/cb-tools" "$dir/cb-tools"
mv "$tmp/cb" "$dir/cb"
ln -sf cb "$dir/cobalt"
printf 'Installed %s to %s/cb\\n' "$("$dir/cb" --version)" "$dir"

case ":$PATH:" in
  *":$dir:"*) ;;
  *)
    case "\${SHELL:-}" in
      */zsh) rc="$HOME/.zshrc" ;;
      */bash) rc="$HOME/.bashrc" ;;
      */fish) rc="" ; printf 'Add it to your PATH: fish_add_path %s\\n' "$dir" ;;
      *) rc="$HOME/.profile" ;;
    esac
    if [ -n "$rc" ]; then
      line="export PATH=\\"$dir:\\$PATH\\""
      grep -qsF "$line" "$rc" || printf '\\n# cobalt\\n%s\\n' "$line" >> "$rc"
      printf 'Added %s to your PATH in %s. Open a new terminal, or run: %s\\n' "$dir" "$rc" "$line"
    fi
    ;;
esac
printf 'Next: cb auth login\\n'
`
}

export function installPs1(origin: string): string {
  return `# Installs cb, the cobalt command line, inside WSL: ${installCommandWindows(origin)}
$ErrorActionPreference = 'Stop'
if (-not (Get-Command wsl.exe -ErrorAction SilentlyContinue)) {
  throw 'cb runs on Windows inside WSL. Run: wsl --install, restart, then run this again.'
}
wsl.exe sh -c '${installCommand(origin)}'
if ($LASTEXITCODE -ne 0) { throw 'The install inside WSL failed.' }
Write-Host 'Next: wsl cb auth login'
`
}
