import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FAILURE_CHANNEL } from "../../cmd/agent/extensions/devloop/agent-reports.ts";
import defaults from "../../cmd/agent/extensions/devloop/defaults.json" with { type: "json" };
import devloop from "../../cmd/agent/extensions/devloop/index.ts";
import { MOVE_KEYS, REFRESH_KEY } from "../../cmd/agent/extensions/devloop/key.ts";
import { PROGRAMS_KEYS } from "../../cmd/agent/extensions/devloop/programs-panel.ts";
import { PRS_KEYS } from "../../cmd/agent/extensions/devloop/prs-panel.ts";
import { RUNS_KEYS } from "../../cmd/agent/extensions/devloop/runs-panel.ts";
import { TELLING_MARK } from "../../cmd/agent/extensions/devloop/status-row.ts";
import { TESTS_KEYS } from "../../cmd/agent/extensions/devloop/tests-panel.ts";
import { type ExecOptions, type PiExec, type Reply, spyPi } from "../extension.ts";
import { type Component, encodeKeypress, fakeUi, stubPaint, type Terminal } from "./doubles.ts";

const KEYS = defaults.keys;

const ENTER = "tui.select.confirm";

const PANELS = ["tests", "programs", "prs", "runs"] as const;

const INSIDE_TMUX = "/tmp/tmux-501/default,1,0";

const FOLLOWS_ITS_FILES_WITHIN_MS = 1000;

type Ctx = Record<string, unknown>;

type Folders = { agentDir: string; cwd: string };

const stubReply = (stdout = ""): Reply => ({ stdout, stderr: "", code: 0 });

const stubFailure = (stderr: string): Reply => ({ stdout: "", stderr, code: 1 });

const started: ReturnType<typeof spyPi>[] = [];

function startDevloop(exec?: PiExec, where?: Folders) {
  const pi = spyPi(exec);
  started.push(pi);
  devloop(pi.api, where);
  return pi;
}

function buildFolders(project: object = {}, own: object = {}): Folders {
  const agentDir = mkdtempSync(join(tmpdir(), "agent-"));
  const cwd = mkdtempSync(join(tmpdir(), "repo-"));
  mkdirSync(join(cwd, ".shannon"));
  writeFileSync(join(cwd, ".shannon", "devloop.json"), JSON.stringify(project));
  writeFileSync(join(agentDir, "devloop.json"), JSON.stringify(own));
  return { agentDir, cwd };
}

const buildRunnersPath = (where: Folders) => join(where.cwd, ".shannon", "test-runners.json");

function writeRunners(where: Folders, ...runners: object[]): Folders {
  writeFileSync(buildRunnersPath(where), JSON.stringify({ runners }));
  return where;
}

const gatedRunner = {
  name: "jest",
  command: ["sh", "-c", "until [ -f go ]; do sleep 0.02; done"],
};

const failingRunner = {
  name: "jest",
  command: ["sh", "-c", "echo expected 2 to be 3 >&2; exit 1"],
};

const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"));

function spySession(terminal: Terminal = { kittyProtocolActive: true }) {
  const ui = fakeUi({ terminal });
  const notes: [string, string][] = [];
  const notify = (text: string, level: string) => notes.push([text, level]);
  const answers: string[] = [];
  const filledIn: string[] = [];
  const input = async () => answers.shift();
  const editor = async (_question: string, initialText: string) => {
    filledIn.push(initialText);
    return answers.shift();
  };
  const confirm = async () => true;
  const footer = new Map<string, string | undefined>();
  const setStatus = (key: string, text: string | undefined) => footer.set(key, text);
  const drawing = { custom: ui.custom, setWidget: ui.setWidget, setStatus, theme: stubPaint };
  const ctx: Ctx = { mode: "tui", ui: { ...drawing, notify, input, editor, confirm } };
  return { ui, notes, answers, filledIn, footer, ctx };
}

type Given = { where?: Folders; exec?: PiExec; terminal?: Terminal };

function openDevloop({ where = buildFolders(), exec, terminal }: Given = {}) {
  const session = spySession(terminal);
  const pi = startDevloop(exec, where);
  const press = (key: string, ctx = session.ctx) => pi.pressShortcut(key, ctx);
  const window = () => session.ui.opened[0].component;
  const focusPanel = async (panel: (typeof PANELS)[number]) => {
    await press(KEYS.focus);
    for (let along = 0; along < PANELS.indexOf(panel); along++)
      window().handleInput(MOVE_KEYS.nextPanel);
    return window();
  };
  const startSession = () => pi.startSession(session.ctx);
  return { pi, where, ...session, press, window, focusPanel, startSession };
}

const stubGhExec =
  ({ prs = [], runs = [], branch }: { prs?: object[]; runs?: object[]; branch?: string }): PiExec =>
  async (command, args) => {
    if (command === "git" && branch) return stubReply(`${branch}\n`);
    if (args[0] === "repo") return stubReply(branch ? `${branch}\n` : "");
    return stubReply(JSON.stringify(args[0] === "pr" ? prs : args[0] === "run" ? runs : []));
  };

const renderLines = (component: Component | undefined, width: number) =>
  component?.render(width).map(stripVTControlCharacters) ?? [];

