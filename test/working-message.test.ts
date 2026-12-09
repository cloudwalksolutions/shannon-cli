import { describe, expect, it } from "vitest";
import workingMessage from "../cmd/agent/extensions/working-message.ts";
import { pluggedIn } from "./extension.ts";

type Step = (event: { toolCallId?: string; toolName?: string; args?: object; isError?: boolean }, ctx: unknown) => void;

const INTERRUPTS = "escape";

function anAgentAtWork() {
  const pi = pluggedIn((api) => workingMessage(api, () => INTERRUPTS));
  const shown: (string | undefined)[] = [];
  const said: (string | undefined)[] = [];
  const show = (message?: string) => {
    shown.push(message);
    said.push(message?.replace(` (${INTERRUPTS} to interrupt)`, ""));
  };
  const ctx = { ui: { setWorkingMessage: show } };
  let calls = 0;
  const does = (toolName: string, args: object, isError = false) => {
    const toolCallId = `call-${calls++}`;
    pi.handlerOf<Step>("tool_execution_start")({ toolCallId, toolName, args }, ctx);
    const whileItRan = said.at(-1);
    pi.handlerOf<Step>("tool_execution_end")({ toolCallId, toolName, isError }, ctx);
    return whileItRan;
  };
  return {
    said,
    shown,
    turnStarts: () => pi.handlerOf<Step>("turn_start")({}, ctx),
    agentEnds: () => pi.handlerOf<Step>("agent_end")({}, ctx),
    sessionStarts: () => pi.handlerOf<Step>("session_start")({}, ctx),
    reads: (path: string) => does("read", { path }),
    searches: (pattern: string) => does("grep", { pattern }),
    edits: (path: string) => does("edit", { path }),
    writes: (path: string) => does("write", { path }),
    runs: (command: string, { failing = false } = {}) => does("bash", { command }, failing),
    uses: (tool: string) => does(tool, {}),
  };
}

describe("the line that says where the agent is in its work", () => {
  it("says it is exploring while it reads and searches, and working while it uses a tool it knows nothing of", () => {
    const agent = anAgentAtWork();

    expect([agent.reads("cmd/root.go"), agent.searches("func main"), agent.uses("list_programs")]).toEqual([
      "Exploring",
      "Exploring",
      "Working",
    ]);
  });

  it("says it is only changing things while it edits code with no test written or run", () => {
    const agent = anAgentAtWork();

    expect([agent.edits("cmd/root.go"), agent.writes("README.md"), agent.runs("git status")]).toEqual([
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
    expect(anAgentAtWork().edits(path)).toBe("Red: writing a failing test");
  });

  it.each(["src/latest.ts", "cmd/contest.go", "docs/inspect.md"])(
    "takes %s for code, not for a test, though its name has test or spec in it",
    (path) => {
      expect(anAgentAtWork().edits(path)).toBe("Changing things");
    },
  );

  it("goes round the loop: sees the new test fail, makes it pass, runs the tests, then cleans up under green", () => {
    const agent = anAgentAtWork();

    expect([
      agent.edits("test/server.test.ts"),
      agent.runs("npx vitest run test/server.test.ts", { failing: true }),
      agent.edits("src/server.ts"),
      agent.runs("npm test"),
      agent.edits("src/server.ts"),
      agent.runs("go test ./..."),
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
    const [cleaningUp, fixing] = [anAgentAtWork(), anAgentAtWork()];
    cleaningUp.runs("yarn test");
    cleaningUp.edits("src/server.ts");
    cleaningUp.runs("yarn test", { failing: true });

    const beforeAnyTest = fixing.runs("make test", { failing: true });

    expect([cleaningUp.edits("src/server.ts"), beforeAnyTest, fixing.edits("src/server.ts")]).toEqual([
      "Refactor: getting back to green",
      "Running the tests",
      "Green: making it pass",
    ]);
  });

  it("takes a command that only names a test file for no test run", () => {
    const agent = anAgentAtWork();
    agent.edits("test/server.test.ts");

    expect(agent.runs("cat test/server.test.ts", { failing: true })).toBe("Working");
  });

  it("stays where it was in the loop when the next request comes, and is outside it again in a new session", () => {
    const agent = anAgentAtWork();
    agent.runs("npm test");
    agent.agentEnds();

    const onTheNextRequest = agent.edits("src/server.ts");
    agent.sessionStarts();

    expect([onTheNextRequest, agent.edits("src/server.ts")]).toEqual([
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
    const agent = anAgentAtWork();
    agent.edits("test/server.test.ts");

    expect([agent.runs(gate, { failing: true }), agent.edits("src/server.ts")]).toEqual([
      "Checking: running the gates",
      "Green: making it pass",
    ]);
  });

  it("says it is thinking when a turn starts and between steps, and hands the line back when the agent is done", () => {
    const agent = anAgentAtWork();

    agent.turnStarts();
    agent.reads("cmd/root.go");
    agent.agentEnds();

    expect(agent.said).toEqual(["Thinking", "Exploring", "Thinking", undefined]);
  });

  it("ends what it says with the key that interrupts the agent", () => {
    const agent = anAgentAtWork();

    agent.turnStarts();

    expect(agent.shown).toEqual([`Thinking (${INTERRUPTS} to interrupt)`]);
  });
});
