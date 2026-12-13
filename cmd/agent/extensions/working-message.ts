import { type ExtensionAPI, keyText } from "@earendil-works/pi-coding-agent";

const READ_TOOLS = ["read", "ls", "grep", "find"];

const EDIT_TOOLS = ["edit", "write"];

const TEST_FILE_PATH = /(^|[/._-])(tests?|specs?|e2e)([/._-]|$)/i;

const TEST_RUNNER_NAME = /\b(vitest|jest|mocha|pytest|ginkgo|rspec|cypress|playwright|phpunit)\b/;

const TEST_SUBCOMMAND =
  /\b(go|npm|yarn|pnpm|bun|cargo|deno|mvn|gradle|gradlew|dotnet|mix|swift|make|just|task)\s+(run\s+)?test/;

const CHECK_COMMAND = /\b(lint|typecheck|tsc|biome|eslint|golangci-lint|clippy|build|vet)\b/;

type ToolCall = { toolName: string; args?: { path?: string; command?: string } };

type Activity = "read" | "editTest" | "editCode" | "runTests" | "runChecks" | "other";

function classifyTool({ toolName, args }: ToolCall): Activity {
  if (READ_TOOLS.includes(toolName)) return "read";
  if (EDIT_TOOLS.includes(toolName))
    return TEST_FILE_PATH.test(args?.path ?? "") ? "editTest" : "editCode";
  if (toolName !== "bash") return "other";
  const command = args?.command ?? "";
  if (TEST_RUNNER_NAME.test(command) || TEST_SUBCOMMAND.test(command)) return "runTests";
  return CHECK_COMMAND.test(command) ? "runChecks" : "other";
}

type Phase = "outside" | "red" | "green" | "refactor" | "broken";

const PHASE_AFTER_TESTS_FAIL: Record<Phase, Phase> = {
  outside: "red",
  red: "red",
  green: "green",
  refactor: "broken",
  broken: "broken",
};

class TddCycle {
  phase: Phase = "outside";

  recordToolStart(activity: Activity): void {
    if (activity === "editTest") this.phase = "red";
    else if (activity === "editCode" && this.phase === "red") this.phase = "green";
  }

  recordToolResult(activity: Activity, failed: boolean): void {
    if (activity !== "runTests") return;
    this.phase = failed ? PHASE_AFTER_TESTS_FAIL[this.phase] : "refactor";
  }
}

const STATUS_WHILE_TESTS_RUN: Record<Phase, string> = {
  outside: "Running the tests",
  red: "Red: seeing it fail",
  green: "Green: running the tests",
  refactor: "Refactor: running the tests",
  broken: "Refactor: running the tests",
};

const STATUS_WHILE_CODE_IS_EDITED: Record<Phase, string> = {
  outside: "Changing things",
  red: "Green: making it pass",
  green: "Green: making it pass",
  refactor: "Refactor: cleaning up under green",
  broken: "Refactor: getting back to green",
};

function formatStatus(activity: Activity, phase: Phase): string {
  if (activity === "read") return "Exploring";
  if (activity === "editTest") return "Red: writing a failing test";
  if (activity === "editCode") return STATUS_WHILE_CODE_IS_EDITED[phase];
  if (activity === "runTests") return STATUS_WHILE_TESTS_RUN[phase];
  return activity === "runChecks" ? "Checking: running the gates" : "Working";
}

type UiContext = { ui: { setWorkingMessage(message?: string): void } };

export default function (pi: ExtensionAPI, readInterruptKey = () => keyText("app.interrupt")) {
  let cycle = new TddCycle();
  let runningTools: { id: string; activity: Activity; status: string }[] = [];
  const showStatus = ({ ui }: UiContext) => {
    const status = runningTools.at(-1)?.status ?? "Thinking";
    ui.setWorkingMessage(`${status} (${readInterruptKey()} to interrupt)`);
  };

  pi.on("turn_start", (_event, ctx) => showStatus(ctx));
  pi.on("tool_execution_start", (event, ctx) => {
    const activity = classifyTool(event);
    cycle.recordToolStart(activity);
    runningTools.push({
      id: event.toolCallId,
      activity,
      status: formatStatus(activity, cycle.phase),
    });
    showStatus(ctx);
  });
  pi.on("tool_execution_end", ({ toolCallId, isError }, ctx) => {
    const ended = runningTools.find((tool) => tool.id === toolCallId);
    if (ended) cycle.recordToolResult(ended.activity, isError);
    runningTools = runningTools.filter((tool) => tool !== ended);
    showStatus(ctx);
  });
  pi.on("session_start", () => {
    cycle = new TddCycle();
  });
  pi.on("agent_end", (_event, ctx) => {
    runningTools = [];
    ctx.ui.setWorkingMessage();
  });
}
