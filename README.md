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
| `shannon init` | Sets up the project you are in for Shannon. See [Setting up a project](#setting-up-a-project). |
| `shannon specs [path] [--layer <name>] [--verbose] [--json] [--exact]` | Lists what the project's tests require, by service and layer. See [Listing requirements](#listing-requirements). |
| `shannon skills install` | Installs Shannon's skills for other agents: into `~/.agents/skills`, and `~/.claude/skills` when Claude Code is set up. |
| `shannon login` | Signs in to Shannon through Cloudflare Access in your browser, as the person you are on Shannon's web app. |
| `shannon update` | Updates shannon, the agent and its packages, `cloudflared` and, on Linux, Ollama. |
| `shannon --version` | Prints shannon's version. |

Sign in once with `shannon login`. Shannon's session renews itself while Cloudflare Access keeps
yours. When it lapses in the middle of a session, the session opens the browser sign-in itself and
sends your message again once you are signed in, so you keep your place. A run with nobody at the
terminal (`shannon -p`) says to run `shannon login` instead.

In a session, these commands drive the work tests-first:

| Command | What it does |
|---------|--------------|
| `/scope <idea>` | Shapes work into stories with given/when/then behaviours and points, and writes them to `specs/` or your board. |
| `/build <behaviour>` | Builds one behaviour outside-in, one failing spec at a time: errors and edge cases first, the happy path last. |
| `/fix <bug>` | Catches the bug with a failing test first, then fixes it. |
| `/refactor <what>` | Changes structure only, proven by the outer tests passing unedited. |
| `/cleanup [area]` | Finds dead code, stale docs and loose abstractions, and does the ones you pick. |
| `/requirements [area]` | Says what the program does from its tests, noting what they can't answer in `specs/tech-debt.md`. |
| `/init` | Fills in the project's `AGENTS.md`, programs and test runners. |

Sessions start without the agent's list of loaded extensions and packages. To see it again, set
`"quietStartup": false` in `~/.shannon/agent/settings.json`, or start once with `--verbose`.

## Setting up a project

Run `shannon init` in a project's folder. It never overwrites a file, and says what it did with
each:

| File | What `shannon init` does |
|------|--------------------------|
| `.shannon/test-runners.yaml` | Lists a runner for each way of checking the project it finds, for devloop's [tests panel](#test-runners). |
| `.shannon/programs.yaml` | Lists the servers and jobs it finds, for devloop's [programs panel](#programs). |
| `AGENTS.md` | Starts the project's notes for the agent, nearly empty: its name and what the file is for. It copies nothing out of the project. The session that `init` offers fills it in. |
| `CLAUDE.md` | Only in a project that uses Claude (it has a `CLAUDE.md` or a `.claude` folder): what `CLAUDE.md` says moves into `AGENTS.md`, and `CLAUDE.md` is left as the one line `@AGENTS.md`, so both agents read the same file. |

What it looks for:

| The project has | Runner |
|-----------------|--------|
| `package.json` scripts named `test`, `test:…`, `lint` or `typecheck` | One per script, run with npm, or with pnpm, yarn or bun when their lockfile is there |
| `go.mod` | `go test ./...` |
| `Cargo.toml` | `cargo test` |
| `pytest.ini`, `conftest.py`, or a `pyproject.toml` that configures pytest | `pytest` |
| `deno.json` or `deno.jsonc` | `deno test` |
| `pom.xml` | `mvn test` |
| `gradlew` | `./gradlew test` |
| A `.sln` or `.csproj` file | `dotnet test` |
| `.rspec` | `bundle exec rspec` |
| `phpunit.xml` or `phpunit.xml.dist` | `vendor/bin/phpunit` |
| `mix.exs` | `mix test` |
| `Package.swift` | `swift test` |
| A `Makefile` with a `test` target | `make test` |

For runners and for programs alike it looks in the folder you run it in and in every folder up to
two levels below it, skipping hidden folders and `node_modules`, `vendor`, `dist`, `build` and
`target`. What it finds in a folder below is named after that folder and run there: a Go module in
`src/api` becomes the runner `api go test` with `cwd: src/api`.

For runners it lists only what a file plainly says. Anything else (a custom script, a suite only CI
runs) the session it offers next proposes, or you add it to `.shannon/test-runners.yaml` yourself.

For programs it lists only what a tool names by its own convention:

| The folder has | Program |
|----------------|---------|
| A `Procfile.dev`, or else a `Procfile` | A server for each process, run with `sh -c` |
| A `compose.yaml`, `compose.yml`, `docker-compose.yaml` or `docker-compose.yml` | One server, started with `docker compose up --detach`, stopped with `docker compose down`, its logs read with `docker compose logs --follow --tail 100` |
| A `package.json` script named `dev`, or else `start` | A server, run with the package's manager |
| A `package.json` script named `build` | A job |

It does not guess from names a team chose, such as the targets of a Makefile, and it guesses no
ports. Add each server's `port` yourself, so the panel can tell when the server is up and when it
already runs outside Shannon.

Then it offers to start a session that reads the project. That session fills in `AGENTS.md` with
what the app is for, how a developer iterates on it where that differs from Shannon's own rules,
and which skills fit the work. It also reads what the project's Makefile, justfile or Taskfile
targets and other scripts do and adds the servers and jobs among them to `.shannon/programs.yaml`,
and adds each package's tests, linter, type check and CI build to `.shannon/test-runners.yaml`. It
decides from what it reads instead of asking, and says at the end what it added; the only thing it
asks is before removing a line someone else wrote. Say no, or run it where there is nobody to ask,
and it stops after writing the files. To do that part later, type `/init`
in any session.

`AGENTS.md` is read at the start of every session, so keep it short: it should say where to look,
not repeat what is there.

A project on GitHub needs no `.shannon/devloop.yaml`. One whose CI runs elsewhere chooses its
[run provider](#run-providers) there.

## Choosing a model

| Provider | Model | When |
|----------|-------|------|
| `shannon` | Shannon's model, with a 262k context | By default. |
| `local` | Every [Ollama](https://ollama.com) model that can use tools, as `shannon-<model>` with a 64k context | When Shannon can't be reached at start, the session starts on the most capable of them and says so. Choose one any time with `/model` or `--model`. |

With no local model, `shannon` offers once to download the one that fits your machine's memory,
and to install Ollama first if it isn't installed. An Ollama that is installed but not running is
left alone. To be asked again, delete `~/.shannon/local-declined`.

### Claude, OpenAI, Gemini and other providers

In a session, type `/login`, pick the provider and paste its API key; it is stored on this machine
in `~/.shannon/agent/auth.json`. Or set `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or `GEMINI_API_KEY`
before starting `shannon`.

Then `/model` lists that provider's models. Ctrl+S in that list keeps your choice as the default
for new sessions, and choosing Shannon's model there the same way switches back. When a session
starts with another provider connected, Shannon says which.

## Handing a task to Claude Code

If you have [Claude Code](https://claude.com/claude-code) installed and are signed in to it, a
Shannon session can hand it a task. Ask in plain words, such as "ask Claude Code to review this
plan". There is nothing to set up and no API key: Shannon runs your own `claude` command.

| Asked to | Shannon uses | Claude Code can |
|----------|--------------|-----------------|
| Review, research or advise | `claude-code` | Read the project's files, except the ones Shannon keeps from its own agent. It changes nothing and runs no commands. |
| Make changes | `claude-code-writer` | Read and edit files in the project. It cannot run commands. |

When `claude` is not installed, `shannon` offers once to install it with Claude Code's own
installer; to be asked again, delete `~/.shannon/claude-declined`. When it is installed but signed
out, `shannon` says to run `claude auth login`.

### How much Shannon uses it

`/claude-code` shows the level, and `/claude-code level off`, `level research` or `level max` sets
it. Typing `/claude-code` and a space lists every subcommand.

| Level | What Shannon does |
|-------|-------------------|
| `off` | Never hands a task to Claude Code. |
| `research` | Hands it surveys and reviews when a command or you ask for one. |
| `max` (the default) | Hands it every task it delegates. When a test run fails that Shannon did not expect to fail, Claude Code looks for the cause first, and Shannon acts on what it found. |

`/claude-code writes off` stops Claude Code from editing files at any level; `writes on` allows it
again.

Your choice is saved in `~/.shannon/agent/claude-code.json`. A project can fix its own in
`.shannon/claude-code.json`, which wins:

```json
{ "level": "research", "writes": false }
```

When Claude Code looks for a cause, it can read the project and rerun the one test command that
failed. It cannot edit files or run anything else.

Two things to know:

- Claude Code runs with your own user-level settings and hooks.
- If `ANTHROPIC_API_KEY` is set in your shell, Claude Code uses that key instead of your sign-in.

## Driving a browser

```sh
shannon mcp add playwright
```

That sets up the [Playwright](https://github.com/microsoft/playwright-mcp) tool server, and from
the next session Shannon can open pages, click, type and read them. `shannon` also offers this once
when it starts; to be asked again, delete `~/.shannon/playwright-declined`.

It uses the Chrome already on your machine, in a window you can watch, with a profile of its own
that is kept between sessions, so a site you sign in to stays signed in. It needs Chrome installed.

`/mcp` in a session lists the server and its state. `shannon mcp remove playwright` takes it away.
Any other tool server is added the long way, for example
`shannon mcp add docs --url https://example.com/mcp`.

## Listing requirements

`shannon specs` prints the names of a project's suites and specs, which is what its tests require
of it. It reads the test files and runs nothing, so the project does not have to be installed or
even build.

```
$ shannon specs services/billing --layer unit
services/billing
  unit
    Charging a card
      when the card is expired
        declines the charge
        says why [pending]
```

A path narrows the list to a folder or a file, `--layer` to one layer, and `--verbose` adds each
file with its framework, the line of each spec, and its tags. It reads Ginkgo, plain Go tests,
Gherkin feature files (Cucumber, godog, behave, pytest-bdd), Jest, Vitest, Cypress, Mocha and
pytest. `--json` prints the same list as JSON, with everything `--verbose` shows. Folders named
`fixtures` or `testdata` are left out, like `node_modules` and `vendor`.

A name built while the tests run is shown as it is written in the source, and a spec that runs
once per row is marked `[each]`. `--exact` asks the framework's own runner for the names instead,
so specs made in a loop or once per row are listed one by one: Ginkgo through `go test` with its
dry run and the build tags its files ask for, Vitest through `vitest list`, pytest through
`pytest --collect-only`. No spec body runs, but the runner does, so the project has to be installed
and build, and it takes as long as the runner takes to start. Where a runner fails the names stay
as written and the reason is printed.

A service is a folder holding a manifest such as `go.mod` or `package.json`. A spec's layer comes
from its tags, then its path, then what its framework usually tests. To change either, or to add a
framework of your own, write only the entries you want changed in `.shannon/specs.yaml`; an entry
with the name of a shipped one replaces it:

```yaml
layers:
  - name: smoke
    files: ["**/smoke/**"]
    tags: [smoke]
frameworks:
  - name: checks
    reader: treesitter
    options: {query: describe-it}
    files: ["*.check.ts"]
    layer: e2e
    exact:
      command: [npx, vitest, list, --json, --includeTaskLocation]
      lister: vitest
```

`exact` is optional: the command `--exact` runs in the service's folder (or with `perFolder: true`,
in each folder holding such files) and the lister that reads what it prints: `ginkgo`, `vitest` or
`pytest`. `{report}` in the command stands for a file the runner writes its listing to.

### Adding a library

Each testing library is a plugin: a folder under `cmd/specs/` holding its reader, its lister for
`--exact`, and a `defaults.yaml` with its own settings. The core in `cmd/specs` imports none of
them, and `cmd/specs_plugins.go` is the one list that names them, in the order they are tried.

| Adding | Takes |
|--------|-------|
| A describe/it library in a language Shannon reads | One `frameworks` entry in `specs.yaml`, or in a plugin's `defaults.yaml` to ship it. |
| A language | One grammar line in `cmd/specs/treesitter`, its file extensions under `plugins.treesitter.grammars`, and a query under `plugins.treesitter.queries`. |
| A library with its own parser or its own `--exact` output | One new folder with a `NewPlugin`, and one line in `cmd/specs_plugins.go`. |

`options` on a framework and the settings under `plugins.<name>` belong to that plugin; the core
passes them on without reading them.

`shannon skills install` gives the `shannon-specs` skill to other agents on the machine, so they
know when and how to use the command.

## Files

| Path | Holds |
|------|-------|
| `~/.shannon/AGENTS.md` | Your own rules, if you write the file. Shannon loads them after its own in every session and never changes the file. |
| `~/.shannon/agent/` | The agent's settings, sessions and extensions. Shannon's identity (`SYSTEM.md`) and rules (`AGENTS.md`), its edit guard, sign-in and devloop extensions, the `shannon` subagent and its commands and its permissions (`extensions/pi-permission-system/config.json`) are restored on every start; your settings and extra packages are kept. Put permissions of your own in `config.local.json` beside Shannon's: they are applied after Shannon's and Shannon never changes that file. A `config.json` changed by hand is replaced at the next start; what it held is kept, once, in `config.json.replaced`, which nothing applies. A permission file in a project you have trusted is applied after both, so it can allow what they deny. |
| `~/.shannon/agent/shell-judge.json` | Yours to write. A shell command that is not on Shannon's short list of plainly safe ones is put to a model before it runs: the model allows it, refuses it, or leaves it to you. It mainly asks whether the command is destructive outside this machine: changing cloud or cluster resources, deploying, releasing or publishing, or using production credentials is refused, while work on this machine, deletes included, runs. It also refuses reading secrets and editing source files without a reviewable diff. A rule you write as `"ask"` in `config.local.json` always comes to you, never to the model. By default, pushing a branch runs; opening, editing, commenting on, closing or merging a PR asks you; and a release, a publish, a workflow run, a tag push or a push to `main` or `master` is refused. By default that is your local model when you have one, then Shannon's. `{"model": "provider/id"}` names another to ask first, by the name `/model` shows. To let a command run unjudged, allow it in `config.local.json` (see above), for example `{"permission": {"bash": {"terraform plan *": "allow"}}}`. Before any model is asked, a command that names a path your `path` rules deny, wherever in the command it is written, is refused; change those rules in `config.local.json` to change what counts as secret. |
| `~/.shannon/agent/env-keys.json` | Yours to write. The agent learns what the project's env files hold through its `list_env_keys` tool: each file's keys, whether each is set or empty, and for a long value its first few characters and its length. Shannon's defaults (which file names it reads, which folders it skips, how many characters it shows) are in `~/.shannon/agent/extensions/env-keys/defaults.json`; any of them set here wins. `{"showValuePrefix": false}` leaves out the characters, so no part of any value is read to the agent. |
| `~/.shannon/agent/devloop.yaml`, then a project's `.shannon/devloop.yaml` | Your [devloop](#devloop) settings. The project's win, key by key. |
| A project's `.shannon/test-runners.yaml` | The runners of devloop's tests panel. |
| A project's `.shannon/programs.yaml` | The servers and jobs of devloop's programs panel. |
| `~/.shannon/agent/specs.yaml`, then a project's `.shannon/specs.yaml` | Your settings for [`shannon specs`](#listing-requirements). The project's win. |
| `~/.shannon/agent/devloop-state.json` | The devloop panels' width and mode, and whether failures are told to the agent, as you last left them. |
| `~/.shannon/agent/models.json` | Providers. `shannon` and `local` are rewritten on every start; providers you add are kept. |
| `~/.shannon/session.json` | Your Shannon session. |
| `~/.shannon/bin/` | `cloudflared`. |
| `~/.shannon/agent/install/`, `~/.shannon/agent/bin/` | The agent itself, set up on the first start. A machine that already had it in `~/.pi/agent/` keeps using that copy. |

## Devloop

Devloop docks four panels on the right of a session, or below it, top to bottom: the project's test
runners, its servers and jobs, its open PRs with the pipeline runs of each shown under it, and the
pipeline runs of the default branch (usually its deploys). It also puts your git app, `lazygit`
unless you choose another, one key away.

Each of devloop's files can be written as YAML or as JSON: `devloop.yaml` or `devloop.json`, and the
same for `test-runners` and `programs`. When both are there the YAML one is used and the session
says so at start. The panels save to whichever the project has, keeping a YAML file's comments, and
write YAML when there is none yet. The examples below show one or the other.

These two keys work from anywhere in a session:

| Key | Setting | What it does |
|-----|---------|--------------|
| `Ctrl+,` | `keys.focus` | Opens the panels and gives them the keyboard. Pressed while they have it, hides them. Clicking a panel also gives it the keyboard, and `Space` gives it back to the chat. |
| `Ctrl+Q` | `keys.toggle` | Shows or hides the panels without moving the keyboard. Every terminal sends this one, so it is the way in when yours does not send `Ctrl+,`. |

`Ctrl+,` (Ctrl and the comma key) only arrives from a terminal that sends extended keys. When yours
does not, the session says so at start. In tmux, add `set -g extended-keys on` and `set -g extended-keys-format csi-u` to `~/.tmux.conf` and
restart tmux. Until then `Ctrl+Q` shows the panels and a click gives them the keyboard, or set
`keys.focus` to a key every terminal sends, such as `"ctrl+space"` or `"f2"`.

These work while the panels have the keyboard:

| Key | Setting | What it does |
|-----|---------|--------------|
| `<` `>` | `keys.narrower` `keys.wider` | Make the panels narrower or wider. Dragging their left border does the same. |
| `m` | `keys.mode` | Changes where the panels sit: floating, then vertical, then horizontal. |
| `H` | `keys.hide` | Hides the panel with the keyboard. Hiding the last one closes the panels, and they open again with every panel. Hidden panels stay hidden in your next session. |
| `S` | `keys.showAll` | Shows every hidden panel again. |
| `L` | `keys.gitApp` | Opens your git app in the project, `lazygit` unless you set `gitApp`. In tmux it opens beside the session; elsewhere it takes the terminal until you quit it. An app with its own window opens there and leaves the terminal alone. |

The panels sit in one of three modes:

| Mode | Where the panels sit |
|------|----------------------|
| `float` | Stacked on the right, over the session, each as tall as its rows up to eight. |
| `vertical` | Stacked on the right, over the session, sharing the terminal's whole height. |
| `horizontal` | Side by side in a strip below the editor, which shrinks the session instead of covering it. The strip spans the terminal, so `<` and `>` do nothing. |

A key you set with a modifier, such as `"ctrl+g"` or `"alt+g"`, works from anywhere. A setting
without one works only while the panels have the keyboard, so it never gets in the way of typing,
and can be several keys typed in a row, such as `"gs"`. A capital letter is that letter typed with
Shift.

Moving around while the panels have the keyboard:

| Key | What it does |
|-----|--------------|
| `j` `k` or the arrow keys | Choose the row below or above. Past the last row, `j` goes into the panel below; past the first, `k` goes into the panel above. |
| `h` `l` or `←` `→` | Move to the previous or the next panel, as in lazygit. |
| `gg` `G` | Go to the first or the last row of the panel. |
| `r` | Lists the PRs and the runs again now, from any panel. |
| `Space` or `Esc` | Gives the keyboard back to the chat. |

The panel with the keyboard lists its keys in its bottom border, as many as fit. `?` lists them all.

With the mouse: a click gives that panel the keyboard and chooses the row under it. A double-click
acts on the row: it shows or hides a PR's runs, shows a run's logs, or shows a runner's or a
program's output. A runner with no output yet asks for a second double-click, then runs.

Across the panels, `f` shows output or logs and `o` opens something in the browser.

| Panel | Key | What it does |
|-------|-----|--------------|
| Tests | `Enter` | Runs the chosen runner. |
| Tests | `f` | Shows the chosen runner's output, following it while the runner runs. |
| Tests | `x` | Stops the chosen runner, or takes it out of a run of all of them. |
| Tests | `a` | Runs all the runners, one after another. |
| Tests | `n` | Adds a runner: asks its name, its command, and the folder to run it in. |
| Tests | `e` | Edits the chosen runner. |
| Tests | `d` | Removes the chosen runner, once you confirm. |
| Tests | `R` | Renames the chosen runner. |
| Programs | `Enter` | Starts the chosen server, or restarts it when it is up. Runs the chosen job. |
| Programs | `f` | Shows what the chosen program has printed, following it while it runs. |
| Programs | `x` | Stops the chosen program. |
| Programs | `n` | Adds a program: asks whether it is a server or a job, its name, its command and its folder, and for a server its port, the command that stops it and, when it has one, the command that shows its logs. |
| Programs | `e` | Edits the chosen program. |
| Programs | `d` | Removes the chosen program, once you confirm. On a copy, takes it off the list. |
| Programs | `R` | Renames the chosen program. |
| Programs | `c` | Starts another copy of the chosen server: asks for its instance number, offering the lowest one not yet used. |
| Programs | `o` | Opens the chosen server in your browser at `http://localhost:` and its port, once it is up or runs elsewhere. |
| PRs | `Enter` | Shows the chosen PR's runs under it, kept up to date, or hides them. |
| PRs | `o` | Opens the chosen PR, or the chosen run under it, in the browser. |
| PRs | `f` | On a run under a PR, shows its logs, read again every few seconds while the run is running. |
| PRs | `w` | On a run under a PR, watches it while it is running: checks it more often, then rings the bell and says how it ended. Press it again to stop watching. |
| PRs | `s` | Switches to the next PR scope. |
| PRs | `n` | Adds a scope: asks its name, then its searches, one a line. |
| PRs | `e` | Edits the shown scope's searches. |
| PRs | `d` | Removes the shown scope, once you confirm. |
| PRs | `R` | Renames the chosen PR on GitHub, once you confirm, since it changes the PR for everyone. |
| Runs | `f` | Shows the chosen run's logs, read again every few seconds while the run is running. |
| Runs | `o` | Opens the chosen run in the browser. |
| Runs | `w` | Watches the chosen run while it is running, as on a PR's run. |
| Tests, Programs, Runs, PRs | `t` | Tells the agent about the chosen runner, program or run. A box shows what will be sent, with a line for your own words: `Enter` sends, `Tab` picks when the agent gets it (when it is free, interrupting it, or with your next message), `Esc` sends nothing. |
| Tests, Programs, Runs, PRs | `T` | Turns automatic telling on or off for the chosen runner, program or run. A row that tells by itself shows its name in the accent colour with `⇢` after it. On a run, it also watches the run. |

Logs and output open over the session: `j`/`k`, `PgUp`/`PgDn`, `Home`/`End` or the mouse wheel
scroll, and `Esc` closes. `t` opens the same box as in the panels with everything shown. To send
only part of it, drag over the lines with the mouse, or press `v` and grow the highlight with
`j`/`k`; a click or `Esc` drops the highlight.

If you set a key to an `alt+` chord, a Mac terminal has to send Option as Meta for it to arrive: in
Terminal, Settings → Profiles → Keyboard → "Use Option as Meta key"; in iTerm2, Settings → Profiles →
Keys → Left Option key → Esc+.

A row that tells by itself has what it ends with told to the agent, which takes it up once it is
free: a runner, job or watched run that passes or fails, and a server that stops by itself. A
runner's or program's choice is kept for that project; a run's lasts the session.

### Settings

Set only what you want to change, in `~/.shannon/agent/devloop.yaml` for every project or in a
project's `.shannon/devloop.yaml`. A file with a mistake is named when the session starts and left out.

Commands run as you, so only your own file can set them: `prs.list`, `prs.open`, `prs.rename`, `providers` and
`gitApp.command`. A project's file that sets one is left out, so a repository you clone cannot
make devloop run something. A project can still choose among the providers you defined.

| Setting | Default | What it sets |
|---------|---------|--------------|
| `openOnStart` | `false` | Whether the panels open with every session. |
| `poll.idleSeconds` | `60` | How often PRs and runs are checked while nothing is running. |
| `poll.watchSeconds` | `5` | How often runs are checked while one is running or watched. |
| `dock.width` | `"35%"` | The panels' starting width, from `20%` to `80%`. |
| `dock.mode` | `"float"` | The panels' starting mode: `"float"`, `"vertical"` or `"horizontal"`. |
| `prs.scope` | `"mine"` | The PR scope shown first. |
| `prs.scopes` | `mine`, `all` | Each scope's searches. A PR found by more than one is listed once. |
| `prs.list`, `prs.fields` | `gh pr list` | The command that lists PRs as JSON, run once per search with `{search}`, and which of its fields are the `id`, `title`, `branch` and `url`, and optionally `draft`. |
| `prs.open` | `gh pr view {id} --web` | The command that opens a PR. It can use `{id}` and `{url}`. |
| `prs.rename` | `gh pr edit {id} --title {title}` | The command that renames a PR. It can use `{id}` and `{title}`. |
| `runs.provider` | `"github"` | Which entry of `providers` lists the runs. |
| `providers.<name>` | `github` | Where runs come from. See [Run providers](#run-providers). |
| `runs.autoTell`, `tests.autoTell`, `programs.autoTell` | `false` | Whether a row you haven't pressed `T` on tells the agent by itself. Each one told starts an agent turn. |
| `gitApp.command` | `["lazygit"]` | The command the git app key runs, in the project's folder. |
| `gitApp.runsIn` | `"terminal"` | `"terminal"` for an app that runs in the terminal, such as lazygit. `"window"` for one that opens its own window, such as Sublime Merge (`["smerge", "."]`): it is started in the background. |
| `gitApp.tmux` | `"split"` | For a terminal app in tmux, `"split"` opens it beside the session and `"popup"` over it. |
| `keys.*` | above | The keys, such as `"ctrl+q"` or `"g"`. |

The panels' width, their mode and the `autoTell` settings are starting points: what you last did in the
panels is remembered and wins over them, a row's own `T` over its panel's `autoTell`.

The PRs panel's `n`, `e` and `d` save scopes to your own `~/.shannon/agent/devloop.yaml` (or `.json`), under
`prs.scopes`, and leave the rest of that file as it was. A scope a project's file sets is the
project's to change, and a change the panel cannot make is said under the list with the reason.

### Run providers

Runs can come from any tool that prints them as a JSON list: GitHub is the one that ships, and a
cloud's own CLI works the same way. A provider is these parts:

| Part | What it is |
|------|------------|
| `list` | The command that prints a branch's runs as a JSON list, newest first. `{branch}` is filled in. |
| `logs` | Optional. The command that prints one run's logs. `{id}` is filled in. Without it, `f` on a run says there is no logs command. |
| `defaultBranch` | Optional. The command that prints the repository's default branch, whose runs the runs panel shows. Without it, or when it fails, the runs panel shows the checked-out branch. |
| `fields` | Which of each run's fields are its `id`, `name` and `status`. Optional: its `url` if runs have a page to open, its `title` (what the run is for) and its `age` (when it started, as a date). `status` is a list: the first field with a value is used. |
| `status` | What each of the command's status words means: `running`, `pass`, `fail` or `skipped`. The word `""` stands for a run with no status yet. A word left out shows as unknown. |

For example, to read runs from a cloud reached through `ccloud` (0.0.59 or newer), define the
provider in your own `~/.shannon/agent/devloop.json` (or the same as `devloop.yaml`):

```json
{
  "providers": {
    "ccloud": {
      "list": ["ccloud", "workflow", "list", "--branch", "{branch}", "-o", "json"],
      "logs": ["ccloud", "workflow", "logs", "{id}"],
      "fields": { "id": "id", "name": "flow", "status": ["status"] },
      "status": {
        "": "running",
        "pending": "running",
        "running": "running",
        "succeeded": "pass",
        "failed": "fail",
        "error": "fail"
      }
    }
  }
}
```

A project whose CI runs there then chooses it in its `.shannon/devloop.yaml`:

```yaml
runs:
  provider: ccloud
```

### Test runners

Add, edit and remove a project's runners from the tests panel with `n`, `e` and `d`, or list them
in its `.shannon/test-runners.yaml`, where the panel saves them. `cwd` is optional and relative to the
project. A runner that is running cannot be edited or removed until it stops.

```yaml
runners:
  - name: specs
    command: [go, test, ./...]
  - name: web
    command: [npm, test]
    cwd: web
```

### Programs

`.shannon/programs.yaml` says how the project runs: its servers, which stay up, and its jobs, which
run to an end. Add, edit and remove them from the programs panel with `n`, `e` and `d`, or write
the file yourself.

```yaml
servers:
  - name: api
    command: [go, run, ./cmd/api]
    port: 8100
  - name: web
    command: [yarn, dev]
    cwd: web
    port: 5173
  - name: db
    command: [docker, compose, up, --detach, db]
    stop: [docker, compose, down]
    logs: [docker, compose, logs, --follow, --tail, "100"]
    port: 5532
jobs:
  - name: migrate
    command: [go, run, ./cmd/migrate]
```

| Key | What it sets |
|-----|--------------|
| `name` | What the panel and the agent call the program. No two programs share one. |
| `command` | What starts the server or runs the job, one word per part. It runs without a shell. |
| `cwd` | Optional. The folder to run it in, relative to the project. |
| `port` | Servers only, optional. The port the server listens on. The server counts as starting until it answers there. If the port already answers before Shannon starts the server, the server is running outside Shannon: the panel says `runs elsewhere`, and neither you in the panel nor the agent can start or stop it from Shannon. |
| `stop` | Servers only, optional. For a server whose command returns once it is up, such as one that starts a container in the background: the command that stops it. Without it, stopping a server stops the process its command started, and everything that process started. |
| `logs` | Only for a server with `stop`, optional. A command that keeps printing what the server logs, such as `docker compose logs --follow`. Shannon runs it once the server it started is up and stops it before stopping the server; what it prints is the server's output in the panel and for the agent. It is never run for a server that runs elsewhere. |

A server that ends by itself has failed, whatever its exit code. Everything Shannon started is
stopped when the session ends, which includes `/reload` and `/new`: a server with a `stop` command by
that command, the others by ending their processes. Programs are run with `FORCE_COLOR=1` and
`PYTHONUNBUFFERED=1`, and with no terminal, so a command that needs one (`docker run -it`, a prompt)
does not belong here.

A server that names a `port` is started with that port in the `PORT` environment variable, and so
are its `stop` and `logs` commands. That is all a second copy of it needs: copy 1 of a server
written with port 8100 is listed as `api #1`, gets `PORT=8101` and is looked for on 8101, copy 2 on
8102, and so on, each with the same command. A server must read `PORT` for its copies to land on
their own ports; one that names no port cannot be copied. Copies last for the session and are not
written to the file, and a server cannot be edited or removed while one of its copies is up.

The agent has four tools for these programs: `list_programs`, `start_program`, `stop_program` and
`read_program_logs`, and two for the test runners: `list_test_runners` and `run_test_runner`. A
runner the agent runs shows in the tests panel like one you run, so you can follow it there. The session follows `.shannon/programs.yaml` and `.shannon/test-runners.yaml`
(or their `.json` twins, also when one is first written mid-session) while it is open: what you, the agent or another session writes to them shows in the panels and in
these tools within a second, and whatever is running keeps running. A file that stops being valid
is reported and the last valid list is kept. `start_program` takes an `instance` number to start a copy of a server.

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
| End to end against the real Claude Code, signed in on this machine; not run in CI, and each run uses a little of your Claude usage | `go test -tags "e2e live" -count=1 ./e2e/... -ginkgo.label-filter=live` |
| Lint | `golangci-lint run --build-tags e2e ./...` |
| Extension specs, after `npm ci` | `npm test` |
| Test runners against the fixtures, after `npm ci --prefix test/fixtures` | `npm run test:integration` |
| Extension types | `npm run typecheck` |

`make preshannon` builds this checkout as `preshannon` in `~/.local/bin` (or `BIN=<dir>`), so it
can be tried in other folders beside the installed `shannon`.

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
