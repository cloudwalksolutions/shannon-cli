import { type Static, type TObject, Type } from "typebox";
import { type AgentTool, DEFAULT_LOG_LINES, takeLastLines } from "./program-tools.ts";
import type { TestRunners } from "./test-runners.ts";

const NameParams = Type.Object({
  name: Type.String({ description: "The test runner's name, as list_test_runners gives it" }),
});

const RunParams = Type.Object({
  ...NameParams.properties,
  expectedFailure: Type.Optional(
    Type.String({
      description:
        "The name of the one test you expect to fail, as the runner prints it. Give it when the run should be red because that test's behaviour is not written yet.",
    }),
  ),
});

export function buildTestRunnerTools(runners: TestRunners): AgentTool[] {
  const run = async ({ name, expectedFailure }: Static<typeof RunParams>) => {
    const runner = runners.all?.find((candidate) => candidate.name === name);
    const names = (runners.all ?? []).map((other) => other.name).join(", ");
    if (!runner) return `There is no test runner called ${name}. The test runners are: ${names}`;
    if (runner.isBusy) {
      return `${name} is already running; it shows in the Tests panel, and list_test_runners says how it ended`;
    }
    await runners.runForAgent(runner);
    if (runner.status === "pass") return `${name} passed`;
    const output = runner.readOutput() ?? "";
    const expected = expectedFailure?.trim();
    const isExpected = !!expected && output.includes(expected);
    const failure = { name, command: runner.toDefinition().command, report: runner.buildReport(), isExpected };
    return {
      text: `${name} failed. What it printed last:\n${takeLastLines(output, DEFAULT_LOG_LINES)}`,
      details: { failure },
    };
  };
  const tools: AgentTool<TObject>[] = [
    {
      name: "list_test_runners",
      description: "List the project's test runners from .shannon/test-runners: how each last did and its command.",
      parameters: Type.Object({}),
      execute: async () => {
        if (!runners.all) return "This project has no .shannon/test-runners.yaml, so there are no test runners to run.";
        return runners.all
          .map((runner) => `${runner.name}: ${runner.status}, runs: ${runner.quoteCommand()}`)
          .join("\n");
      },
    },
    {
      name: "run_test_runner",
      description:
        "Run one of the project's test runners to its end, in the Tests panel where the user can follow it. Answers whether it passed, and what it printed last when it did not.",
      parameters: RunParams,
      execute: run,
    },
  ];
  return tools;
}
