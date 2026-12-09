import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const READING = "Reading the project";
const SEARCHING = "Searching the project";
const EDITING = "Editing files";
const WITH_PROGRAMS = "Working with the project's programs";

const STEPS: Record<string, string> = {
  read: READING,
  ls: READING,
  grep: SEARCHING,
  find: SEARCHING,
  edit: EDITING,
  write: EDITING,
  bash: "Running a command",
  list_programs: WITH_PROGRAMS,
  start_program: WITH_PROGRAMS,
  stop_program: WITH_PROGRAMS,
  read_program_logs: WITH_PROGRAMS,
};

const describeStep = (tool: string) => STEPS[tool] ?? "Using a tool";

type Says = { ui: { setWorkingMessage(message?: string): void } };

export default function (pi: ExtensionAPI) {
  let running: { id: string; step: string }[] = [];
  const say = ({ ui }: Says) => ui.setWorkingMessage(running.at(-1)?.step ?? "Thinking");

  pi.on("turn_start", (_event, ctx) => say(ctx));
  pi.on("tool_execution_start", ({ toolCallId, toolName }, ctx) => {
    running.push({ id: toolCallId, step: describeStep(toolName) });
    say(ctx);
  });
  pi.on("tool_execution_end", ({ toolCallId }, ctx) => {
    running = running.filter((tool) => tool.id !== toolCallId);
    say(ctx);
  });
  pi.on("agent_end", (_event, ctx) => {
    running = [];
    ctx.ui.setWorkingMessage();
  });
}
