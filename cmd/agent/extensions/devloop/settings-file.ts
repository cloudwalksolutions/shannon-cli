import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { parseJson } from "./json.ts";
import { inFile, type Validate } from "./schema.ts";
import { parseYaml, rewriteYaml } from "./yaml.ts";

export type SettingsText = { path: string; text?: string; unreadable?: string };

const isYaml = (path: string) => extname(path) === ".yaml";

export const nameFormat = (path: string) => (isYaml(path) ? "YAML" : "JSON");

export function parseSettings(path: string, text: string): unknown {
  return isYaml(path) ? parseYaml(text) : parseJson(text);
}

type Chosen = { path: string; ignored?: string };

function chooseAmongFormats(folder: string, name: string): Chosen {
  const [asYaml, asJson] = [join(folder, `${name}.yaml`), join(folder, `${name}.json`)];
  if (!existsSync(asJson)) return { path: asYaml };
  return existsSync(asYaml) ? { path: asYaml, ignored: asJson } : { path: asJson };
}

export class SettingsFile {
  private readonly choose: () => Chosen;

  constructor(at: string | (() => Chosen)) {
    this.choose = typeof at === "string" ? () => ({ path: at }) : at;
  }

  get path(): string {
    return this.choose().path;
  }

  get ignored(): string | undefined {
    return this.choose().ignored;
  }

  describeIgnoredTwin(): string | undefined {
    const { path, ignored } = this.choose();
    return ignored && `${ignored} is ignored: ${basename(path)} is beside it`;
  }

  static find(folder: string, name: string): SettingsFile {
    return new SettingsFile(() => chooseAmongFormats(folder, name));
  }

  read(): SettingsText {
    const { path } = this;
    if (!existsSync(path)) return { path };
    try {
      return { path, text: readFileSync(path, "utf8") };
    } catch (error) {
      return { path, unreadable: (error as Error).message };
    }
  }

  readModifiedAt(): number | undefined {
    return statSync(this.path, { throwIfNoEntry: false })?.mtimeMs;
  }

  load(): { value?: unknown; problem?: string } {
    const { text, unreadable } = this.read();
    if (unreadable !== undefined) return { problem: `The file could not be read: ${unreadable}` };
    if (text === undefined) return {};
    const value = parseSettings(this.path, text);
    return value === undefined ? { problem: `The file is not valid ${this.format}` } : { value };
  }

  validate<Held>(rules: Validate<Held>): { held?: Held; problems: string[] } {
    const { value, problem } = this.load();
    if (value === undefined && problem === undefined) return { problems: [] };
    const validated = problem ? { problems: [problem] } : rules(value);
    if ("held" in validated) return { held: validated.held, problems: [] };
    return { problems: validated.problems.map(inFile(this.path)) };
  }

  replace<Held>(rules: Validate<Held>, value: unknown): string | undefined {
    if (this.validate(rules).problems.length > 0) return `${basename(this.path)} could not be read; fix it first`;
    return this.write(value);
  }

  get format(): "YAML" | "JSON" {
    return nameFormat(this.path);
  }

  readValue(): unknown {
    const { text } = this.read();
    return text === undefined ? undefined : parseSettings(this.path, text);
  }

  write(value: unknown): string | undefined {
    try {
      mkdirSync(dirname(this.path), { recursive: true });
      writeFileSync(this.path, this.serialize(value));
      return undefined;
    } catch (error) {
      return `Couldn't save ${basename(this.path)}: ${(error as Error).message}`;
    }
  }

  private serialize(value: unknown): string {
    if (!isYaml(this.path)) return `${JSON.stringify(value, null, 2)}\n`;
    return rewriteYaml(this.read().text ?? "", value);
  }
}
