import { join } from "node:path";
import { Type } from "typebox";
import { defineStrictObject, listSchemaProblems, type Validated } from "../devloop/schema.ts";
import { SettingsFile } from "../devloop/settings-file.ts";
import defaults from "./defaults.json" with { type: "json" };

export const LEVELS = ["off", "research", "max"] as const;

export type Level = (typeof LEVELS)[number];

const ChangeSchema = Type.Partial(
  defineStrictObject({
    level: Type.Union(LEVELS.map((level) => Type.Literal(level))),
    writes: Type.Boolean(),
  }),
);

export type Change = { level?: Level; writes?: boolean };

type Chosen = Required<Change>;

export type Folders = { cwd: string; agentDir: string };

const FILE_NAME = "claude-code";

const SWITCH: Record<string, boolean> = { on: true, off: false };

export const CHANGES = [...LEVELS, ...Object.keys(SWITCH).map((position) => `writes ${position}`)];

export function parseChange(text: string): Change | undefined {
  const words = text.trim().split(/\s+/);
  const level = LEVELS.find((each) => each === words[0]);
  if (level && words.length === 1) return { level };
  if (words[0] === "writes" && words[1] in SWITCH && words.length === 2) return { writes: SWITCH[words[1]] };
  return undefined;
}

function validate(value: unknown): Validated<Change> {
  const problems = listSchemaProblems(ChangeSchema, value);
  return problems.length ? { problems } : { loaded: value as Change };
}

export class Settings {
  private constructor(
    private readonly userFile: SettingsFile,
    private readonly projectFile: SettingsFile,
    private readonly setByProject: Change,
    private chosen: Chosen,
    readonly problems: string[],
  ) {}

  static load({ cwd, agentDir }: Folders): Settings {
    const userFile = SettingsFile.find(agentDir, FILE_NAME);
    const projectFile = SettingsFile.find(join(cwd, ".shannon"), FILE_NAME);
    const user = userFile.validate(validate);
    const project = projectFile.validate(validate);
    const shipped = { level: defaults.level as Level, writes: defaults.writes };
    const chosen = { ...shipped, ...user.loaded, ...project.loaded };
    return new Settings(userFile, projectFile, project.loaded ?? {}, chosen, [...user.problems, ...project.problems]);
  }

  get level(): Level {
    return this.chosen.level;
  }

  get writes(): boolean {
    return this.chosen.writes;
  }

  describe(): string {
    return `Claude Code is at ${this.level}, writes ${this.writes ? "on" : "off"}`;
  }

  change(change: Change): string | undefined {
    const heldByProject = Object.keys(change).find((name) => name in this.setByProject);
    if (heldByProject) return `This project sets ${heldByProject} in ${this.projectFile.path}. Change it there.`;
    this.chosen = { ...this.chosen, ...change };
    const problem = this.userFile.replace(validate, { ...this.userFile.validate(validate).loaded, ...change });
    return problem && `That holds for this session only. ${problem}`;
  }
}
