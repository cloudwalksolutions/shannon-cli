import { describe, expect, it } from "vitest";
import workingMessage from "../cmd/agent/extensions/working-message.ts";
import { loadExtension } from "./extension.ts";

type Step = (event: { toolCallId?: string; toolName?: string; args?: object; isError?: boolean }, ctx: unknown) => void;

const INTERRUPTS = "escape";

function buildAgent() {
  const pi = loadExtension((api) => workingMessage(api, () => INTERRUPTS));
  const shown: (string | undefined)[] = [];
  const said: (string | undefined)[] = [];
  const setWorkingMessage = (message?: string) => {
    shown.push(message);
    said.push(message?.replace(` (${INTERRUPTS} to interrupt)`, ""));
  };
  const ctx = { ui: { setWorkingMessage } };
  let calls = 0;
  const runTool = (toolName: string, args: object, isError = false) => {
    const toolCallId = `call-${calls++}`;
    pi.handlerOf<Step>("tool_execution_start")({ toolCallId, toolName, args }, ctx);
    const messageWhileRunning = said.at(-1);
    pi.handlerOf<Step>("tool_execution_end")({ toolCallId, toolName, isError }, ctx);
    return messageWhileRunning;
  };
  return {
    said,
    shown,
    startTurn: () => pi.handlerOf<Step>("turn_start")({}, ctx),
    endAgent: () => pi.handlerOf<Step>("agent_end")({}, ctx),
    startSession: () => pi.handlerOf<Step>("session_start")({}, ctx),
    read: (path: string) => runTool("read", { path }),
    search: (pattern: string) => runTool("grep", { pattern }),
    edit: (path: string) => runTool("edit", { path }),
    write: (path: string) => runTool("write", { path }),
    run: (command: string, { failing = false } = {}) => runTool("bash", { command }, failing),
    use: (tool: string) => runTool(tool, {}),
  };
}

describe("the line that says where the agent is in its work", () => {
  it("says it is exploring while it reads and searches, and working while it uses a tool it knows nothing of", () => {
    const agent = buildAgent();

    expect([agent.read("cmd/root.go"), agent.search("func main"), agent.use("list_programs")]).toEqual([
      "Exploring",
      "Exploring",
      "Working",
    ]);
  });

  it("says it is only changing things while it edits code with no test written or run", () => {
    const agent = buildAgent();

    expect([agent.edit("cmd/root.go"), agent.write("README.md"), agent.run("git status")]).toEqual([
      "Changing things",
      "Changing things",
      "Working",
    ]);
  });

  it.each([
    "test/devloop/server.test.ts",
    "cmd/init_test.go",
    "tests/test_login.py",
    "spec/models/user_spec.rb",
    "e2e/panels.ts",
    "src/__tests__/App.tsx",
  ])("says it is in red, writing a failing test, while it edits the test file %s", (path) => {
    expect(buildAgent().edit(path)).toBe("Red: writing a failing test");
  });

  it.each(["src/latest.ts", "cmd/contest.go", "docs/inspect.md"])(
    "takes %s for code, not for a test, though its name has test or spec in it",
    (path) => {
      expect(buildAgent().edit(path)).toBe("Changing things");
    },
  );

  it("goes round the loop: sees the new test fail, makes it pass, runs the tests, then cleans up under green", () => {
    const agent = buildAgent();

    expect([
      agent.edit("test/server.test.ts"),
      agent.run("npx vitest run test/server.test.ts", { failing: true }),
      agent.edit("src/server.ts"),
      agent.run("npm test"),
      agent.edit("src/server.ts"),
      agent.run("go test ./..."),
    ]).toEqual([
      "Red: writing a failing test",
      "Red: seeing it fail",
      "Green: making it pass",
      "Green: running the tests",
      "Refactor: cleaning up under green",
      "Refactor: running the tests",
    ]);
  });

  it("says it is getting back to green when a clean-up breaks the tests, and takes tests that fail with none written as red", () => {
    const [cleaningUp, fixing] = [buildAgent(), buildAgent()];
    cleaningUp.run("yarn test");
    cleaningUp.edit("src/server.ts");
    cleaningUp.run("yarn test", { failing: true });

    const beforeAnyTest = fixing.run("make test", { failing: true });

    expect([cleaningUp.edit("src/server.ts"), beforeAnyTest, fixing.edit("src/server.ts")]).toEqual([
      "Refactor: getting back to green",
      "Running the tests",
      "Green: making it pass",
    ]);
  });

  it("takes a command that only names a test file for no test run", () => {
    const agent = buildAgent();
    agent.edit("test/server.test.ts");

    expect(agent.run("cat test/server.test.ts", { failing: true })).toBe("Working");
  });

  it("stays where it was in the loop when the next request comes, and is outside it again in a new session", () => {
    const agent = buildAgent();
    agent.run("npm test");
    agent.endAgent();

    const onTheNextRequest = agent.edit("src/server.ts");
    agent.startSession();

    expect([onTheNextRequest, agent.edit("src/server.ts")]).toEqual([
      "Refactor: cleaning up under green",
      "Changing things",
    ]);
  });

  it.each([
    "npm run lint",
    "npx tsc --noEmit",
    "golangci-lint run ./...",
    "npm run typecheck",
    "go build ./...",
    "go vet ./...",
  ])("says it is checking while it runs the gate %s, wherever it is in the loop", (gate) => {
    const agent = buildAgent();
    agent.edit("test/server.test.ts");

    expect([agent.run(gate, { failing: true }), agent.edit("src/server.ts")]).toEqual([
      "Checking: running the gates",
      "Green: making it pass",
    ]);
  });

  it("says it is thinking when a turn starts and between steps, and hands the line back when the agent is done", () => {
    const agent = buildAgent();

    agent.startTurn();
    agent.read("cmd/root.go");
    agent.endAgent();

    expect(agent.said).toEqual(["Thinking", "Exploring", "Thinking", undefined]);
  });

  it("ends what it says with the key that interrupts the agent", () => {
    const agent = buildAgent();

    agent.startTurn();

    expect(agent.shown).toEqual([`Thinking (${INTERRUPTS} to interrupt)`]);
  });
});
