import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import defaults from "../../cmd/agent/extensions/claude-code/defaults.json" with { type: "json" };
import claudeCode, { COMMAND } from "../../cmd/agent/extensions/claude-code/index.ts";
import { LEVELS } from "../../cmd/agent/extensions/claude-code/use.ts";
import { spyPi } from "../extension.ts";

type Written = { user?: string; project?: string };

function writeSettings(folder: string, text?: string) {
  const path = join(folder, "claude-code.json");
  if (text === undefined) return path;
  mkdirSync(folder, { recursive: true });
  writeFileSync(path, text);
  return path;
}

function startShannon(written: Written = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "project-"));
  const agentDir = mkdtempSync(join(tmpdir(), "agent-"));
  const paths = {
    user: writeSettings(agentDir, written.user),
    project: writeSettings(join(cwd, ".shannon"), written.project),
  };
  return startSession({ cwd, agentDir }, paths);
}

type Folders = { cwd: string; agentDir: string };

async function startSession({ cwd, agentDir }: Folders, paths: Required<Written>) {
  const pi = spyPi();
  claudeCode(pi.api, { cwd, agentDir });
  const warnings: string[] = [];
  const ctx = { ui: { notify: (text: string) => warnings.push(text) } };
  await pi.startSession(ctx);
  const callSubagent = (input: object) =>
    pi.handlerOf<(event: object) => Promise<unknown>>("tool_call")({ toolName: "subagent", input });
  const runCommand = (args: string) => pi.runCommand(COMMAND, args, ctx);
  const restart = () => startSession({ cwd, agentDir }, paths);
  return { pi, paths, warnings, callSubagent, runCommand, restart };
}

const { researcher: RESEARCHER, writer: WRITER } = defaults.agents;

describe("the Claude Code settings", () => {
  it("warn of a file that is not JSON, naming it", async () => {
    const { paths, warnings } = await startShannon({ user: "{ level:" });

    expect(warnings.join("\n")).toContain(paths.user);
  });

  it("warn of a level that does not exist, naming the file", async () => {
    const { paths, warnings } = await startShannon({ user: JSON.stringify({ level: "everything" }) });

    expect(warnings.join("\n")).toContain(paths.user);
  });

  it("take the project's level over the user's", async () => {
    const { callSubagent } = await startShannon({
      user: JSON.stringify({ level: "max" }),
      project: JSON.stringify({ level: "off" }),
    });

    expect(await callSubagent({ agent: RESEARCHER, task: "survey the code" })).toMatchObject({ block: true });
  });

  it("warn of a project file that is not JSON, naming it", async () => {
    const { paths, warnings } = await startShannon({ project: "[" });

    expect(warnings.join("\n")).toContain(paths.project);
  });
});

describe("with Claude Code off", () => {
  it("blocks a task handed to a Claude Code agent", async () => {
    const { callSubagent } = await startShannon({ user: JSON.stringify({ level: "off" }) });

    expect(await callSubagent({ agent: RESEARCHER, task: "survey the code" })).toMatchObject({ block: true });
  });

  it("blocks a task handed to the Claude Code writer", async () => {
    const { callSubagent } = await startShannon({ user: JSON.stringify({ level: "off" }) });

    expect(await callSubagent({ agent: WRITER, task: "rename the flag" })).toMatchObject({ block: true });
  });

  it("blocks a Claude Code agent among parallel tasks or chain steps", async () => {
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

describe("the Claude Code command", () => {
  it("refuses a level that does not exist, listing the levels", async () => {
    const { warnings, runCommand } = await startShannon();

    await runCommand("everything");

    for (const level of LEVELS) expect(warnings.join("\n")).toContain(level);
  });

  it("says the level was not saved when the user's file is broken", async () => {
    const { warnings, runCommand } = await startShannon({ user: "{ level:" });
    const before = warnings.length;

    await runCommand("off");

    expect(warnings.length).toBeGreaterThan(before);
  });

  it("keeps the level for the next session", async () => {
    const { runCommand, restart } = await startShannon();

    await runCommand("off");
    const { callSubagent } = await restart();

    expect(await callSubagent({ agent: RESEARCHER, task: "survey the code" })).toMatchObject({ block: true });
  });

  it("shows the level when given nothing", async () => {
    const { warnings, runCommand } = await startShannon({ user: JSON.stringify({ level: "research" }) });

    await runCommand("");

    expect(warnings).toEqual([expect.stringContaining("research")]);
    expect(warnings.join("\n")).not.toContain("max");
  });

  it("leaves a level the project sets, naming the project's file", async () => {
    const { paths, warnings, callSubagent, runCommand } = await startShannon({
      project: JSON.stringify({ level: "research" }),
    });

    await runCommand("off");

    expect(warnings.join("\n")).toContain(paths.project);
    expect(await callSubagent({ agent: RESEARCHER, task: "survey the code" })).toBeUndefined();
  });

  it("turns writes off at once", async () => {
    const { callSubagent, runCommand } = await startShannon();

    await runCommand("writes off");

    expect(await callSubagent({ agent: WRITER, task: "rename the flag" })).toMatchObject({ block: true });
  });

  it("sets the level at once", async () => {
    const { callSubagent, runCommand } = await startShannon();

    await runCommand("off");

    expect(await callSubagent({ agent: RESEARCHER, task: "survey the code" })).toMatchObject({ block: true });
  });
});

describe("with Claude Code writes off", () => {
  it("blocks the writer and lets the researcher run", async () => {
    const { callSubagent } = await startShannon({ user: JSON.stringify({ writes: false }) });

    expect({
      writer: await callSubagent({ agent: WRITER, task: "rename the flag" }),
      researcher: await callSubagent({ agent: RESEARCHER, task: "survey the code" }),
    }).toMatchObject({ writer: { block: true }, researcher: undefined });
  });
});
