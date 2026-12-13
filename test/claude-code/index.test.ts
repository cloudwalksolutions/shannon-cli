import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import defaults from "../../cmd/agent/extensions/claude-code/defaults.json" with { type: "json" };
import claudeCode, { COMMAND } from "../../cmd/agent/extensions/claude-code/index.ts";
import { LEVELS } from "../../cmd/agent/extensions/claude-code/policy.ts";
import { type PiExec, spyPi } from "../extension.ts";

type Written = { user?: string; project?: string };

function writeSettings(folder: string, text?: string) {
  const path = join(folder, "claude-code.json");
  if (text === undefined) return path;
  mkdirSync(folder, { recursive: true });
  writeFileSync(path, text);
  return path;
}

function startShannon(written: Written = {}, claude?: PiExec) {
  const cwd = mkdtempSync(join(tmpdir(), "project-"));
  const agentDir = mkdtempSync(join(tmpdir(), "agent-"));
  const paths = {
    user: writeSettings(agentDir, written.user),
    project: writeSettings(join(cwd, ".shannon"), written.project),
  };
  return startSession({ cwd, agentDir }, paths, claude);
}

type Folders = { cwd: string; agentDir: string };

type Turn = { systemPrompt: string } | undefined;

type Answer = { content: { text: string }[] } | undefined;

const FAILED = {
  text: "jest failed. What it printed last:\nFAIL adds two numbers",
  failure: {
    name: "jest",
    command: ["npx", "jest"],
    report: "Test runner jest failed: npx jest",
    isExpected: false,
  },
};

function claudeSpy(stdout: string) {
  const calls: string[][] = [];
  const exec: PiExec = async (command, args) => {
    calls.push([command, ...args]);
    return { stdout, stderr: "", code: 0 };
  };
  return { calls, exec };
}

async function startSession({ cwd, agentDir }: Folders, paths: Required<Written>, claude?: PiExec) {
  const pi = spyPi(claude);
  const finishTestRun = async (failure: object = FAILED.failure) => {
    const answer = await pi.handlerOf<(event: object) => Promise<Answer>>("tool_result")({
      toolName: defaults.diagnose.tool,
      content: [{ type: "text", text: FAILED.text }],
      details: { failure },
    });
    return answer?.content.map((part) => part.text).join("");
  };
  claudeCode(pi.api, { cwd, agentDir });
  const warnings: string[] = [];
  const ctx = { ui: { notify: (text: string) => warnings.push(text) } };
  await pi.startSession(ctx);
  const callSubagent = (input: object) =>
    pi.handlerOf<(event: object) => Promise<unknown>>("tool_call")({ toolName: "subagent", input });
  const runCommand = (args: string) => pi.runCommand(COMMAND, args, ctx);
  const setLevel = (level: string) => runCommand(`level ${level}`);
  const setWrites = (position: "on" | "off") => runCommand(`writes ${position}`);
  const restart = () => startSession({ cwd, agentDir }, paths, claude);
  const startTurn = async (systemPrompt: string) =>
    (await pi.handlerOf<(event: object) => Promise<Turn>>("before_agent_start")({ systemPrompt }))
      ?.systemPrompt;
  const announceFailure = (failure: object = FAILED.failure) =>
    pi.listenerOn<(failure: object) => void>(defaults.diagnose.channel)(failure);
  const commands = { runCommand, setLevel, setWrites };
  return {
    pi,
    paths,
    warnings,
    callSubagent,
    ...commands,
    restart,
    finishTestRun,
    startTurn,
    announceFailure,
  };
}

const { researcher: RESEARCHER, writer: WRITER } = defaults.agents;

describe("the settings", () => {
  it("warn of a file that is not JSON, naming it", async () => {
    const { paths, warnings } = await startShannon({ user: "{ level:" });

    expect(warnings.join("\n")).toContain(paths.user);
  });

  it("warn of a level that does not exist, naming the file", async () => {
    const { paths, warnings } = await startShannon({
      user: JSON.stringify({ level: "everything" }),
    });

    expect(warnings.join("\n")).toContain(paths.user);
  });

  it("take the project's level over the user's", async () => {
    const { callSubagent } = await startShannon({
      user: JSON.stringify({ level: "max" }),
      project: JSON.stringify({ level: "off" }),
    });

    expect(await callSubagent({ agent: RESEARCHER, task: "survey the code" })).toMatchObject({
      block: true,
    });
  });

  it("warn of a project file that is not JSON, naming it", async () => {
    const { paths, warnings } = await startShannon({ project: "[" });

    expect(warnings.join("\n")).toContain(paths.project);
  });
});

