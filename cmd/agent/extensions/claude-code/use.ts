export const LEVELS = ["off", "research", "max"] as const;

export type Level = (typeof LEVELS)[number];

type Agents = { researcher: string; writer: string };

export class ClaudeCodeUse {
  constructor(
    private level: Level,
    private readonly writes: boolean,
    private readonly agents: Agents,
  ) {}

  setLevel(level: Level) {
    this.level = level;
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
