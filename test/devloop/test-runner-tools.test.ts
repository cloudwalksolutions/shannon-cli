import { describe, expect, it } from "vitest";
import { toToolAnswer } from "../../cmd/agent/extensions/devloop/program-tools.ts";
import type { RunnerDefinition, RunResult } from "../../cmd/agent/extensions/devloop/runners.ts";
import { buildTestRunnerTools } from "../../cmd/agent/extensions/devloop/test-runner-tools.ts";
import { TestRunners } from "../../cmd/agent/extensions/devloop/test-runners.ts";
import { fakeRunnersFile, JEST, spyReports } from "./panels.ts";

type Given = {
  definitions?: RunnerDefinition[];
  result?: RunResult;
  run?: () => Promise<RunResult>;
};

function buildTools(given: Given = {}) {
  const { reports, told } = spyReports();
  const file = fakeRunnersFile("definitions" in given ? given.definitions : [JEST]);
  const runners = new TestRunners(file.load().definitions, {
    run:
      given.run ??
      (async (): Promise<RunResult> => given.result ?? { status: "pass", output: "", ms: 0 }),
    reports,
    redraw: () => {},
    file,
  });
  const tools = buildTestRunnerTools(runners);
  const answerWith = async (name: string, params: object) => {
    const tool = tools.find((candidate) => candidate.name === name);
    if (!tool) throw new Error(`no tool called ${name}`);
    return toToolAnswer(await tool.execute(params as never));
  };
  const callTool = async (name: string, params: object = {}) =>
    (await answerWith(name, params)).text;
  const readDetails = async (name: string, params: object = {}) =>
    (await answerWith(name, params)).details;
  return { runners, told, callTool, readDetails };
}

describe("the tools the agent has for a project's test runners", () => {
  it("say there is nothing to list while the project has no file saying how it is tested", async () => {
    expect(await buildTools({ definitions: undefined }).callTool("list_test_runners")).toBe(
      "This project has no .shannon/test-runners.yaml, so there are no test runners to run.",
    );
  });

  it("name the runners there are when asked to run one there is not", async () => {
    const { callTool } = buildTools({
      definitions: [JEST, { name: "lint", command: ["npm", "run", "lint"] }],
    });

    expect(await callTool("run_test_runner", { name: "unit" })).toBe(
      "There is no test runner called unit. The test runners are: jest, lint",
    );
  });

  it("run a runner to its end, say it passed, and list each runner with how it last did and what it runs", async () => {
    const { callTool } = buildTools({
      definitions: [JEST, { name: "lint", command: ["npm", "run", "lint"] }],
    });

    const answer = await callTool("run_test_runner", { name: "jest" });

    expect({ answer, listed: await callTool("list_test_runners") }).toEqual({
      answer: "jest passed",
      listed: "jest: pass, runs: npx jest\nlint: idle, runs: npm run lint",
    });
  });

  it("say a runner is already running, from the panel, instead of running it again", async () => {
    let runs = 0;
    const { callTool, runners } = buildTools({ run: () => new Promise(() => runs++) });
    void runners.run(runners.all?.[0] as never);

    const answer = await callTool("run_test_runner", { name: "jest" });

    expect({ answer, runs }).toEqual({
      answer:
        "jest is already running; it shows in the Tests panel, and list_test_runners says how it ended",
      runs: 1,
    });
  });

  it("answer with what a failing runner printed last, leaving it failed in the panel and telling the agent only once", async () => {
    const { callTool, runners, told } = buildTools({
      result: {
        status: "fail",
        output: "PASS a.test.ts\nFAIL b.test.ts\n  expected 2, got 3\n",
        ms: 1200,
      },
    });

    const answer = await callTool("run_test_runner", { name: "jest" });

    expect({ answer, status: runners.all?.[0].status, told }).toEqual({
      answer:
        "jest failed. What it printed last:\nPASS a.test.ts\nFAIL b.test.ts\n  expected 2, got 3",
      status: "fail",
      told: [],
    });
  });

  it("hand back a failing run as data", async () => {
    const { readDetails } = buildTools({
      result: { status: "fail", output: "FAIL b.test.ts\n", ms: 1200 },
    });

    expect(await readDetails("run_test_runner", { name: JEST.name })).toMatchObject({
      failure: { name: JEST.name, command: JEST.command, isExpected: false },
    });
  });

  it("call a failure expected only when the named test is in the output", async () => {
    const { readDetails } = buildTools({
      result: { status: "fail", output: "FAIL adds two numbers\n", ms: 1200 },
    });
    const runExpecting = (expectedFailure: string) =>
      readDetails("run_test_runner", { name: JEST.name, expectedFailure });

    expect([await runExpecting("adds two numbers"), await runExpecting("subtracts")]).toMatchObject(
      [{ failure: { isExpected: true } }, { failure: { isExpected: false } }],
    );
  });

  it("never call a failure expected for a blank name", async () => {
    const { readDetails } = buildTools({
      result: { status: "fail", output: "FAIL adds two numbers\n", ms: 1200 },
    });

    expect(
      await readDetails("run_test_runner", { name: JEST.name, expectedFailure: " " }),
    ).toMatchObject({
      failure: { isExpected: false },
    });
  });
});