describe("at off", () => {
  it("blocks a task handed to the researcher", async () => {
    const { callSubagent } = await startShannon({ user: JSON.stringify({ level: "off" }) });

    expect(await callSubagent({ agent: RESEARCHER, task: "survey the code" })).toMatchObject({
      block: true,
    });
  });

  it("blocks a task handed to the writer", async () => {
    const { callSubagent } = await startShannon({ user: JSON.stringify({ level: "off" }) });

    expect(await callSubagent({ agent: WRITER, task: "rename the flag" })).toMatchObject({
      block: true,
    });
  });

  it("blocks the researcher among parallel tasks or chain steps", async () => {
    const { callSubagent } = await startShannon({ user: JSON.stringify({ level: "off" }) });
    const survey = { agent: RESEARCHER, task: "survey the code" };
    const scout = { agent: "scout", task: "find the callers" };

    expect([
      await callSubagent({ tasks: [scout, survey] }),
      await callSubagent({ chain: [scout, survey] }),
      await callSubagent({ chain: [scout, { parallel: [scout, survey] }] }),
    ]).toMatchObject([{ block: true }, { block: true }, { block: true }]);
  });
});

describe("the command", () => {
  it("refuses a level that does not exist, listing the levels", async () => {
    const { warnings, setLevel } = await startShannon();

    await setLevel("everything");

    for (const level of LEVELS) expect(warnings.join("\n")).toContain(level);
  });

  it("offers subcommands that work as you type", async () => {
    const { pi, warnings, runCommand } = await startShannon();

    const offered = pi.listCompletions(COMMAND, "");
    for (const subcommand of offered) await runCommand(subcommand);

    expect({ offered: offered.length > 0, warnings }).toEqual({ offered: true, warnings: [] });
  });

  it("narrows the subcommands to what was typed", async () => {
    const { pi } = await startShannon();
    const all = pi.listCompletions(COMMAND, "");
    const typed = all[0].slice(0, 3);

    const offered = pi.listCompletions(COMMAND, typed);

    expect(offered).toEqual(all.filter((subcommand) => subcommand.startsWith(typed)));
    expect(offered.length).toBeLessThan(all.length);
  });

  it("refuses a value given without its setting", async () => {
    const { warnings, callSubagent, runCommand } = await startShannon();

    await runCommand("off");

    expect(warnings).toHaveLength(1);
    expect(await callSubagent({ agent: RESEARCHER, task: "survey the code" })).toBeUndefined();
  });

  it("says the level was not saved when the user's file is broken", async () => {
    const { warnings, setLevel } = await startShannon({ user: "{ level:" });
    const before = warnings.length;

    await setLevel("off");

    expect(warnings.length).toBeGreaterThan(before);
  });

  it("keeps the level for the next session", async () => {
    const { setLevel, restart } = await startShannon();

    await setLevel("off");
    const { callSubagent } = await restart();

    expect(await callSubagent({ agent: RESEARCHER, task: "survey the code" })).toMatchObject({
      block: true,
    });
  });

  it("shows the level when given nothing", async () => {
    const { warnings, runCommand } = await startShannon({
      user: JSON.stringify({ level: "research" }),
    });

    await runCommand("");

    expect(warnings).toEqual([expect.stringContaining("research")]);
    expect(warnings.join("\n")).not.toContain("max");
  });

  it("leaves a level the project sets, naming the project's file", async () => {
    const { paths, warnings, callSubagent, setLevel } = await startShannon({
      project: JSON.stringify({ level: "research" }),
    });

    await setLevel("off");

    expect(warnings.join("\n")).toContain(paths.project);
    expect(await callSubagent({ agent: RESEARCHER, task: "survey the code" })).toBeUndefined();
  });

  it("turns writes off at once", async () => {
    const { callSubagent, setWrites } = await startShannon();

    await setWrites("off");

    expect(await callSubagent({ agent: WRITER, task: "rename the flag" })).toMatchObject({
      block: true,
    });
  });

  it("sets the level at once", async () => {
    const { callSubagent, setLevel } = await startShannon();

    await setLevel("off");

    expect(await callSubagent({ agent: RESEARCHER, task: "survey the code" })).toMatchObject({
      block: true,
    });
  });
});

