import "./to-be-refused.ts";
import { describe, expect, it, vi } from "vitest";
import defaults from "../../cmd/agent/extensions/claude-code/defaults.json" with { type: "json" };
import { MAX, OFF, RESEARCH } from "../../cmd/agent/extensions/claude-code/policy.ts";
import {
  buildFailure,
  RUN_OUTPUT,
  Shannon,
  spyClaude,
  spyHangingClaude,
  stubClaude,
} from "./shannon.ts";

const { researcher: RESEARCHER, writer: WRITER } = defaults.agents;

const NOT_JSON = "{";

const NO_SUCH_VALUE = "everything";

describe("Claude Code's settings", () => {
  it("warn of a file that is not JSON, naming it", async () => {
    const shannon = await Shannon.start({ user: NOT_JSON });

    expect(shannon.warnings.join("\n")).toContain(shannon.files.user.path);
  });

  it("warn of a level that does not exist, naming the file", async () => {
    const shannon = await Shannon.start({ user: { level: NO_SUCH_VALUE } });

    expect(shannon.warnings.join("\n")).toContain(shannon.files.user.path);
  });

  it("warn of a project file that is not JSON, naming it", async () => {
    const shannon = await Shannon.start({ project: NOT_JSON });

    expect(shannon.warnings.join("\n")).toContain(shannon.files.project.path);
  });

  it("take the project's level over the user's", async () => {
    const shannon = await Shannon.start({ user: { level: MAX }, project: { level: OFF } });

    expect(await shannon.handTaskTo(RESEARCHER)).toBeRefused();
  });
});

describe("Claude Code, turned off", () => {
  const survey = { agent: RESEARCHER, task: "survey the code" };
  const scout = { agent: "scout", task: "find the callers" };

  it("refuses a task handed to the researcher", async () => {
    const shannon = await Shannon.start({ user: { level: OFF } });

    expect(await shannon.handTaskTo(RESEARCHER)).toBeRefused();
  });

  it("refuses a task handed to the writer", async () => {
    const shannon = await Shannon.start({ user: { level: OFF } });

    expect(await shannon.handTaskTo(WRITER)).toBeRefused();
  });

  it("refuses the researcher among parallel tasks", async () => {
    const shannon = await Shannon.start({ user: { level: OFF } });

    expect(await shannon.callSubagent({ tasks: [scout, survey] })).toBeRefused();
  });

  it("refuses the researcher among chain steps", async () => {
    const shannon = await Shannon.start({ user: { level: OFF } });

    expect(await shannon.callSubagent({ chain: [scout, survey] })).toBeRefused();
  });

  it("refuses the researcher among a chain's parallel steps", async () => {
    const shannon = await Shannon.start({ user: { level: OFF } });
    const parallelStep = { parallel: [scout, survey] };

    expect(await shannon.callSubagent({ chain: [scout, parallelStep] })).toBeRefused();
  });
});

describe("Claude Code, with writes off", () => {
  it("refuses the writer", async () => {
    const shannon = await Shannon.start({ user: { writes: false } });

    expect(await shannon.handTaskTo(WRITER)).toBeRefused();
  });

  it("lets the researcher run", async () => {
    const shannon = await Shannon.start({ user: { writes: false } });

    expect(await shannon.handTaskTo(RESEARCHER)).not.toBeRefused();
  });
});

describe("the claude-code command", () => {
  it("refuses a value that does not exist, listing the subcommands", async () => {
    const shannon = await Shannon.start();
    const subcommands = shannon.listCompletions("");
    const typed = subcommands[0].replace(/\S+$/, NO_SUCH_VALUE);

    await shannon.type(typed);

    for (const subcommand of subcommands) expect(shannon.warnings.join("\n")).toContain(subcommand);
  });

  it("warns of a value given without its setting", async () => {
    const shannon = await Shannon.start();

    await shannon.type(OFF);

    expect(shannon.warnings).toHaveLength(1);
  });

  it("changes nothing for a value given without its setting", async () => {
    const shannon = await Shannon.start();

    await shannon.type(OFF);

    expect(await shannon.handTaskTo(RESEARCHER)).not.toBeRefused();
  });

  it("offers subcommands as you type", async () => {
    const shannon = await Shannon.start();

    expect(shannon.listCompletions("")).not.toEqual([]);
  });

  it("offers only subcommands that work", async () => {
    const shannon = await Shannon.start();

    for (const subcommand of shannon.listCompletions("")) await shannon.type(subcommand);

    expect(shannon.warnings).toEqual([]);
  });

  it("narrows the subcommands to what was typed", async () => {
    const shannon = await Shannon.start();
    const all = shannon.listCompletions("");
    const typed = all[0].slice(0, 3);

    const offered = shannon.listCompletions(typed);

    expect(offered).toEqual(all.filter((subcommand) => subcommand.startsWith(typed)));
    expect(offered.length).toBeLessThan(all.length);
  });

  it("says the level was not saved when the user's file is broken", async () => {
    const shannon = await Shannon.start({ user: NOT_JSON });
    const warningsAtStart = shannon.warnings.length;

    await shannon.change({ level: OFF });

    expect(shannon.warnings.length).toBeGreaterThan(warningsAtStart);
  });

  it("keeps the level for the next session", async () => {
    const shannon = await Shannon.start();

    await shannon.change({ level: OFF });
    const next = await shannon.restart();

    expect(await next.handTaskTo(RESEARCHER)).toBeRefused();
  });

  it("shows the level when given nothing", async () => {
    const shannon = await Shannon.start({ user: { level: RESEARCH } });

    await shannon.type("");

    expect(shannon.notes).toEqual([expect.stringContaining(RESEARCH)]);
    expect(shannon.notes.join("\n")).not.toContain(MAX);
  });

  it("leaves a level the project sets", async () => {
    const shannon = await Shannon.start({ project: { level: RESEARCH } });

    await shannon.change({ level: OFF });

    expect(await shannon.handTaskTo(RESEARCHER)).not.toBeRefused();
  });

  it("names the project's file that sets the level", async () => {
    const shannon = await Shannon.start({ project: { level: RESEARCH } });

    await shannon.change({ level: OFF });

    expect(shannon.warnings.join("\n")).toContain(shannon.files.project.path);
  });

  it("turns writes off at once", async () => {
    const shannon = await Shannon.start();

    await shannon.change({ writes: false });

    expect(await shannon.handTaskTo(WRITER)).toBeRefused();
  });

  it("sets the level at once", async () => {
    const shannon = await Shannon.start();

    await shannon.change({ level: OFF });

    expect(await shannon.handTaskTo(RESEARCHER)).toBeRefused();
  });
});

