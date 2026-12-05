# shannon

Shannon for developers, from the command line.

## Installation

| OS | Command |
|----|---------|
| macOS, Linux | `curl -fsSL https://cloudwalksolutions.dev/shannon \| sh` |
| Windows (PowerShell) | `irm https://cloudwalksolutions.dev/shannon \| iex` |

The script installs the latest release, checked against its published checksums, into
`~/.local/bin` (`%LOCALAPPDATA%\Programs\shannon` on Windows), and offers to add that to your
`PATH` if it isn't there. Set `SHANNON_INSTALL_DIR` to install elsewhere.

Prefer a package manager? Both stay current with `brew upgrade` or `scoop update`:

| OS | Command |
|----|---------|
| macOS | `brew install --cask cloudwalksolutions/tap/shannon-cli` |
| Windows | `scoop bucket add cloudwalk https://github.com/cloudwalksolutions/scoop-bucket`<br>`scoop install shannon-cli` |

The first `shannon` in a terminal installs what it needs that isn't there yet: the coding agent
(with Node.js, if missing) and `cloudflared`. Run it in a terminal once so it can ask.

On macOS and Linux, [tars](https://cloudwalksolutions.dev/tars) sets up the rest of a development
machine; the first `shannon` suggests it once if it isn't installed.

## Usage

| Command | What it does |
|---------|--------------|
| `shannon [args]` | Starts a session. Arguments go to the agent, e.g. `shannon --continue` or `shannon -p "fix the build"`. |
| `shannon login` | Signs in to Shannon through Cloudflare Access in your browser, as the person you are on Shannon's web app. |
| `shannon update` | Updates shannon, the agent and its packages, `cloudflared` and, on Linux, Ollama. |
| `shannon --version` | Prints shannon's version. |

Sign in once with `shannon login`. Shannon's session renews itself while Cloudflare Access keeps
yours; when it doesn't, `shannon` asks you to sign in again, even in the middle of a session.

Sessions start without the agent's list of loaded extensions and packages. To see it again, set
`"quietStartup": false` in `~/.shannon/agent/settings.json`, or start once with `--verbose`.

## Choosing a model

| Provider | Model | When |
|----------|-------|------|
| `shannon` | Shannon's model, with a 262k context | By default. |
| `local` | Every [Ollama](https://ollama.com) model that can use tools, as `shannon-<model>` with a 64k context | When Shannon can't be reached at start, the session starts on the most capable of them and says so. Choose one any time with `/model` or `--model`. |

With no local model, `shannon` offers once to download the one that fits your machine's memory,
and to install Ollama first if it isn't installed. An Ollama that is installed but not running is
left alone. To be asked again, delete `~/.shannon/local-declined`.

## Files

| Path | Holds |
|------|-------|
| `~/.shannon/agent/` | The agent's settings, sessions and extensions. Shannon's rules (`AGENTS.md`), edit guard, `shannon` subagent and `/plan`, `/build` and `/pr` prompts are restored on every start; your settings, permission changes and extra packages are kept. |
| `~/.shannon/agent/devloop.json`, then a project's `.pi/devloop.json` | Your settings for devloop, the PR, runs and tests panels: `Alt+O` shows them, `Alt+N` or a click moves the keyboard to them and `Alt+N` again between them (`j`/`k` choose, `Enter` opens a PR, `s` switches between PR scopes such as `mine` and `all`, `Esc` goes back), `Alt+,`/`Alt+.` or dragging their left border resize them, and `openOnStart` opens them with every session, over the defaults in `~/.shannon/agent/extensions/devloop/defaults.json`; the project's win, key by key. The runs follow the chosen PR; `w` watches a running one, checking it every `poll.watchSeconds` and ringing the bell when it ends. A watched run that fails is told to the agent on its next turn while `runs.tellAgent` is on; `t` on the runs turns that off or on. PRs and runs come from configured commands that print JSON, GitHub by default. `Alt+G` opens `lazygit` (or the `lazygit.command` you set) in the project: in tmux as a split beside the session, or a popup with `"tmux": "popup"`; elsewhere it takes the terminal until you quit it. |
| A project's `.pi/test-runners.json` | The tests panel's runners, each a `name`, a `command` and an optional `cwd`. `Enter` runs one, or shows its output if it failed; `r` runs it again, `a` runs them all. A failure is told to the agent on its next turn while `tests.tellAgent` is on; `t` turns that off or on. |
| `~/.shannon/agent/devloop-state.json` | The panels' width, and whether failures are told to the agent, as you last left them. |
| `~/.shannon/agent/models.json` | Providers. `shannon` and `local` are rewritten on every start; providers you add are kept. |
| `~/.shannon/session.json` | Your Shannon session. |
| `~/.shannon/bin/` | `cloudflared`. |
| `~/.pi/agent/` | The agent's own install, shared with any other use of it. |

## Environment

| Variable | Effect |
|----------|--------|
| `SHANNON_NO_UPDATE_CHECK=1` | Stops the once-a-day check for a newer shannon. |

## Uninstalling

| Installed with | Command |
|----------------|---------|
| the script, macOS or Linux | `rm ~/.local/bin/shannon` |
| the script, Windows | `Remove-Item -Recurse "$env:LOCALAPPDATA\Programs\shannon"` |
| Homebrew | `brew uninstall --cask shannon-cli` |
| Scoop | `scoop uninstall shannon-cli` |

Then remove `~/.shannon` to forget your session and settings.

## Development

| Gate | Command |
|------|---------|
| Specs | `go test ./...` |
| End to end, against the agent in `~/.pi/agent` | `go test -tags e2e ./e2e/...` |
| Lint | `golangci-lint run --build-tags e2e ./...` |
| Extension specs, after `npm ci` | `npm test` |
| Test runners against the fixtures, after `npm ci --prefix test/fixtures` | `npm run test:integration` |
| Extension types | `npm run typecheck` |

Every merge to `main` releases the next patch: a GitHub Release, the cask in
`cloudwalksolutions/homebrew-tap` and the manifest in `cloudwalksolutions/scoop-bucket`, each then
installed and checked on macOS, Linux and Windows. Merges touching only Markdown, `docs/` or
`specs/` don't release. Bump minor or major by pushing the tag yourself; the next merge patches
from it. To redo a release, `gh release delete vX.Y.Z --yes --cleanup-tag` and re-run the
workflow.

## Acknowledgements

Shannon runs on:

| Project | Role |
|---------|------|
| [llama.cpp](https://github.com/ggml-org/llama.cpp) | Shannon's LLM server. |
| [Open WebUI](https://github.com/open-webui/open-webui) | Shannon's web app, and the sign-in and API `shannon` talks to. |
| [llm-server](https://github.com/cloudwalksolutions/llm-server) | Runs llama.cpp for Shannon. |

## License

[Apache-2.0](LICENSE). See [NOTICE](NOTICE).

## Contributors

- [Walker O'Brien](https://github.com/walkerobrien-cw)
