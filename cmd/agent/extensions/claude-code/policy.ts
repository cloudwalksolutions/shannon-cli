export const LEVELS = ["off", "research", "max"] as const;

export type Level = (typeof LEVELS)[number];

export type Use = { readonly level: Level; readonly writes: boolean };

type Agents = { researcher: string; writer: string };

export type Refusal = { agent: string; because: "off" | "writesOff" };

export type PreferredAgents = { researcher: string; writer?: string };

export class Policy {
  constructor(
    private readonly use: Use,
    private readonly agents: Agents,
  ) {}

  findPreferredAgents(): PreferredAgents | undefined {
    if (this.use.level !== "max") return undefined;
    const { researcher, writer } = this.agents;
    return this.use.writes ? { researcher, writer } : { researcher };
  }

  shouldDiagnose(failure: { isExpected: boolean }): boolean {
    return this.use.level === "max" && !failure.isExpected;
  }

  findRefusal(agentsCalled: string[]): Refusal | undefined {
    const { level, writes } = this.use;
    const { researcher, writer } = this.agents;
    for (const agent of agentsCalled) {
      if (agent !== researcher && agent !== writer) continue;
      if (level === "off") return { agent, because: "off" };
      if (!writes && agent === writer) return { agent, because: "writesOff" };
    }
    return undefined;
  }
}
