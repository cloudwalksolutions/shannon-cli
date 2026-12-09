import { type ExtensionAPI, keyText } from "@earendil-works/pi-coding-agent";

const EXPLORES = ["read", "ls", "grep", "find"];

const CHANGES = ["edit", "write"];

type Tool = { toolName: string; args?: { path?: string; command?: string } };

const A_TEST_FILE = /(^|[/._-])(tests?|specs?|e2e)([/._-]|$)/i;

const A_TEST_RUNNER = /\b(vitest|jest|mocha|pytest|ginkgo|rspec|cypress|playwright|phpunit)\b/;

const A_TOOLS_TEST_COMMAND =
  /\b(go|npm|yarn|pnpm|bun|cargo|deno|mvn|gradle|gradlew|dotnet|mix|swift|make|just|task)\s+(run\s+)?test/;

const isATestRun = (command: string) => A_TEST_RUNNER.test(command) || A_TOOLS_TEST_COMMAND.test(command);

const A_GATE = /\b(lint|typecheck|tsc|biome|eslint|golangci-lint|clippy|build|vet)\b/;

type Phase = "outside" | "red" | "green" | "refactor" | "broken";

const WHILE_THE_TESTS_RUN: Record<Phase, string> = {
  outside: "Running the tests",
  red: "Red: seeing it fail",
  green: "Green: running the tests",
  refactor: "Refactor: running the tests",
  broken: "Refactor: running the tests",
};

const WHILE_THE_CODE_CHANGES: Record<Phase, string> = {
  outside: "Changing things",
  red: "Green: making it pass",
  green: "Green: making it pass",
  refactor: "Refactor: cleaning up under green",
  broken: "Refactor: getting back to green",
};

const ONCE_THE_TESTS_FAIL: Record<Phase, Phase> = {
  outside: "red",
  red: "red",
  green: "green",
  refactor: "broken",
  broken: "broken",
};

class DevLoop {
  private phase: Phase = "outside";

  describe({ toolName, args }: Tool): string {
    if (EXPLORES.includes(toolName)) return "Exploring";
    if (CHANGES.includes(toolName)) return this.describeChangeTo(args?.path ?? "");
    if (toolName !== "bash") return "Working";
    const command = args?.command ?? "";
    if (isATestRun(command)) return WHILE_THE_TESTS_RUN[this.phase];
    return A_GATE.test(command) ? "Checking: running the gates" : "Working";
  }

  takeInTheEndOf({ toolName, args }: Tool, failed: boolean): void {
    if (toolName !== "bash" || !isATestRun(args?.command ?? "")) return;
    this.phase = failed ? ONCE_THE_TESTS_FAIL[this.phase] : "refactor";
  }

  private describeChangeTo(path: string): string {
    if (A_TEST_FILE.test(path)) {
      this.phase = "red";
      return "Red: writing a failing test";
    }
    if (this.phase === "red") this.phase = "green";
    return WHILE_THE_CODE_CHANGES[this.phase];
  }
}

type Says = { ui: { setWorkingMessage(message?: string): void } };

export default function (pi: ExtensionAPI, nameTheKeyThatInterrupts = () => keyText("app.interrupt")) {
  let loop = new DevLoop();
  let running: { id: string; tool: Tool; step: string }[] = [];
  const say = ({ ui }: Says) => {
    const doing = running.at(-1)?.step ?? "Thinking";
    ui.setWorkingMessage(`${doing} (${nameTheKeyThatInterrupts()} to interrupt)`);
  };

  pi.on("turn_start", (_event, ctx) => say(ctx));
  pi.on("tool_execution_start", (event, ctx) => {
    running.push({ id: event.toolCallId, tool: event, step: loop.describe(event) });
    say(ctx);
  });
  pi.on("tool_execution_end", ({ toolCallId, isError }, ctx) => {
    const ended = running.find((tool) => tool.id === toolCallId);
    if (ended) loop.takeInTheEndOf(ended.tool, isError);
    running = running.filter((tool) => tool !== ended);
    say(ctx);
  });
  pi.on("session_start", () => {
    loop = new DevLoop();
  });
  pi.on("agent_end", (_event, ctx) => {
    running = [];
    ctx.ui.setWorkingMessage();
  });
}
