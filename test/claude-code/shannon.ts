import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import claudeCode from "../../cmd/agent/extensions/claude-code/index.ts";
import {
  type Folders,
  Settings,
  type SettingsUpdate,
} from "../../cmd/agent/extensions/claude-code/settings.ts";
import { SUBAGENT_TOOL } from "../../cmd/agent/extensions/claude-code/subagent-call.ts";
import { COMMAND, SUBCOMMANDS } from "../../cmd/agent/extensions/claude-code/subcommands.ts";
import { FAILURE_CHANNEL } from "../../cmd/agent/extensions/devloop/agent-reports.ts";
import type { Failure } from "../../cmd/agent/extensions/devloop/test-runner.ts";
import { RUN_TOOL } from "../../cmd/agent/extensions/devloop/test-runner-tools.ts";
import { type PiExec, spyPi, spyUi } from "../extension.ts";

type Written = object | string;

type Given = { user?: Written; project?: Written; claude?: PiExec };

export const RUN_OUTPUT = "jest failed. What it printed last:\nFAIL adds two numbers";

export function buildFailure(overrides: Partial<Failure> = {}): Failure {
  return {
    name: "jest",
    command: ["npx", "jest"],
    report: "Test runner jest failed: npx jest",
    isExpected: false,
    ...overrides,
  };
}

export function stubClaude(stdout = "", failure: { stderr?: string; code?: number } = {}): PiExec {
  return async () => ({ stdout, stderr: "", code: 0, ...failure });
}

export function spyClaude(stdout = "") {
  const calls: string[][] = [];

  const exec: PiExec = async (command, args) => {
    calls.push([command, ...args]);

    return { stdout, stderr: "", code: 0 };
  };

  return { calls, exec };
}

export function spyHangingClaude() {
  const calls: string[][] = [];

  const exec: PiExec = (command, args) => {
    calls.push([command, ...args]);

    return new Promise(() => {});
  };

  return { calls, exec };
}

function createFolders(): Folders {
  return {
    cwd: mkdtempSync(join(tmpdir(), "project-")),
    agentDir: mkdtempSync(join(tmpdir(), "agent-")),
  };
}

function writeSettings(path: string, written: Written) {
  const text = typeof written === "string" ? written : JSON.stringify(written);

  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function findSubcommand(update: SettingsUpdate): string {
  const subcommand = SUBCOMMANDS.find((each) => isDeepStrictEqual(each.update, update));
  if (!subcommand) throw new Error(`no subcommand makes the update ${JSON.stringify(update)}`);

  return subcommand.typed;
}

export class Shannon {
  private readonly pi: ReturnType<typeof spyPi>;
  private readonly ui = spyUi();

  private constructor(
    private readonly folders: Folders,
    private readonly claude: PiExec,
  ) {
    this.pi = spyPi(claude);
  }

  static async start({ user, project, claude = stubClaude() }: Given = {}): Promise<Shannon> {
    const folders = createFolders();
    const files = Settings.findFiles(folders);

    if (user !== undefined) writeSettings(files.user.path, user);
    if (project !== undefined) writeSettings(files.project.path, project);

    return Shannon.open(folders, claude);
  }

  private static async open(folders: Folders, claude: PiExec): Promise<Shannon> {
    const shannon = new Shannon(folders, claude);

    claudeCode(shannon.pi.api, folders);
    await shannon.pi.startSession(shannon.ui.ctx);

    return shannon;
  }

  restart(): Promise<Shannon> {
    return Shannon.open(this.folders, this.claude);
  }

  get files() {
    return Settings.findFiles(this.folders);
  }

  get notes(): string[] {
    return this.ui.notes.map((note) => note.text);
  }

  get warnings(): string[] {
    return this.ui.notes.filter((note) => note.level === "warning").map((note) => note.text);
  }

  get followUps(): string[] {
    return this.pi.sent.map(([message]) => (message as { content: string }).content);
  }

  type(typed: string): Promise<void> {
    return this.pi.runCommand(COMMAND, typed, this.ui.ctx);
  }

  change(update: SettingsUpdate): Promise<void> {
    return this.type(findSubcommand(update));
  }

  listCompletions(typed: string): string[] {
    return this.pi.listCompletions(COMMAND, typed);
  }

  callSubagent(input: object): Promise<unknown> {
    return this.pi.callTool(SUBAGENT_TOOL, input);
  }

  handTaskTo(agent: string): Promise<unknown> {
    return this.callSubagent({ agent, task: "survey the code" });
  }

  async finishTestRun(failure: Failure = buildFailure()): Promise<string | undefined> {
    const content = [{ type: "text" as const, text: RUN_OUTPUT }];
    const answer = await this.pi.finishTool(RUN_TOOL, { content, details: { failure } });

    return answer?.content.map((part) => part.text).join("");
  }

  announce(failure: Failure = buildFailure()): void {
    this.pi.announce(FAILURE_CHANNEL, failure);
  }

  startTurn(systemPrompt: string): Promise<string | undefined> {
    return this.pi.startTurn(systemPrompt);
  }
}