describe("a test run that fails unexpectedly, with Claude Code at max", () => {
  const NOT_INSTALLED = "claude: command not found";

  it("keeps the failure when the diagnosis cannot run", async () => {
    const claude = stubClaude("", { stderr: NOT_INSTALLED, code: 127 });
    const shannon = await Shannon.start({ claude });

    expect(await shannon.finishTestRun()).toContain(RUN_OUTPUT);
  });

  it("says why the diagnosis could not run", async () => {
    const claude = stubClaude("", { stderr: NOT_INSTALLED, code: 127 });
    const shannon = await Shannon.start({ claude });

    expect(await shannon.finishTestRun()).toContain(NOT_INSTALLED);
  });

  it("lets the diagnosis run only the failing runner's command", async () => {
    const claude = spyClaude("the cause");
    const shannon = await Shannon.start({ claude: claude.exec });
    const command = ["npm", "test", "--", "-t", "adds, then rounds"];

    await shannon.finishTestRun(buildFailure({ command }));

    const allowedCommands = claude.calls[0].filter((arg) => arg.startsWith("Bash"));
    expect(allowedCommands).toEqual(["Bash(npm test -- -t 'adds, then rounds')"]);
  });

  it("says so when the diagnosis prints nothing", async () => {
    const shannon = await Shannon.start({ claude: stubClaude(" \n") });

    const answer = await shannon.finishTestRun();

    expect(answer?.trim()).not.toBe(RUN_OUTPUT);
  });

  it("is left alone when the agent expected it", async () => {
    const claude = spyClaude("the cause");
    const shannon = await Shannon.start({ claude: claude.exec });

    const answer = await shannon.finishTestRun(buildFailure({ isExpected: true }));

    expect(answer).toBeUndefined();
    expect(claude.calls).toEqual([]);
  });

  it("is left alone below max", async () => {
    const claude = spyClaude("the cause");
    const shannon = await Shannon.start({ user: { level: RESEARCH }, claude: claude.exec });

    const answer = await shannon.finishTestRun();

    expect(answer).toBeUndefined();
    expect(claude.calls).toEqual([]);
  });

  it("comes back with the cause found", async () => {
    const shannon = await Shannon.start({ claude: stubClaude("add() rounds before it sums\n") });

    const answer = await shannon.finishTestRun();

    expect(answer).toBe(`${RUN_OUTPUT}\n\nadd() rounds before it sums`);
  });
});

describe("a failure the agent was told of by itself", () => {
  it("waits for the diagnosis already running on the same thing", async () => {
    const claude = spyHangingClaude();
    const shannon = await Shannon.start({ claude: claude.exec });

    shannon.announce();
    shannon.announce();

    expect(claude.calls).toHaveLength(1);
  });

  it("is not followed up below max", async () => {
    const claude = spyClaude("the cause");
    const shannon = await Shannon.start({ user: { level: RESEARCH }, claude: claude.exec });

    shannon.announce();

    expect(claude.calls).toEqual([]);
  });

  it("is followed by the cause found", async () => {
    const shannon = await Shannon.start({ claude: stubClaude("the lockfile is stale") });

    shannon.announce();

    await vi.waitFor(() => expect(shannon.followUps).toHaveLength(1));
    expect(shannon.followUps[0]).toContain("the lockfile is stale");
  });
});

describe("what the system prompt says of Claude Code", () => {
  const RULES = "You are Shannon.";

  it("is left as it is below max", async () => {
    const shannon = await Shannon.start({ user: { level: RESEARCH } });

    expect(await shannon.startTurn(RULES)).toBeUndefined();
  });

  it("leaves the writer out when writes are off", async () => {
    const shannon = await Shannon.start({ user: { writes: false } });

    expect(await shannon.startTurn(RULES)).not.toContain(WRITER);
  });

  it("keeps its rules at max", async () => {
    const shannon = await Shannon.start();

    const prompt = await shannon.startTurn(RULES);

    expect(prompt?.startsWith(RULES)).toBe(true);
  });

  it("names the researcher at max", async () => {
    const shannon = await Shannon.start();

    expect(await shannon.startTurn(RULES)).toContain(RESEARCHER);
  });
});
