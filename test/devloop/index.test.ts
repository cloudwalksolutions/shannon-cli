import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import defaults from "../../cmd/agent/extensions/devloop/defaults.json" with { type: "json" };
import devloop from "../../cmd/agent/extensions/devloop/index.ts";
import { fakeUi } from "./doubles.ts";

const KEYS = defaults.keys;

const NEXT_PANEL = "J";

type Ctx = Record<string, unknown>;

type Handlers = Record<string, (event: unknown, ctx: unknown) => unknown>;

const started: { handlers: Handlers }[] = [];

type ExecOptions = { timeout?: number; signal?: AbortSignal };

function spyPi() {
  const shortcuts: string[] = [];
  const pressed: Record<string, (ctx: Ctx) => unknown> = {};
  const handlers: Handlers = {};
  const sent: unknown[][] = [];
  const pi = {
    shortcuts,
    pressed,
    handlers,
    sent,
    sendMessage: (...args: unknown[]) => sent.push(args),
    registerShortcut: (key: string, options: { handler: (ctx: Ctx) => unknown }) => {
      shortcuts.push(key);
      pressed[key] = options.handler;
    },
    on: (event: string, handler: Handlers[string]) => (handlers[event] = handler),
    exec: async (_command: string, _args: string[], _options?: ExecOptions) => ({ stdout: "", stderr: "", code: 0 }),
  };
  started.push(pi);
  return pi;
}

function folders(project: object, own: object = {}) {
  const agentDir = mkdtempSync(join(tmpdir(), "agent-"));
  const cwd = mkdtempSync(join(tmpdir(), "repo-"));
  mkdirSync(join(cwd, ".pi"));
  writeFileSync(join(cwd, ".pi", "devloop.json"), JSON.stringify(project));
  writeFileSync(join(agentDir, "devloop.json"), JSON.stringify(own));
  return { agentDir, cwd };
}

function spySession(
  terminal: { kittyProtocolActive: boolean; modifyOtherKeysActive?: boolean } = { kittyProtocolActive: true },
) {
  const ui = fakeUi(undefined, undefined, terminal);
  const notes: [string, string][] = [];
  const notify = (text: string, level: string) => notes.push([text, level]);
  const answers: string[] = [];
  const filledIn: string[] = [];
  const input = async () => answers.shift();
  const editor = async (_question: string, now: string) => {
    filledIn.push(now);
    return answers.shift();
  };
  const confirm = async () => true;
  return {
    ui,
    notes,
    answers,
    filledIn,
    tui: { mode: "tui", ui: { custom: ui.custom, setWidget: ui.setWidget, notify, input, editor, confirm } },
  };
}

