The `cb` command line written in [Blood](https://blood-lang.org), a pre-alpha
language. It is a preview: the installer and `cb`'s own releases stay the
TypeScript ones.

For macOS 15 or later on Apple silicon, and Linux on x64 or arm64 (glibc 2.35
or later). It needs `git`. Varlock is inside, and so is a `curl` for a Linux
machine that has none.

```sh
os="$(uname -s | tr '[:upper:]' '[:lower:]')"
arch="$(uname -m | sed 's/x86_64/x64/; s/aarch64/arm64/')"
tag=cli-blood-vVERSION
mkdir -p ~/.cobalt/blood
curl -fsSL "https://github.com/JustMarkDev/cobalt/releases/download/$tag/cb-blood-$os-$arch.tar.gz" | tar -xz -C ~/.cobalt/blood
~/.cobalt/blood/cb --version
```

Keep `cb` and `cb-tools` in the same folder, and link to `cb` from a folder on
your `PATH`. `cb upgrade` then installs the next Blood release.
