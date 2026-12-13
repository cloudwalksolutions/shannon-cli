export const LEVELS = ["off", "research", "max"] as const;

export type Level = (typeof LEVELS)[number];

type Agents = { researcher: string; writer: string };

export type Change = { level?: Level; writes?: boolean };

const SWITCH: Record<string, boolean> = { on: true, off: false };

export function parseChange(text: string): Change | undefined {
  const words = text.trim().split(/\s+/);
  const level = LEVELS.find((each) => each === words[0]);
  if (level && words.length === 1) return { level };
  if (words[0] === "writes" && words[1] in SWITCH && words.length === 2) return { writes: SWITCH[words[1]] };
  return undefined;
}

export class ClaudeCodeUse {
  constructor(
    private level: Level,
    private writes: boolean,
    private readonly agents: Agents,
  ) {}

  changeSettings({ level = this.level, writes = this.writes }: Change) {
    this.level = level;
    this.writes = writes;
  }

  advise(): string | undefined {
    if (this.level !== "max") return undefined;
    const { researcher, writer } = this.agents;
    const forEdits = this.writes ? `, or to \`${writer}\` when the task is to change files` : ". Change files yourself";
    return `When you hand a task to another agent, hand it to the \`${researcher}\` agent${forEdits}. Use another agent only when the user names it.`;
  }

  shouldDiagnose(failure: { isExpected: boolean }): boolean {
    return this.level === "max" && !failure.isExpected;
  }

  describe(): string {
    return `Claude Code is at ${this.level}, writes ${this.writes ? "on" : "off"}`;
  }

  refuse(agent: string): string | undefined {
    if (!Object.values(this.agents).includes(agent)) return undefined;
    if (this.level === "off") return `Claude Code is off, so ${agent} is not used. Do this task yourself.`;
    if (!this.writes && agent === this.agents.writer) {
      return `Claude Code may not write files, so ${agent} is not used. Make the change yourself.`;
    }
    return undefined;
  }
}