describe("devloop extension", () => {
  afterEach(() => {
    for (const pi of started.splice(0)) pi.handlers.session_shutdown({}, {});
    vi.restoreAllMocks();
  });

  it("toggles the dock on the key the project's config names", async () => {
    const pi = spyPi();
    const { ui, tui } = spySession();
    devloop(pi as never, folders({ keys: { toggle: "alt+r" } }));

    await pi.pressed["alt+r"](tui);

    expect({ opened: ui.opened.length, shortcuts: pi.shortcuts }).toEqual({
      opened: 1,
      shortcuts: ["alt+r", KEYS.focus],
    });
  });

  it("changes the mode from anywhere when the mode key is set to a chord", async () => {
    const pi = spyPi();
    const { ui, tui } = spySession();
    devloop(pi as never, folders({ keys: { mode: "alt+m" } }));
    await pi.pressed[KEYS.toggle](tui);

    await pi.pressed["alt+m"]?.(tui);
    await pi.pressed["alt+m"]?.(tui);

    expect({ registered: pi.shortcuts.includes("alt+m"), belowTheEditor: ui.widgets.has("devloop") }).toEqual({
      registered: true,
      belowTheEditor: true,
    });
  });

  it("opens the dock already holding the keyboard on the configured focus key", async () => {
    const pi = spyPi();
    const { ui, tui } = spySession();
    devloop(pi as never, folders({ keys: { focus: "alt+f" } }));

    await pi.pressed["alt+f"](tui);

    expect(ui.opened[0].focused).toBe(true);
  });

  it("lists every key of the panel with the keyboard over the session on ?", async () => {
    const pi = spyPi();
    const { ui, tui } = spySession();
    devloop(pi as never, folders({}));
    await pi.pressed[KEYS.focus](tui);

    ui.opened[0].component.handleInput("?");

    const list = ui.opened[1]?.component.render(80).map(stripVTControlCharacters).join("\n") ?? "nothing opened";
    expect(list).toContain("PRs · mine keys");
    expect(list).toContain(`${KEYS.lazygit}  `);
  });

  it("widens on the configured key and opens the next session at the saved width", async () => {
    const where = folders({ dock: { width: "35%" } });
    const first = spyPi();
    const { ui, tui } = spySession();
    devloop(first as never, where);
    await first.pressed[KEYS.focus](tui);
    ui.opened[0].component.handleInput(KEYS.wider);

    const next = spyPi();
    devloop(next as never, where);
    await next.pressed[KEYS.toggle](tui);

    const [first35, widenedLive, nextSession] = ui.opened.map((entry) => entry.shownWith.width);
    expect({ first35, widenedLive, nextSession }).toEqual({ first35: "35%", widenedLive: "40%", nextSession: "40%" });
  });

  it("changes mode on the configured key and opens the next session in the saved mode", async () => {
    const where = folders({});
    const first = spyPi();
    const { ui, tui } = spySession();
    devloop(first as never, where);
    await first.pressed[KEYS.focus](tui);
    ui.opened[0].component.handleInput(KEYS.mode);
    ui.opened[0].component.handleInput(KEYS.mode);
    await first.pressed[KEYS.toggle](tui);
    const closedBelowTheEditor = !ui.widgets.has("devloop");

    const next = spyPi();
    devloop(next as never, where);
    await next.pressed[KEYS.toggle](tui);

    expect({ closedBelowTheEditor, opensBelowTheEditor: ui.widgets.has("devloop") }).toEqual({
      closedBelowTheEditor: true,
      opensBelowTheEditor: true,
    });
  });

  it("keeps its state in the agent's own folder, never the project", async () => {
    const agentDir = mkdtempSync(join(tmpdir(), "agent-"));
    const project = mkdtempSync(join(tmpdir(), "repo-"));
    vi.stubEnv("PI_CODING_AGENT_DIR", agentDir);
    vi.spyOn(process, "cwd").mockReturnValue(project);
    const pi = spyPi();
    const { ui, tui } = spySession();
    devloop(pi as never);

    await pi.pressed[KEYS.focus](tui);
    ui.opened[0].component.handleInput(KEYS.wider);

    const kept = (folder: string) => existsSync(join(folder, "devloop-state.json"));
    expect({ agent: kept(agentDir), project: kept(project) || kept(join(project, ".pi")) }).toEqual({
      agent: true,
      project: false,
    });
  });

  it("opens the dock when the session starts only if the config asks", () => {
    const opensOnStart = (project: object) => {
      const pi = spyPi();
      const { ui, tui } = spySession();
      devloop(pi as never, folders(project));
      pi.handlers.session_start({}, tui);
      return ui.opened.length;
    };

    expect([opensOnStart({}), opensOnStart({ openOnStart: true })]).toEqual([0, 1]);
  });

  it("opens nothing outside the interactive UI", async () => {
    const pi = spyPi();
    const { ui, tui } = spySession();
    devloop(pi as never, folders({}));

    await pi.pressed[KEYS.toggle]({ ...tui, mode: "rpc" });

    expect(ui.opened).toEqual([]);
  });

  it("limits how long a polled command may take, and cancels the ones still going at shutdown", async () => {
    const pi = spyPi();
    const { tui } = spySession();
    const given: ExecOptions[] = [];
    pi.exec = (_command, _args, options = {}) => {
      given.push(options);
      return new Promise(() => {});
    };
    devloop(pi as never, folders({}));
    await pi.pressed[KEYS.toggle](tui);

    pi.handlers.session_shutdown({}, {});

    expect(given.map(({ timeout, signal }) => ({ timeout, cancelled: signal?.aborted }))).toEqual([
      { timeout: 30_000, cancelled: true },
      { timeout: 30_000, cancelled: true },
    ]);
  });

  it("closes an open dock when the session shuts down", async () => {
    const pi = spyPi();
    const { ui, tui } = spySession();
    devloop(pi as never, folders({}));

    await pi.pressed[KEYS.toggle](tui);
    pi.handlers.session_shutdown({}, {});

    expect(ui.opened[0].closed).toBe(true);
  });

  it("says why the chosen PR could not be opened", async () => {
    const pi = spyPi();
    const { ui, notes, tui } = spySession();
    const found = JSON.stringify([{ number: 9, title: "SSO", headRefName: "main", url: "u" }]);
    pi.exec = async (_command: string, args: string[]) => {
      if (args.includes("view")) return { stdout: "", stderr: "gh: no browser found\n", code: 1 };
      return { stdout: args[0] === "pr" ? found : "[]", stderr: "", code: 0 };
    };
    devloop(pi as never, folders({}));
    await pi.pressed[KEYS.focus](tui);
    const window = ui.opened[0].component;
    await vi.waitFor(() => expect(window.render(40).join("\n")).toContain("#9 SSO"));

    window.handleInput("tui.select.confirm");

    await vi.waitFor(() => expect(notes).toEqual([["Couldn't open PR #9: gh: no browser found", "error"]]));
  });

  it("adds a runner typed into the tests panel to the project's runners file, beside the ones it had", async () => {
    const pi = spyPi();
    const { ui, tui, answers } = spySession();
    const where = folders({});
    const runnersFile = join(where.cwd, ".pi", "test-runners.json");
    writeFileSync(runnersFile, JSON.stringify({ runners: [{ name: "jest", command: ["jest"] }] }));
    devloop(pi as never, where);
    await pi.pressed[KEYS.focus](tui);
    const window = ui.opened[0].component;
    window.handleInput(NEXT_PANEL);
    window.handleInput(NEXT_PANEL);

    answers.push("lint", "npm run lint", "");
    window.handleInput("n");

    await vi.waitFor(() =>
      expect(JSON.parse(readFileSync(runnersFile, "utf8"))).toEqual({
        runners: [
          { name: "jest", command: ["jest"] },
          { name: "lint", command: ["npm", "run", "lint"] },
        ],
      }),
    );
  });

  it("asks about an edited runner with its name and command already filled in, and saves what comes back", async () => {
    const pi = spyPi();
    const { ui, tui, answers, filledIn } = spySession();
    const where = folders({});
    const runnersFile = join(where.cwd, ".pi", "test-runners.json");
    writeFileSync(runnersFile, JSON.stringify({ runners: [{ name: "jest", command: ["npx", "jest"] }] }));
    devloop(pi as never, where);
    await pi.pressed[KEYS.focus](tui);
    const window = ui.opened[0].component;
    window.handleInput(NEXT_PANEL);
    window.handleInput(NEXT_PANEL);

    answers.push("unit", "npx vitest run", "");
    window.handleInput("e");

    await vi.waitFor(() =>
      expect(JSON.parse(readFileSync(runnersFile, "utf8"))).toEqual({
        runners: [{ name: "unit", command: ["npx", "vitest", "run"] }],
      }),
    );
    expect(filledIn.slice(0, 2)).toEqual(["jest", "npx jest"]);
  });

  it("adds a scope typed into the PRs panel to your own settings file, leaving its other settings as they were", async () => {
    const pi = spyPi();
    const { tui, ui, answers } = spySession();
    const where = folders({}, { poll: { idleSeconds: 30 }, prs: { scope: "all" } });
    devloop(pi as never, where);
    await pi.pressed[KEYS.focus](tui);

    answers.push("team", "team:web");
    ui.opened[0].component.handleInput("n");

    await vi.waitFor(() =>
      expect(JSON.parse(readFileSync(join(where.agentDir, "devloop.json"), "utf8"))).toEqual({
        poll: { idleSeconds: 30 },
        prs: { scope: "all", scopes: { team: ["team:web"] } },
      }),
    );
  });

  it("tells the agent on its next turn when a test runner fails", async () => {
    const pi = spyPi();
    const { ui, tui } = spySession();
    const where = folders({});
    writeFileSync(
      join(where.cwd, ".pi", "test-runners.json"),
      JSON.stringify({ runners: [{ name: "jest", command: ["jest"] }] }),
    );
    pi.exec = async () => ({ stdout: "", stderr: "expected 2 to be 3", code: 1 });
    devloop(pi as never, where);
    await pi.pressed[KEYS.focus](tui);
    const window = ui.opened[0].component;

    window.handleInput(NEXT_PANEL);
    window.handleInput(NEXT_PANEL);
    window.handleInput("tui.select.confirm");
    await vi.waitFor(() => expect(pi.sent).toHaveLength(1));

    expect(pi.sent[0]).toEqual([
      { customType: "devloop", content: "Test runner jest failed: jest\n\nexpected 2 to be 3", display: true },
      { deliverAs: "nextTurn" },
    ]);
  });

  it("lists the runs of the PR chosen in the PRs panel", async () => {
    const pi = spyPi();
    const { ui, tui } = spySession();
    const found = JSON.stringify([
      { number: 1, title: "Cache", headRefName: "perf/cache", url: "u" },
      { number: 2, title: "SSO", headRefName: "feat/login", url: "u" },
    ]);
    const listedFor: string[] = [];
    pi.exec = async (_command: string, args: string[]) => {
      if (args[0] === "run") listedFor.push(args[args.indexOf("--branch") + 1]);
      return { stdout: args[0] === "pr" ? found : "[]", stderr: "", code: 0 };
    };
    devloop(pi as never, folders({}));
    await pi.pressed[KEYS.focus](tui);
    const window = ui.opened[0].component;
    await vi.waitFor(() => expect(window.render(40).join("\n")).toContain("#2 SSO"));

    window.handleInput("j");

    await vi.waitFor(() => expect(listedFor.at(-1)).toBe("feat/login"));
  });

  it("shows the chosen run's logs from the provider's logs command, or why they could not be read", async () => {
    const logsShownWhen = async (logs: { stdout: string; stderr: string; code: number }) => {
      const pi = spyPi();
      const { ui, tui } = spySession();
      const listed = JSON.stringify([{ databaseId: 7, name: "ci", status: "completed", conclusion: "failure" }]);
      pi.exec = async (_command: string, args: string[]) => {
        if (args.join(" ") === "run view 7 --log") return logs;
        return { stdout: args[0] === "run" ? listed : "[]", stderr: "", code: 0 };
      };
      devloop(pi as never, folders({}));
      await pi.pressed[KEYS.focus](tui);
      const window = ui.opened[0].component;
      window.handleInput(NEXT_PANEL);
      await vi.waitFor(() => expect(window.render(40).join("\n")).toContain("ci"));
      window.handleInput("tui.select.confirm");
      const output = () => ui.opened.at(-1)?.component.render(40).map(stripVTControlCharacters)[1];
      await vi.waitFor(() => expect(output()).not.toContain("Loading logs"));
      return output();
    };

    expect([
      await logsShownWhen({ stdout: "build\tstep 1 failed\n", stderr: "", code: 0 }),
      await logsShownWhen({ stdout: "", stderr: "run 7 has no logs yet\n", code: 1 }),
    ]).toEqual(["│ build step 1 failed                  │", "│ run 7 has no logs yet                │"]);
  });

  it("lists both the PRs and the runs again on r, from either panel", async () => {
    const pi = spyPi();
    const { ui, tui } = spySession();
    const listed: string[] = [];
    pi.exec = async (_command: string, args: string[]) => {
      if (args[1] === "list") listed.push(args[0]);
      return { stdout: "[]", stderr: "", code: 0 };
    };
    devloop(pi as never, folders({ prs: { scopes: { mine: ["author:@me"] } } }));
    await pi.pressed[KEYS.focus](tui);
    const window = ui.opened[0].component;
    await vi.waitFor(() => expect(listed).toHaveLength(2));

    window.handleInput("r");
    await vi.waitFor(() => expect(listed).toHaveLength(4));
    window.handleInput(NEXT_PANEL);
    window.handleInput("r");

    await vi.waitFor(() => expect(listed.toSorted()).toEqual(["pr", "pr", "pr", "run", "run", "run"]));
  });

  it("frames the PRs over the runs over the tests", async () => {
    const pi = spyPi();
    const { ui, tui } = spySession();
    pi.exec = async (command: string) => ({ stdout: command === "git" ? "main\n" : "[]", stderr: "", code: 0 });
    devloop(pi as never, folders({}));
    await pi.pressed[KEYS.toggle](tui);
    const window = ui.opened[0].component;

    const framed = () =>
      window
        .render(50)
        .map(stripVTControlCharacters)
        .filter((row) => !row.startsWith("╰"))
        .map((row) => row.match(/^(?:╭─|│) (.*?)(?: ─.*| *│)$/)?.[1]);

    await vi.waitFor(() =>
      expect(framed()).toEqual([
        "PRs · mine",
        "No open PRs",
        "Runs · main",
        "No runs for main",
        "Tests",
        "No test runners: add .pi/test-runners.json",
      ]),
    );
  });

  it("shows a runner's last output over the session on o", async () => {
    const pi = spyPi();
    const { ui, tui } = spySession();
    const where = folders({});
    writeFileSync(
      join(where.cwd, ".pi", "test-runners.json"),
      JSON.stringify({ runners: [{ name: "jest", command: ["jest"] }] }),
    );
    pi.exec = async () => ({ stdout: "", stderr: "expected 2 to be 3", code: 1 });
    devloop(pi as never, where);
    await pi.pressed[KEYS.focus](tui);
    const window = ui.opened[0].component;
    window.handleInput(NEXT_PANEL);
    window.handleInput(NEXT_PANEL);
    window.handleInput("tui.select.confirm");
    await vi.waitFor(() => expect(pi.sent).toHaveLength(1));

    window.handleInput("o");

    const shown = ui.opened.at(-1)?.component.render(30).map(stripVTControlCharacters);
    expect(shown?.slice(0, 2)).toEqual(["╭─ jest output ────── 1-1/1 ─╮", "│ expected 2 to be 3         │"]);
  });

  it("keeps telling the agent turned off with t after the panels are closed and opened again", async () => {
    const pi = spyPi();
    const { ui, tui } = spySession();
    devloop(pi as never, folders({}));
    await pi.pressed[KEYS.focus](tui);
    const window = ui.opened[0].component;
    window.handleInput(NEXT_PANEL);
    window.handleInput(NEXT_PANEL);
    window.handleInput("t");

    await pi.pressed[KEYS.toggle](tui);
    await pi.pressed[KEYS.toggle](tui);

    const titles = ui.opened
      .at(-1)
      ?.component.render(40)
      .filter((line) => line.includes("╭"));
    expect(titles?.map((title) => title.includes("tell agent on"))).toEqual([false, true, false]);
  });

  it("remembers telling the agent turned off with t into the next session, over the config", async () => {
    const where = folders({ tests: { tellAgent: true } });
    const openOnTests = async () => {
      const pi = spyPi();
      const { ui, tui } = spySession();
      devloop(pi as never, where);
      await pi.pressed[KEYS.focus](tui);
      const window = ui.opened[0].component;
      window.handleInput(NEXT_PANEL);
      window.handleInput(NEXT_PANEL);
      return window;
    };

    (await openOnTests()).handleInput("t");

    const testsTitle = (await openOnTests()).render(40).find((line) => line.includes("Tests"));
    expect(testsTitle).toContain("tell agent off");
  });

  it("keeps one panel's saved choice about telling the agent when the other panel's is changed", async () => {
    const where = folders({});
    const openOn = async (panelsAlong: number) => {
      const pi = spyPi();
      const { ui, tui } = spySession();
      devloop(pi as never, where);
      await pi.pressed[KEYS.focus](tui);
      const window = ui.opened[0].component;
      for (let moves = 0; moves < panelsAlong; moves++) window.handleInput(NEXT_PANEL);
      return window;
    };

    (await openOn(1)).handleInput("t");
    (await openOn(2)).handleInput("t");

    const titles = (await openOn(0)).render(40).filter((line) => /Runs|Tests/.test(line));
    expect(titles.map((title) => title.includes("tell agent off"))).toEqual([true, true]);
  });

  it("opens the configured lazygit beside pi on the configured key, inside tmux", async () => {
    vi.stubEnv("TMUX", "/tmp/tmux-501/default,1,0");
    const pi = spyPi();
    const { tui } = spySession();
    const calls: string[][] = [];
    pi.exec = async (command: string, args: string[]) => {
      calls.push([command, ...args]);
      return { stdout: "", stderr: "", code: 0 };
    };
    const where = folders({ keys: { lazygit: "alt+l" } }, { lazygit: { command: ["gitui"], tmux: "split" } });
    devloop(pi as never, where);

    await pi.pressed["alt+l"](tui);

    expect(calls).toEqual([["tmux", "split-window", "-h", "-c", where.cwd, "gitui"]]);
  });

  it("tells the agent about failed runs only if the config says so", async () => {
    const runsTitle = async (project: object) => {
      const pi = spyPi();
      const { ui, tui } = spySession();
      devloop(pi as never, folders(project));
      await pi.pressed[KEYS.toggle](tui);
      return ui.opened[0].component.render(60).find((line) => line.includes("Runs"));
    };

    expect(await runsTitle({})).toContain("tell agent on");
    expect(await runsTitle({ runs: { tellAgent: false } })).toContain("tell agent off");
  });

  it("says at session start when the terminal cannot send one of its keys, and what to press instead", async () => {
    vi.stubEnv("TMUX", "");
    const pi = spyPi();
    const { notes, tui } = spySession({ kittyProtocolActive: false });
    devloop(pi as never, folders({}));

    await pi.handlers.session_start({}, tui);

    expect(notes).toEqual([
      [
        "This terminal does not send ctrl+, (keys.focus). Turn on extended keys in the terminal, or set another key in your devloop.json. Meanwhile ctrl+q shows the panels and a click gives them the keyboard.",
        "warning",
      ],
    ]);
  });

  it("asks tmux, when inside it, whether it passes extended keys on", async () => {
    const warningsWhenTmuxSays = async (extendedKeys: string) => {
      vi.stubEnv("TMUX", "/tmp/tmux-501/default,1,0");
      const pi = spyPi();
      pi.exec = async (command: string) => ({
        stdout: command === "tmux" ? `${extendedKeys}\n` : "",
        stderr: "",
        code: 0,
      });
      const { notes, tui } = spySession({ kittyProtocolActive: false, modifyOtherKeysActive: true });
      devloop(pi as never, folders({}));
      await pi.handlers.session_start({}, tui);
      return notes.length;
    };

    expect([await warningsWhenTmuxSays("off"), await warningsWhenTmuxSays("on")]).toEqual([1, 0]);
  });

  it("names the tmux setting to change when tmux is what drops the key", async () => {
    vi.stubEnv("TMUX", "/tmp/tmux-501/default,1,0");
    const pi = spyPi();
    pi.exec = async () => ({ stdout: "off\n", stderr: "", code: 0 });
    const { notes, tui } = spySession({ kittyProtocolActive: false });
    devloop(pi as never, folders({}));

    await pi.handlers.session_start({}, tui);

    expect(notes[0][0]).toContain("Add `set -g extended-keys on` to ~/.tmux.conf and restart tmux");
  });

  it("warns at session start about a runners file it cannot use", () => {
    const pi = spyPi();
    const { notes, tui } = spySession();
    const where = folders({});
    writeFileSync(join(where.cwd, ".pi", "test-runners.json"), "{ runners: ");
    devloop(pi as never, where);

    pi.handlers.session_start({}, tui);

    expect(notes).toEqual([
      [`devloop config:\nThe file is not valid JSON (${join(where.cwd, ".pi", "test-runners.json")})`, "warning"],
    ]);
  });

  it("warns once at session start about every config problem, each on its own line with its file last", () => {
    const pi = spyPi();
    const { notes, tui } = spySession();
    const where = folders({ poll: { idleSeconds: 0, watchSeconds: 0 } });
    devloop(pi as never, where);

    pi.handlers.session_start({}, tui);

    const file = join(where.cwd, ".pi", "devloop.json");
    expect(notes).toEqual([
      [`devloop config:\npoll.idleSeconds must be >= 1 (${file})\npoll.watchSeconds must be >= 1 (${file})`, "warning"],
    ]);
  });
});
