import type { Settings } from "./settings.ts";

type Agents = { researcher: string; writer: string };

function listAgents(call: unknown): string[] {
  if (Array.isArray(call)) return call.flatMap(listAgents);
  if (typeof call !== "object" || call === null) return [];
  return Object.entries(call).flatMap(([key, value]) =>
    key === "agent" && typeof value === "string" ? [value] : listAgents(value),
  );
}

export class Policy {
  constructor(
    private readonly settings: Settings,
    private readonly agents: Agents,
  ) {}

  advise(): string | undefined {
    if (this.settings.level !== "max") return undefined;
    const { researcher, writer } = this.agents;
    const forEdits = this.settings.writes
      ? `, or to \`${writer}\` when the task is to change files`
      : ". Change files yourself";
    return `When you hand a task to another agent, hand it to the \`${researcher}\` agent${forEdits}. Use another agent only when the user names it.`;
  }

  shouldDiagnose(failure: { isExpected: boolean }): boolean {
    return this.settings.level === "max" && !failure.isExpected;
  }

  refuseCall(call: unknown): string | undefined {
    return listAgents(call)
      .map((agent) => this.refuseAgent(agent))
      .find(Boolean);
  }

  private refuseAgent(agent: string): string | undefined {
    if (!Object.values(this.agents).includes(agent)) return undefined;
    if (this.settings.level === "off") return `Claude Code is off, so ${agent} is not used. Do this task yourself.`;
    if (!this.settings.writes && agent === this.agents.writer) {
      return `Claude Code may not write files, so ${agent} is not used. Make the change yourself.`;
    }
    return undefined;
  }
}
