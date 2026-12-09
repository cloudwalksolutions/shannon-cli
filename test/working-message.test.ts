import { describe, expect, it } from "vitest";
import workingMessage from "../cmd/agent/extensions/working-message.ts";
import { pluggedIn } from "./extension.ts";

type Step = (event: { toolCallId?: string; toolName?: string }, ctx: unknown) => void;

function anAgentAtWork() {
  const pi = pluggedIn(workingMessage);
  const said: (string | undefined)[] = [];
  const ctx = { ui: { setWorkingMessage: (message?: string) => said.push(message) } };
  const happens = (event: string, toolCallId?: string, toolName?: string) =>
    pi.handlerOf<Step>(event)({ toolCallId, toolName }, ctx);
  return {
    said,
    turnStarts: () => happens("turn_start"),
    starts: (id: string, tool: string) => happens("tool_execution_start", id, tool),
    ends: (id: string) => happens("tool_execution_end", id),
    agentEnds: () => happens("agent_end"),
  };
}

describe("the line that says what the agent is doing", () => {
  it.each([
    ["read", "Reading the project"],
    ["ls", "Reading the project"],
    ["grep", "Searching the project"],
    ["find", "Searching the project"],
    ["edit", "Editing files"],
    ["write", "Editing files"],
    ["bash", "Running a command"],
    ["start_program", "Working with the project's programs"],
    ["read_program_logs", "Working with the project's programs"],
    ["a_tool_it_has_never_heard_of", "Using a tool"],
  ])("names the kind of step while %s runs, and never what it runs on", (tool, phrase) => {
    const { said, starts } = anAgentAtWork();

    starts("call-1", tool);

    expect(said).toEqual([phrase]);
  });

  it("says it is thinking when a turn starts and once the last tool has ended, the tool started last showing while several run", () => {
    const { said, turnStarts, starts, ends } = anAgentAtWork();

    turnStarts();
    starts("call-1", "read");
    starts("call-2", "bash");
    ends("call-2");
    ends("call-1");

    expect(said).toEqual(["Thinking", "Reading the project", "Running a command", "Reading the project", "Thinking"]);
  });

  it("hands the line back when the agent is done, forgetting a tool that never ended", () => {
    const { said, turnStarts, starts, agentEnds } = anAgentAtWork();
    starts("call-1", "bash");

    agentEnds();
    turnStarts();

    expect(said.slice(1)).toEqual([undefined, "Thinking"]);
  });
});
