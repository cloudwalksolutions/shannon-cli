export const SUBAGENT_TOOL = "subagent";

type ToolCall = { toolName: string; input: unknown };

export function listCalledAgents({ toolName, input }: ToolCall): string[] {
  if (toolName !== SUBAGENT_TOOL) return [];

  return listAgentsIn(input);
}

function listAgentsIn(input: unknown): string[] {
  if (Array.isArray(input)) return input.flatMap(listAgentsIn);
  if (typeof input !== "object" || input === null) return [];

  const agents: string[] = [];

  for (const [key, value] of Object.entries(input)) {
    if (key === "agent" && typeof value === "string") agents.push(value);
    else agents.push(...listAgentsIn(value));
  }

  return agents;
}
