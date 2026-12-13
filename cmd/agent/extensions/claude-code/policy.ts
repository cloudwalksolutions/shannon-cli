import type { Settings } from "./settings.ts";

type Agents = { researcher: string; writer: string };

export type Refusal = { agent: string; because: "off" | "writesOff" };

export type PreferredAgents = { researcher: string; writer?: string };

function listAgentsNamed(call: unknown): string[] {
  if (Array.isArray(call)) return call.flatMap(listAgentsNamed);
  if (typeof call !== "object" || call === null) return [];
  return Object.entries(call).flatMap(([key, value]) =>
    key === "agent" && typeof value === "string" ? [value] : listAgentsNamed(value),
  );
}

export class Policy {
  constructor(
    private readonly settings: Settings,
    private readonly agents: Agents,
  ) {}

  findPreferredAgents(): PreferredAgents | undefined {
    if (this.settings.level !== "max") return undefined;
    const { researcher, writer } = this.agents;
    return this.settings.writes ? { researcher, writer } : { researcher };
  }

  shouldDiagnose(failure: { isExpected: boolean }): boolean {
    return this.settings.level === "max" && !failure.isExpected;
  }

  findRefusal(call: unknown): Refusal | undefined {
    const { level, writes } = this.settings;
    const { researcher, writer } = this.agents;
    for (const agent of listAgentsNamed(call)) {
      if (agent !== researcher && agent !== writer) continue;
      if (level === "off") return { agent, because: "off" };
      if (!writes && agent === writer) return { agent, because: "writesOff" };
    }
    return undefined;
  }
}
