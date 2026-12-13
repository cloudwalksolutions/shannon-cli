export const OFF = "off";
export const RESEARCH = "research";
export const MAX = "max";

export const LEVELS = [OFF, RESEARCH, MAX] as const;

export type Level = (typeof LEVELS)[number];

export type Usage = { readonly level: Level; readonly writes: boolean };

type Agents = { researcher: string; writer: string };

export type Refusal = { agent: string; because: "off" | "writesOff" };

export type PreferredAgents = { researcher: string; writer?: string };

export class Policy {
  constructor(
    private readonly usage: Usage,
    private readonly agents: Agents,
  ) {}

  findPreferredAgents(): PreferredAgents | undefined {
    if (!this.isMax) return undefined;

    const { researcher, writer } = this.agents;
    if (!this.usage.writes) return { researcher };

    return { researcher, writer };
  }

  allowsDiagnosis(failure: { isExpected: boolean }): boolean {
    return this.isMax && !failure.isExpected;
  }

  findRefusal(calledAgents: string[]): Refusal | undefined {
    for (const agent of calledAgents) {
      if (this.isOff && this.isOurs(agent)) return { agent, because: "off" };
      if (this.isWriter(agent) && !this.usage.writes) return { agent, because: "writesOff" };
    }

    return undefined;
  }

  private get isOff(): boolean {
    return this.usage.level === OFF;
  }

  private get isMax(): boolean {
    return this.usage.level === MAX;
  }

  private isWriter(agent: string): boolean {
    return agent === this.agents.writer;
  }

  private isOurs(agent: string): boolean {
    return agent === this.agents.researcher || this.isWriter(agent);
  }
}