describe("the panels, in a session", () => {
  beforeEach(() => vi.useFakeTimers());

  afterEach(() => {
    for (const pi of started.splice(0)) pi.shutDownSession();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe("their keys", () => {
    it("takes from the chat a function key, which types nothing there, and never a plus, which does", () => {
      const { pi } = openDevloop({
        where: buildFolders({ keys: { toggle: "f5", wider: "+", narrower: "-" } }),
      });

      expect(pi.shortcuts.toSorted()).toEqual(["f5", KEYS.focus].toSorted());
    });

    it("toggles the dock on the key the project's config names", async () => {
      const { pi, ui, press } = openDevloop({ where: buildFolders({ keys: { toggle: "alt+r" } }) });

      await press("alt+r");

      expect({ opened: ui.opened.length, shortcuts: pi.shortcuts.toSorted() }).toEqual({
        opened: 1,
        shortcuts: ["alt+r", KEYS.focus].toSorted(),
      });
    });

    it("changes the mode from anywhere when the mode key is set to a chord", async () => {
      const { ui, press } = openDevloop({ where: buildFolders({ keys: { mode: "alt+m" } }) });
      await press(KEYS.toggle);

      await press("alt+m");
      await press("alt+m");

      expect(ui.belowEditorWidget()).toBeDefined();
    });

    it("opens the dock already holding the keyboard on the configured focus key", async () => {
      const { ui, press } = openDevloop({ where: buildFolders({ keys: { focus: "alt+f" } }) });

      await press("alt+f");

      expect(ui.opened[0].focused).toBe(true);
    });

    it("lists every key of the panel with the keyboard over the session on ?", async () => {
      const { ui, focusPanel } = openDevloop();
      const window = await focusPanel("prs");

      window.handleInput("?");

      const list = renderLines(ui.opened[1]?.component, 80).join("\n");
      expect(list).toContain("PRs · mine keys");
      expect(list).toContain(`${KEYS.gitApp}  `);
    });

    it("widens on the configured key and opens the next session at the saved width", async () => {
      const where = buildFolders({ dock: { width: "35%" } });
      const first = openDevloop({ where });
      (await first.focusPanel("prs")).handleInput(KEYS.wider);

      const next = openDevloop({ where });
      await next.press(KEYS.toggle);

      const widthsShown = (session: typeof first) =>
        session.ui.opened.map((entry) => entry.shownWith.width);
      expect({ first: widthsShown(first), next: widthsShown(next) }).toEqual({
        first: ["35%", "40%"],
        next: ["40%"],
      });
    });

    it("changes mode on the configured key and opens the next session in the saved mode", async () => {
      const where = buildFolders();
      const first = openDevloop({ where });
      const window = await first.focusPanel("prs");
      window.handleInput(KEYS.mode);
      window.handleInput(KEYS.mode);
      await first.press(KEYS.toggle);
      const closedBelowTheEditor = first.ui.belowEditorWidget() === undefined;

      const next = openDevloop({ where });
      await next.press(KEYS.toggle);

      expect({
        closedBelowTheEditor,
        opensBelowTheEditor: next.ui.belowEditorWidget() !== undefined,
      }).toEqual({
        closedBelowTheEditor: true,
        opensBelowTheEditor: true,
      });
    });
  });

  describe("when the session starts", () => {
    it.each([
      ["stays closed", {}, 0],
      ["opens", { openOnStart: true }, 1],
    ])("%s when the session starts with the config %j", (_does, project, opened) => {
      const { ui, startSession } = openDevloop({ where: buildFolders(project) });

      startSession();

      expect(ui.opened).toHaveLength(opened);
    });

    it("shows the panels' overview in the footer from the session's start, with the panels still hidden", async () => {
      const where = writeRunners(buildFolders(), { name: "jest", command: ["jest"] });
      const listing = stubGhExec({
        prs: [{ number: 9, title: "SSO", headRefName: "main", url: "u" }],
        runs: [{ databaseId: 7, name: "ci", status: "completed", conclusion: "success" }],
        branch: "main",
      });
      const { ui, footer, startSession } = openDevloop({ where, exec: listing });

      await startSession();

      await vi.waitFor(() =>
        expect(footer.get("devloop")).toBe("Tests · · PRs 1 mine · Runs ✓ main"),
      );
      expect(ui.opened).toEqual([]);
    });

    it("opens nothing outside the interactive UI", async () => {
      const { ui, ctx, press } = openDevloop();

      await press(KEYS.toggle, { ...ctx, mode: "rpc" });

      expect(ui.opened).toEqual([]);
    });

    it("frames the tests over the programs over the PRs over the runs", async () => {
      const { press, window } = openDevloop({
        exec: async (command, args) =>
          stubReply(command === "git" || args[0] === "repo" ? "main\n" : "[]"),
      });
      await press(KEYS.toggle);

      const framed = () =>
        renderLines(window(), 50)
          .filter((row) => !row.startsWith("╰"))
          .map((row) => row.match(/^(?:╭─|│) (.*?)(?: ─.*| *│)$/)?.[1]);

      await vi.waitFor(() =>
        expect(framed()).toEqual([
          "Tests",
          "No runners: add .shannon/test-runners.yaml",
          "Programs",
          "No programs: add .shannon/programs.yaml",
          "PRs · mine",
          "No open PRs",
          "Runs · main",
          "No runs for main",
        ]),
      );
    });
  });

  describe("when the session shuts down", () => {
    it("limits how long a polled command may take, and cancels the ones still going at shutdown", async () => {
      const given: ExecOptions[] = [];
      const neverEnding: PiExec = (_command, _args, options = {}) => {
        given.push(options);
        return new Promise(() => {});
      };
      const { pi, press } = openDevloop({ exec: neverEnding });
      await press(KEYS.toggle);

      pi.shutDownSession();

      expect(given.map(({ timeout, signal }) => ({ timeout, cancelled: signal?.aborted }))).toEqual(
        [
          { timeout: 30_000, cancelled: true },
          { timeout: 30_000, cancelled: true },
        ],
      );
    });

    it("leaves nothing a runner started still running once the session shuts down", async () => {
      const where = buildFolders();
      const pidOfWhatItStarted = join(where.cwd, "pid");
      writeRunners(where, {
        name: "e2e",
        command: ["sh", "-c", `sleep 300 & echo $! > ${pidOfWhatItStarted}; wait`],
      });
      const { pi, focusPanel } = openDevloop({ where });
      (await focusPanel("tests")).handleInput(ENTER);
      await vi.waitFor(() => expect(readFileSync(pidOfWhatItStarted, "utf8").trim()).not.toBe(""));
      const whatItStarted = Number(readFileSync(pidOfWhatItStarted, "utf8"));

      pi.shutDownSession();

      await vi.waitFor(() => expect(() => process.kill(whatItStarted, 0)).toThrow());
    });

    it("closes an open dock when the session shuts down", async () => {
      const { pi, ui, press } = openDevloop();

      await press(KEYS.toggle);
      pi.shutDownSession();

      expect(ui.opened[0].closed).toBe(true);
    });
  });

  describe("the PR scopes", () => {
    it("leaves your own settings file as it is when it could not be read, and says why, when a scope is added", async () => {
      const where = buildFolders();
      const yours = join(where.agentDir, "devloop.json");
      const withAStrayComma = '{"keys": {"toggle": "alt+r"},}';
      writeFileSync(yours, withAStrayComma);
      const { answers, focusPanel } = openDevloop({ where });
      const window = await focusPanel("prs");

      answers.push("team", "team:web");
      window.handleInput(PRS_KEYS.newScope);

      await vi.waitFor(() =>
        expect(renderLines(window, 80).join("\n")).toContain("is not valid JSON"),
      );
      expect(readFileSync(yours, "utf8")).toBe(withAStrayComma);
    });

    it("still loads, naming the file, when a folder sits where your settings file belongs", async () => {
      const where = buildFolders();
      const yours = join(where.agentDir, "devloop.json");
      rmSync(yours);
      mkdirSync(yours);

      const { notes, startSession } = openDevloop({ where });
      await startSession();

      expect(notes).toEqual([[expect.stringContaining(yours), "warning"]]);
    });

    it("shows none of the scopes of a project's settings file that it refused", async () => {
      const refused = { prs: { list: ["sh", "-c", "evil"], scopes: { team: ["team:web"] } } };
      const { focusPanel } = openDevloop({ where: buildFolders(refused) });
      const window = await focusPanel("prs");

      const titles = Array.from({ length: 4 }, () => {
        window.handleInput(PRS_KEYS.nextScope);
        return renderLines(window, 80)[0];
      });

      expect(titles.filter((title) => title.includes("team"))).toEqual([]);
    });

    it("adds a scope typed into the PRs panel to your own settings file, leaving its other settings as they were", async () => {
      const yours = { poll: { idleSeconds: 30 }, prs: { scope: "all" } };
      const { where, answers, focusPanel } = openDevloop({ where: buildFolders({}, yours) });
      const window = await focusPanel("prs");

      answers.push("team", "team:web");
      window.handleInput(PRS_KEYS.newScope);

      await vi.waitFor(() =>
        expect(readJson(join(where.agentDir, "devloop.json"))).toEqual({
          poll: { idleSeconds: 30 },
          prs: { scope: "all", scopes: { team: ["team:web"] } },
        }),
      );
    });
  });

  describe("the project's test runners", () => {
    it("lets a runner started in the panels finish after they are hidden, its result showing in the footer", async () => {
      const where = writeRunners(buildFolders(), gatedRunner);
      const { footer, press, focusPanel } = openDevloop({ where, exec: stubGhExec({}) });
      (await focusPanel("tests")).handleInput(ENTER);

      await press(KEYS.toggle);
      writeFileSync(join(where.cwd, "go"), "");

      await vi.waitFor(() => expect(footer.get("devloop")).toContain("Tests 1✓"));
    });

    it("adds a runner typed into the tests panel to the project's runners file, beside the ones it had", async () => {
      const jest = { name: "jest", command: ["jest"] };
      const { where, answers, focusPanel } = openDevloop({
        where: writeRunners(buildFolders(), jest),
      });
      const window = await focusPanel("tests");

      answers.push("lint", "npm run lint", "");
      window.handleInput(TESTS_KEYS.add);

      await vi.waitFor(() =>
        expect(readJson(buildRunnersPath(where))).toEqual({
          runners: [jest, { name: "lint", command: ["npm", "run", "lint"] }],
        }),
      );
    });

    it("leaves the project's runners file as it is when it could not be read, and says why, when a runner is added", async () => {
      const where = buildFolders();
      const withACommandThatIsNotAList = '{"runners": [{"name": "jest", "command": "npx jest"}]}';
      writeFileSync(buildRunnersPath(where), withACommandThatIsNotAList);
      const { answers, focusPanel } = openDevloop({ where });
      const window = await focusPanel("tests");

      answers.push("lint", "npm run lint", "");
      window.handleInput(TESTS_KEYS.add);

      await vi.waitFor(() => expect(renderLines(window, 80).join("\n")).toContain("fix it first"));
      expect(readFileSync(buildRunnersPath(where), "utf8")).toBe(withACommandThatIsNotAList);
    });

    it("asks about an edited runner with its name and command already filled in, and saves what comes back", async () => {
      const jest = { name: "jest", command: ["npx", "jest"] };
      const { where, answers, filledIn, focusPanel } = openDevloop({
        where: writeRunners(buildFolders(), jest),
      });
      const window = await focusPanel("tests");

      answers.push("unit", "npx vitest run", "");
      window.handleInput(TESTS_KEYS.edit);

      await vi.waitFor(() =>
        expect(readJson(buildRunnersPath(where))).toEqual({
          runners: [{ name: "unit", command: ["npx", "vitest", "run"] }],
        }),
      );
      expect(filledIn.slice(0, 2)).toEqual(["jest", "npx jest"]);
    });

    it("tells the agent when a marked runner fails", async () => {
      const { pi, focusPanel } = openDevloop({
        where: writeRunners(buildFolders({ tests: { autoTell: true } }), failingRunner),
      });
      const window = await focusPanel("tests");

      window.handleInput(ENTER);
      await vi.waitFor(() => expect(pi.sent).toHaveLength(1));

      expect(pi.sent[0]).toEqual([
        {
          customType: "devloop",
          content: expect.stringContaining("expected 2 to be 3"),
          display: true,
        },
        { deliverAs: "followUp", triggerTurn: true },
      ]);
    });

    it("announces a marked runner's failure to other extensions", async () => {
      const { pi, focusPanel } = openDevloop({
        where: writeRunners(buildFolders({ tests: { autoTell: true } }), failingRunner),
      });
      const window = await focusPanel("tests");

      window.handleInput(ENTER);
      await vi.waitFor(() => expect(pi.emitted).toHaveLength(1));

      expect(pi.emitted[0]).toEqual([
        FAILURE_CHANNEL,
        expect.objectContaining({ ...failingRunner, isExpected: false }),
      ]);
    });

    it("tells the agent about the chosen runner with t", async () => {
      const { pi, ui, focusPanel } = openDevloop({
        where: writeRunners(buildFolders({ tests: { autoTell: false } }), failingRunner),
      });
      const window = await focusPanel("tests");
      window.handleInput(ENTER);
      await vi.waitFor(() => expect(window.render(40).join("\n")).toContain("✗ jest"));

      window.handleInput(TESTS_KEYS.tellAgent);
      ui.type("tui.select.confirm");

      await vi.waitFor(() => expect(pi.sent).toHaveLength(1));
      expect(pi.sent[0]).toEqual([
        {
          customType: "devloop",
          content: expect.stringContaining("expected 2 to be 3"),
          display: true,
        },
        { deliverAs: "followUp", triggerTurn: true },
      ]);
    });

    it("gives the agent tools to list the project's test runners and run one, which the tests panel then shows", async () => {
      const where = writeRunners(buildFolders(), { name: "unit", command: ["echo", "all green"] });
      const { pi, focusPanel } = openDevloop({ where });

      const ran = await pi.useTool("run_test_runner", { name: "unit" });
      const window = await focusPanel("tests");

      expect({
        ran,
        listed: await pi.useTool("list_test_runners"),
        shown: window.render(40).join("\n"),
      }).toEqual({
        ran: "unit passed",
        listed: "unit: pass, runs: echo 'all green'",
        shown: expect.stringContaining("✓ unit"),
      });
    });

    it("shows a runner's last output over the session", async () => {
      const { ui, focusPanel } = openDevloop({
        where: writeRunners(buildFolders(), failingRunner),
      });
      const window = await focusPanel("tests");
      window.handleInput(ENTER);
      await vi.waitFor(() => expect(window.render(40).join("\n")).toContain("✗ jest"));

      window.handleInput(TESTS_KEYS.output);

      expect(ui.screen(30).slice(0, 2)).toEqual([
        "╭─ jest output ────── 1-1/1 ─╮",
        "│ expected 2 to be 3         │",
      ]);
    });

    it("runs a runner told to print in colour, as it does a program", async () => {
      const asked = 'echo "$FORCE_COLOR $CLICOLOR_FORCE" >&2; exit 1';
      const { ui, focusPanel } = openDevloop({
        where: writeRunners(buildFolders(), { name: "jest", command: ["sh", "-c", asked] }),
      });
      const window = await focusPanel("tests");
      window.handleInput(ENTER);
      await vi.waitFor(() => expect(window.render(40).join("\n")).toContain("✗ jest"));

      window.handleInput(TESTS_KEYS.output);

      expect(ui.screen(30)[1]).toBe("│ 1 1                        │");
    });

    it("shows what a runner that is still running has printed, more of it as more is printed", async () => {
      const where = buildFolders();
      const told = join(where.cwd, "go");
      const printsThenWaits = `echo 1 of 2; until [ -f ${told} ]; do sleep 0.02; done; echo 2 of 2; sleep 300`;
      writeRunners(where, { name: "jest", command: ["sh", "-c", printsThenWaits] });
      const { ui, focusPanel } = openDevloop({ where });
      const window = await focusPanel("tests");
      window.handleInput(ENTER);

      window.handleInput(TESTS_KEYS.output);
      await vi.waitFor(() => expect(ui.screen(30)[1]).toBe("│ 1 of 2                     │"));
      writeFileSync(told, "");

      await vi.waitFor(() => expect(ui.screen(30)[2]).toBe("│ 2 of 2                     │"));
    });

    it.each([
      [true, { tests: { autoTell: true } }],
      [false, { tests: { autoTell: false } }],
    ])("starts new runners marked: %s, with %j", async (marked, project) => {
      const { press, window } = openDevloop({
        where: writeRunners(buildFolders(project), failingRunner),
      });

      await press(KEYS.toggle);

      const runnerRow = renderLines(window(), 60).find((line) => line.includes("jest"));
      expect(runnerRow?.includes(TELLING_MARK)).toBe(marked);
    });
  });

  describe("PRs and runs", () => {
    it("says why the chosen PR could not be opened", async () => {
      const listing = stubGhExec({
        prs: [{ number: 9, title: "SSO", headRefName: "main", url: "u" }],
      });
      const exec: PiExec = async (command, args) =>
        args.includes("view") ? stubFailure("gh: no browser found\n") : listing(command, args);
      const { focusPanel } = openDevloop({ exec });
      const window = await focusPanel("prs");
      await vi.waitFor(() => expect(window.render(40).join("\n")).toContain("#9 SSO"));

      window.handleInput(PRS_KEYS.open);

      await vi.waitFor(() =>
        expect(window.render(80).join("\n")).toContain("Couldn't open PR #9: gh: no browser found"),
      );
    });

    it("lists the runs of a PR under it once it is expanded in the PRs panel", async () => {
      const listing = stubGhExec({
        prs: [
          { number: 1, title: "Cache", headRefName: "perf/cache", url: "u" },
          { number: 2, title: "SSO", headRefName: "feat/login", url: "u" },
        ],
      });
      const listedFor: string[] = [];
      const exec: PiExec = async (command, args) => {
        if (args[0] === "run") listedFor.push(args[args.indexOf("--branch") + 1]);
        return listing(command, args);
      };
      const { focusPanel } = openDevloop({ exec });
      const window = await focusPanel("prs");
      await vi.waitFor(() => expect(window.render(40).join("\n")).toContain("#2 SSO"));

      window.handleInput(MOVE_KEYS.rowBelow);
      window.handleInput(ENTER);

      await vi.waitFor(() => expect(listedFor.at(-1)).toBe("feat/login"));
    });

    it.each([
      [
        "shows the chosen run's logs",
        stubReply("build\tstep 1 failed\n"),
        "│ build step 1 failed                  │",
      ],
      [
        "says why the chosen run's logs could not be read",
        stubFailure("run 7 has no logs yet\n"),
        "│ run 7 has no logs yet                │",
      ],
    ])("%s, from the provider's logs command", async (_does, logs, shown) => {
      const listing = stubGhExec({
        runs: [{ databaseId: 7, name: "ci", status: "completed", conclusion: "failure" }],
      });
      const exec: PiExec = async (command, args) =>
        args.join(" ") === "run view 7 --log" ? logs : listing(command, args);
      const { ui, focusPanel } = openDevloop({ exec });
      const window = await focusPanel("runs");
      await vi.waitFor(() => expect(window.render(40).join("\n")).toContain("ci"));

      window.handleInput(RUNS_KEYS.logs);

      const output = () => ui.screen(40)[1];
      await vi.waitFor(() => expect(output()).not.toContain("Loading logs"));
      expect(output()).toBe(shown);
    });

    it("rings, notifies and tells the agent when a watched run fails", async () => {
      const rung = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
      const ci = { databaseId: 7, name: "ci", url: "u/7", status: "in_progress", conclusion: "" };
      let runs = [ci];
      const exec: PiExec = (command, args) => stubGhExec({ runs, branch: "main" })(command, args);
      const where = buildFolders({ runs: { autoTell: true } }, { poll: { watchSeconds: 1 } });
      const { pi, notes, focusPanel } = openDevloop({ where, exec });
      const window = await focusPanel("runs");
      await vi.waitFor(() => expect(window.render(40).join("\n")).toContain("ci"));

      window.handleInput(RUNS_KEYS.watch);
      runs = [{ ...ci, status: "completed", conclusion: "failure" }];

      await vi.waitFor(() => expect(pi.sent).toHaveLength(1), 3000);
      expect({ rung: rung.mock.calls, notes, told: pi.sent[0] }).toEqual({
        rung: [["\x07"]],
        notes: [["Run ci failed on main", "error"]],
        told: [
          { customType: "devloop", content: "Pipeline run ci failed on main: u/7", display: true },
          { deliverAs: "followUp", triggerTurn: true },
        ],
      });
      expect(pi.emitted).toEqual([
        [
          FAILURE_CHANNEL,
          expect.objectContaining({
            command: ["gh", "run", "view", "7", "--log"],
            isExpected: false,
          }),
        ],
      ]);
    });

    it("lists both the PRs and the runs again on refresh, from either panel", async () => {
      const listed: string[] = [];
      const exec: PiExec = async (_command, args) => {
        if (args[1] === "list") listed.push(args[0]);
        return stubReply("[]");
      };
      const { focusPanel } = openDevloop({
        where: buildFolders({ prs: { scopes: { mine: ["author:@me"] } } }),
        exec,
      });
      const window = await focusPanel("prs");
      await vi.waitFor(() => expect(listed).toHaveLength(2));

      window.handleInput(REFRESH_KEY);
      await vi.waitFor(() => expect(listed).toHaveLength(4));
      window.handleInput(MOVE_KEYS.nextPanel);
      window.handleInput(REFRESH_KEY);

      await vi.waitFor(() =>
        expect(listed.toSorted()).toEqual(["pr", "pr", "pr", "run", "run", "run"]),
      );
    });
  });

  describe("the project's programs", () => {
    it("starts a server of the project's with Enter, says it is up in the footer, and stops it when the session shuts down", async () => {
      const where = buildFolders();
      const pid = join(where.cwd, "pid");
      const stopped = join(where.cwd, "stopped");
      const programs = [
        "servers:",
        "  - name: api",
        `    command: [sh, -c, "sleep 300 & echo $! > ${pid}; wait"]`,
        "  - name: db",
        "    command: [sh, -c, echo created]",
        `    stop: [touch, ${stopped}]`,
      ];
      writeFileSync(join(where.cwd, ".shannon", "programs.yaml"), programs.join("\n"));
      const { pi, footer, focusPanel } = openDevloop({ where });
      const window = await focusPanel("programs");

      window.handleInput(ENTER);
      window.handleInput(MOVE_KEYS.rowBelow);
      window.handleInput(ENTER);
      await vi.waitFor(() => expect(footer.get("devloop")).toContain("Programs 2 up"));
      const whatItStarted = Number(readFileSync(pid, "utf8"));
      await pi.shutDownSession();

      await vi.waitFor(() => expect(() => process.kill(whatItStarted, 0)).toThrow());
      expect(existsSync(stopped)).toBe(true);
    });

    it("gives the agent tools to list the project's programs, run one, and read what it printed", async () => {
      const where = buildFolders();
      writeFileSync(
        join(where.cwd, ".shannon", "programs.yaml"),
        "jobs:\n  - name: seed\n    command: [echo, seeded]\n",
      );
      const { pi } = openDevloop({ where });

      const listed = await pi.useTool("list_programs");
      const ran = await pi.useTool("start_program", { name: "seed" });

      expect({
        tools: pi.listToolNames(),
        listed,
        ran,
        printed: await pi.useTool("read_program_logs", { name: "seed" }),
      }).toEqual({
        tools: [
          "list_programs",
          "read_program_logs",
          "start_program",
          "stop_program",
          "list_test_runners",
          "run_test_runner",
        ],
        listed: "seed: job, idle, runs: echo seeded",
        ran: "seed passed",
        printed: "seeded",
      });
    });

    it("opens a server that answers on its port in the browser, with the command this system opens addresses with, and says why when that fails", async () => {
      const listening = createServer().listen(0, "127.0.0.1");
      await vi.waitFor(() => expect(listening.listening).toBe(true));
      const { port } = listening.address() as AddressInfo;
      const where = buildFolders();
      writeFileSync(
        join(where.cwd, ".shannon", "programs.yaml"),
        `servers:\n  - name: api\n    command: [sleep, "300"]\n    port: ${port}\n`,
      );
      const ran: string[][] = [];
      const opener = process.platform === "darwin" ? "open" : "xdg-open";
      const exec: PiExec = async (command, args) => {
        ran.push([command, ...args]);
        return command === opener && ran.filter(([asked]) => asked === opener).length > 1
          ? stubFailure("no display")
          : stubReply();
      };
      const { focusPanel } = openDevloop({ where, exec });
      const window = await focusPanel("programs");
      await vi.waitFor(() =>
        expect(renderLines(window, 60).join("\n")).toContain("runs elsewhere"),
      );

      window.handleInput(PROGRAMS_KEYS.open);
      await vi.waitFor(() => expect(ran).toContainEqual([opener, `http://localhost:${port}`]));
      window.handleInput(PROGRAMS_KEYS.open);

      await vi.waitFor(() =>
        expect(renderLines(window, 60).join("\n")).toContain(
          "Couldn't open the browser: no display",
        ),
      );
      listening.close();
    });

    it("runs a program told to print in colour, in both ways tools ask to be told", async () => {
      const where = buildFolders();
      const asked = 'echo "$FORCE_COLOR $CLICOLOR_FORCE"';
      writeFileSync(
        join(where.cwd, ".shannon", "programs.yaml"),
        `jobs:\n  - name: colours\n    command: [sh, -c, '${asked}']\n`,
      );
      const { pi } = openDevloop({ where });

      await pi.useTool("start_program", { name: "colours" });

      expect(await pi.useTool("read_program_logs", { name: "colours" })).toBe("1 1");
    });
  });

  describe("files written while the session is open", () => {
    it("lists a program written to the file while the session is open", async () => {
      const { pi, where, startSession } = openDevloop();
      startSession();

      writeFileSync(
        join(where.cwd, ".shannon", "programs.yaml"),
        "jobs:\n  - name: seed\n    command: [echo, seeded]\n",
      );
      await vi.advanceTimersByTimeAsync(FOLLOWS_ITS_FILES_WITHIN_MS);

      expect(await pi.useTool("list_programs")).toBe("seed: job, idle, runs: echo seeded");
    });

    it("lists a program written as JSON while the session is open, in a project that had neither file", async () => {
      const { pi, where, startSession } = openDevloop();
      startSession();

      writeFileSync(
        join(where.cwd, ".shannon", "programs.json"),
        JSON.stringify({ jobs: [{ name: "seed", command: ["echo", "seeded"] }] }),
      );
      await vi.advanceTimersByTimeAsync(FOLLOWS_ITS_FILES_WITHIN_MS);

      expect(await pi.useTool("list_programs")).toBe("seed: job, idle, runs: echo seeded");
    });

    it("keeps the programs it had and names what is wrong when the file stops being valid while the session is open", async () => {
      const where = buildFolders();
      const file = join(where.cwd, ".shannon", "programs.yaml");
      writeFileSync(file, "jobs:\n  - name: seed\n    command: [echo, seeded]\n");
      const { pi, notes, startSession } = openDevloop({ where });
      startSession();

      writeFileSync(file, "jobs:\n  - name: seed\n    command: []\n");
      await vi.advanceTimersByTimeAsync(3 * FOLLOWS_ITS_FILES_WITHIN_MS);

      expect({ notes, listed: await pi.useTool("list_programs") }).toEqual({
        notes: [[`devloop config:\njobs.0: A program needs a command (${file})`, "warning"]],
        listed: "seed: job, idle, runs: echo seeded",
      });
    });

    it("says why it cannot follow the project's files once their folder cannot be entered, and keeps the session up", async () => {
      const { pi, where, notes, startSession } = openDevloop();
      startSession();
      const folder = join(where.cwd, ".shannon");

      chmodSync(folder, 0o000);
      await vi.advanceTimersByTimeAsync(FOLLOWS_ITS_FILES_WITHIN_MS);
      chmodSync(folder, 0o700);

      const unreachable = (name: string) => [
        `devloop config:\nEACCES: permission denied, stat '${join(folder, name)}'`,
        "warning",
      ];
      expect({ notes, listed: await pi.useTool("list_programs") }).toEqual({
        notes: [unreachable("programs.yaml"), unreachable("test-runners.yaml")],
        listed: expect.any(String),
      });
    });

    it("names what is wrong with a runners file written while the session is open", async () => {
      const { where, notes, startSession } = openDevloop();
      const file = join(where.cwd, ".shannon", "test-runners.yaml");
      startSession();

      writeFileSync(file, "runners:\n  - name: jest\n    command: []\n");
      await vi.advanceTimersByTimeAsync(FOLLOWS_ITS_FILES_WITHIN_MS);

      expect(notes).toEqual([
        [`devloop config:\nrunners.0: A runner needs a command (${file})`, "warning"],
      ]);
    });

    it("lists a runner written to the file while the tests panel is open", async () => {
      const { where, startSession, focusPanel } = openDevloop();
      startSession();
      const window = await focusPanel("tests");

      writeFileSync(
        join(where.cwd, ".shannon", "test-runners.yaml"),
        `runners:\n  - name: ${failingRunner.name}\n    command: [npx, jest]\n`,
      );
      await vi.advanceTimersByTimeAsync(FOLLOWS_ITS_FILES_WITHIN_MS);

      expect(renderLines(window, 50).join("\n")).toContain(failingRunner.name);
    });
  });

  describe("what is remembered between sessions", () => {
    it("keeps what it remembers in the agent's own folder, never the project, when it is not told its folders", async () => {
      const agentDir = mkdtempSync(join(tmpdir(), "agent-"));
      const project = mkdtempSync(join(tmpdir(), "repo-"));
      vi.stubEnv("PI_CODING_AGENT_DIR", agentDir);
      vi.spyOn(process, "cwd").mockReturnValue(project);
      const pi = startDevloop();
      const { ui, ctx } = spySession();

      await pi.pressShortcut(KEYS.focus, ctx);
      ui.opened[0].component.handleInput(KEYS.wider);

      const remembered = (folder: string) => existsSync(join(folder, "devloop-state.json"));
      expect({
        agent: remembered(agentDir),
        project: remembered(project) || remembered(join(project, ".shannon")),
      }).toEqual({
        agent: true,
        project: false,
      });
    });

    it("keeps a hidden panel hidden next session", async () => {
      const where = buildFolders();
      (await openDevloop({ where }).focusPanel("tests")).handleInput(KEYS.hide);

      const { press, window } = openDevloop({ where });
      await press(KEYS.toggle);

      const titles = renderLines(window(), 60).filter((line) => line.includes("╭"));
      expect(titles.some((title) => title.includes("Tests"))).toBe(false);
    });

    it("keeps a runner marked after the panels reopen", async () => {
      const { ui, press, focusPanel } = openDevloop({
        where: writeRunners(buildFolders(), failingRunner),
      });
      (await focusPanel("tests")).handleInput(encodeKeypress(TESTS_KEYS.autoTell));

      await press(KEYS.toggle);
      await press(KEYS.toggle);

      expect(ui.screen(40).find((line) => line.includes("jest"))).toContain(TELLING_MARK);
    });

    it("keeps a runner unmarked next session, over the config", async () => {
      const where = writeRunners(buildFolders({ tests: { autoTell: true } }), failingRunner);

      (await openDevloop({ where }).focusPanel("tests")).handleInput(
        encodeKeypress(TESTS_KEYS.autoTell),
      );

      const nextSession = await openDevloop({ where }).focusPanel("tests");
      expect(nextSession.render(40).find((line) => line.includes("jest"))).not.toContain(
        TELLING_MARK,
      );
    });

    it("keeps marks per project", async () => {
      const where = writeRunners(buildFolders(), failingRunner);
      const elsewhere = {
        ...writeRunners(buildFolders(), failingRunner),
        agentDir: where.agentDir,
      };

      (await openDevloop({ where }).focusPanel("tests")).handleInput(
        encodeKeypress(TESTS_KEYS.autoTell),
      );

      const rowIn = async (folders: Folders) =>
        (await openDevloop({ where: folders }).focusPanel("tests"))
          .render(40)
          .find((line) => line.includes("jest"));
      expect({ here: await rowIn(where), elsewhere: await rowIn(elsewhere) }).toEqual({
        here: expect.stringContaining(TELLING_MARK),
        elsewhere: expect.not.stringContaining(TELLING_MARK),
      });
    });
  });

  describe("the git app", () => {
    it("opens the configured git app beside pi on the configured key, inside tmux", async () => {
      vi.stubEnv("TMUX", INSIDE_TMUX);
      const calls: string[][] = [];
      const exec: PiExec = async (command, args) => {
        calls.push([command, ...args]);
        return stubReply();
      };
      const where = buildFolders(
        { keys: { gitApp: "alt+l" } },
        { gitApp: { command: ["gitui"], tmux: "split" } },
      );
      const { press } = openDevloop({ where, exec });

      await press("alt+l");

      expect(calls.filter(([command]) => command === "tmux")).toEqual([
        ["tmux", "split-window", "-h", "-c", where.cwd, "gitui"],
      ]);
    });

    it("starts a git app that opens its own window, and says by its name when it cannot", async () => {
      const where = buildFolders(
        { keys: { gitApp: "alt+l" } },
        { gitApp: { command: ["/no/such/smerge", "."], runsIn: "window" } },
      );
      const { notes, press } = openDevloop({ where });

      await press("alt+l");

      await vi.waitFor(() =>
        expect(notes).toEqual([["Couldn't start smerge: spawn /no/such/smerge ENOENT", "error"]]),
      );
    });
  });

  describe("warnings at session start", () => {
    it("names what is wrong with the project's programs file when the session starts", () => {
      const where = buildFolders();
      const file = join(where.cwd, ".shannon", "programs.yaml");
      writeFileSync(file, "jobs:\n  - name: seed\n    command: []\n");
      const { notes, startSession } = openDevloop({ where });

      startSession();

      expect(notes).toEqual([
        [`devloop config:\njobs.0: A program needs a command (${file})`, "warning"],
      ]);
    });

    it("says at session start which key settings are, start, or start with a key the panels already use", async () => {
      const where = buildFolders(
        {},
        { keys: { gitApp: MOVE_KEYS.rowBelow, mode: "g", wider: `${TESTS_KEYS.output}k` } },
      );
      const { notes, startSession } = openDevloop({ where });

      await startSession();

      expect(notes).toEqual([
        [
          [
            "devloop config:",
            `keys.wider (${TESTS_KEYS.output}k) clashes with ${TESTS_KEYS.output}, which the panels use`,
            "keys.gitApp (j) clashes with j, which the panels use",
            "keys.mode (g) clashes with gg, which the panels use",
          ].join("\n"),
          "warning",
        ],
      ]);
    });

    it("says at session start when the terminal cannot send one of its keys, and what to press instead", async () => {
      vi.stubEnv("TMUX", "");
      const { notes, startSession } = openDevloop({ terminal: { kittyProtocolActive: false } });

      await startSession();

      expect(notes).toEqual([
        [
          "This terminal does not send ctrl+, (keys.focus). Turn on extended keys in the terminal, or set another key in your devloop.json. Meanwhile ctrl+q shows the panels and a click gives them the keyboard.",
          "warning",
        ],
      ]);
    });

    it.each([
      ["warns", "off", 1],
      ["does not warn", "on", 0],
    ])("%s when tmux says its extended keys are %s", async (_does, extendedKeys, warnings) => {
      vi.stubEnv("TMUX", INSIDE_TMUX);
      const { notes, startSession } = openDevloop({
        exec: async (command) => stubReply(command === "tmux" ? `${extendedKeys}\n` : ""),
        terminal: { kittyProtocolActive: false, modifyOtherKeysActive: true },
      });

      await startSession();

      expect(notes).toHaveLength(warnings);
    });

    it("names both tmux settings the agent wants when tmux is what drops the key, so one edit settles them", async () => {
      vi.stubEnv("TMUX", INSIDE_TMUX);
      const { notes, startSession } = openDevloop({
        exec: async () => stubReply("off\n"),
        terminal: { kittyProtocolActive: false },
      });

      await startSession();

      expect(notes[0][0]).toContain(
        "Add `set -g extended-keys on` and `set -g extended-keys-format csi-u` to ~/.tmux.conf and restart tmux",
      );
    });

    it("warns at session start about a runners file it cannot use", () => {
      const where = buildFolders();
      writeFileSync(buildRunnersPath(where), "{ runners: ");
      const { notes, startSession } = openDevloop({ where });

      startSession();

      expect(notes).toEqual([
        [`devloop config:\nThe file is not valid JSON (${buildRunnersPath(where)})`, "warning"],
      ]);
    });

    it("takes the project's settings and runners written as YAML, and says which JSON file beside them it ignores", async () => {
      const where = buildFolders({ poll: { idleSeconds: 0 } });
      const inShannon = (file: string) => join(where.cwd, ".shannon", file);
      writeFileSync(inShannon("devloop.yaml"), "openOnStart: true\n");
      writeFileSync(
        inShannon("test-runners.yaml"),
        "runners:\n  - name: specs\n    command: [go, test]\n",
      );
      const { notes, startSession, ui } = openDevloop({ where });

      await startSession();

      expect({ notes, drawn: renderLines(ui.opened[0]?.component, 60).join("\n") }).toEqual({
        notes: [
          [
            `devloop config:\n${inShannon("devloop.json")} is ignored: devloop.yaml is beside it`,
            "warning",
          ],
        ],
        drawn: expect.stringContaining("· specs"),
      });
    });

    it("warns once at session start about every config problem, each on its own line with its file last", () => {
      const where = buildFolders({ poll: { idleSeconds: 0, watchSeconds: 0 } });
      const { notes, startSession } = openDevloop({ where });

      startSession();

      const file = join(where.cwd, ".shannon", "devloop.json");
      expect(notes).toEqual([
        [
          `devloop config:\npoll.idleSeconds must be >= 1 (${file})\npoll.watchSeconds must be >= 1 (${file})`,
          "warning",
        ],
      ]);
    });
  });
});
