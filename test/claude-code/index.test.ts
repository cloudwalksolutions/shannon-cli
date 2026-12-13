import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import defaults from "../../cmd/agent/extensions/claude-code/defaults.json" with { type: "json" };
import claudeCode from "../../cmd/agent/extensions/claude-code/index.ts";
import { spyPi } from "../extension.ts";

type Written = { user?: string; project?: string };

function writeSettings(folder: string, text?: string) {
  const path = join(folder, "claude-code.json");
  if (text === undefined) return path;
  mkdirSync(folder, { recursive: true });
  writeFileSync(path, text);
  return path;
}

async function startShannon(written: Written = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "project-"));
  const agentDir = mkdtempSync(join(tmpdir(), "agent-"));
  const paths = {
    user: writeSettings(agentDir, written.user),
    project: writeSettings(join(cwd, ".shannon"), written.project),
  };
  const pi = spyPi();
  claudeCode(pi.api, { cwd, agentDir });
  const warnings: string[] = [];
  await pi.startSession({ ui: { notify: (text: string) => warnings.push(text) } });
  const callSubagent = (input: object) =>
    pi.handlerOf<(event: object) => Promise<unknown>>("tool_call")({ toolName: "subagent", input });
  return { pi, paths, warnings, callSubagent };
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

describe("with Claude Code writes off", () => {
  it("blocks the writer and lets the researcher run", async () => {
    const { callSubagent } = await startShannon({ user: JSON.stringify({ writes: false }) });

    expect({
      writer: await callSubagent({ agent: WRITER, task: "rename the flag" }),
      researcher: await callSubagent({ agent: RESEARCHER, task: "survey the code" }),
    }).toMatchObject({ writer: { block: true }, researcher: undefined });
  });
});
