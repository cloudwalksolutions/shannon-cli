export const SUBAGENT_TOOL = "subagent";

export function listAgentsNamed(call: unknown): string[] {
  if (Array.isArray(call)) return call.flatMap(listAgentsNamed);
  if (typeof call !== "object" || call === null) return [];
  return Object.entries(call).flatMap(([key, value]) =>
    key === "agent" && typeof value === "string" ? [value] : listAgentsNamed(value),
  );
}
