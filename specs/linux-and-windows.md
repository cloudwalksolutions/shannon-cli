# Linux and Windows installs

## Why

`shannon` installs only as a Homebrew cask, which in practice means macOS. Developers on Linux and
Windows should get it as easily. Deferred on 2026-11-29 until the first Shannon CLI plan (login,
Ollama fallback, agent content, tars) is done.

## To decide and build

- [ ] How Linux installs it: GoReleaser already builds linux amd64/arm64 archives; a Homebrew
      formula on Linux, `.deb`/`.rpm` through nfpms, or a release-download script.
- [ ] Windows: a windows build (`syscall.Exec` does not exist there, so the launch hands over
      as a child process instead), and Scoop or winget.
- [ ] How the agent and `cloudflared` arrive on each, since the cask's `depends_on` covers macOS
      only.
- [ ] CI: the e2e spec on each platform that ships.