describe("a test run that fails unexpectedly at max", () => {
  it("keeps the failure and says why when the diagnosis cannot run", async () => {
    const { finishTestRun } = await startShannon({}, async () => ({
      stdout: "",
      stderr: "claude: command not found",
      code: 127,
    }));

    const answer = await finishTestRun();

    expect(answer).toContain(FAILED.text);
    expect(answer).toContain("claude: command not found");
  });

  it("lets the diagnosis run only the failing runner's command", async () => {
    const claude = claudeSpy("the cause");
    const { finishTestRun } = await startShannon({}, claude.exec);

    await finishTestRun({
      ...FAILED.failure,
      command: ["npm", "test", "--", "-t", "adds, then rounds"],
    });

    expect(claude.calls[0].filter((arg) => arg.startsWith("Bash"))).toEqual([
      "Bash(npm test -- -t 'adds, then rounds')",
    ]);
  });

  it("says so when the diagnosis prints nothing", async () => {
    const { finishTestRun } = await startShannon({}, claudeSpy(" \n").exec);

    expect((await finishTestRun())?.trim()).not.toBe(FAILED.text);
  });

  it("is left alone when the agent expected it", async () => {
    const claude = claudeSpy("the cause");
    const { finishTestRun } = await startShannon({}, claude.exec);

    const answer = await finishTestRun({ ...FAILED.failure, isExpected: true });

    expect({ answer, calls: claude.calls }).toEqual({ answer: undefined, calls: [] });
  });

  it("comes back with the cause found", async () => {
    const { finishTestRun } = await startShannon(
      {},
      claudeSpy("add() rounds before it sums\n").exec,
    );

    expect(await finishTestRun()).toBe(`${FAILED.text}\n\nadd() rounds before it sums`);
  });

  it("is left alone below max", async () => {
    const claude = claudeSpy("the cause");
    const { finishTestRun } = await startShannon(
      { user: JSON.stringify({ level: "research" }) },
      claude.exec,
    );

    const answer = await finishTestRun();

    expect({ answer, calls: claude.calls }).toEqual({ answer: undefined, calls: [] });
  });
});

describe("a failure the agent was told of by itself", () => {
  it("is followed by the cause found", async () => {
    const { pi, announceFailure } = await startShannon({}, claudeSpy("the lockfile is stale").exec);

    announceFailure();

    await vi.waitFor(() => expect(pi.sent).toHaveLength(1));
    expect(pi.sent[0][0]).toMatchObject({
      content: expect.stringContaining("the lockfile is stale"),
    });
  });

  it("waits for the diagnosis already running on the same thing", async () => {
    let running = 0;
    const { announceFailure } = await startShannon({}, () => new Promise(() => running++));

    announceFailure();
    announceFailure();

    expect(running).toBe(1);
  });

  it("is not followed up below max", async () => {
    const claude = claudeSpy("the cause");
    const { announceFailure } = await startShannon(
      { user: JSON.stringify({ level: "research" }) },
      claude.exec,
    );

    announceFailure();

    expect(claude.calls).toEqual([]);
  });
});

describe("the system prompt", () => {
  const RULES = "You are Shannon.";

  it("gains the agents to delegate to at max", async () => {
    const { startTurn } = await startShannon();

    const prompt = await startTurn(RULES);

    expect(prompt?.startsWith(RULES)).toBe(true);
    expect(prompt).toContain(RESEARCHER);
  });

  it("leaves the writer out when writes are off", async () => {
    const { startTurn } = await startShannon({ user: JSON.stringify({ writes: false }) });

    expect(await startTurn(RULES)).not.toContain(WRITER);
  });

  it("is left as it is below max", async () => {
    const { startTurn } = await startShannon({ user: JSON.stringify({ level: "research" }) });

    expect(await startTurn(RULES)).toBeUndefined();
  });
});

describe("with writes off", () => {
  it("blocks the writer and lets the researcher run", async () => {
    const { callSubagent } = await startShannon({ user: JSON.stringify({ writes: false }) });

    expect({
      writer: await callSubagent({ agent: WRITER, task: "rename the flag" }),
      researcher: await callSubagent({ agent: RESEARCHER, task: "survey the code" }),
    }).toMatchObject({ writer: { block: true }, researcher: undefined });
  });
});
