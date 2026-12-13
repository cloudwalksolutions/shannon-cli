import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { parseJson } from "./json.ts";
import { appendFilePath, type Validator } from "./schema.ts";
import { parseYaml, rewriteYaml } from "./yaml.ts";

export type SettingsText = { path: string; text?: string; readError?: string };

const isYaml = (path: string) => extname(path) === ".yaml";

export const detectFormat = (path: string) => (isYaml(path) ? "YAML" : "JSON");

export function parseSettings(path: string, text: string): unknown {
  return isYaml(path) ? parseYaml(text) : parseJson(text);
}

type ChosenPath = { path: string; ignoredPath?: string };

function choosePath(folder: string, name: string): ChosenPath {
  const [yamlPath, jsonPath] = [join(folder, `${name}.yaml`), join(folder, `${name}.json`)];
  if (!existsSync(jsonPath)) return { path: yamlPath };
  return existsSync(yamlPath) ? { path: yamlPath, ignoredPath: jsonPath } : { path: jsonPath };
}

export class SettingsFile {
  private readonly choosePath: () => ChosenPath;

  constructor(path: string | (() => ChosenPath)) {
    this.choosePath = typeof path === "string" ? () => ({ path }) : path;
  }

  get path(): string {
    return this.choosePath().path;
  }

  get ignoredPath(): string | undefined {
    return this.choosePath().ignoredPath;
  }

  describeIgnoredFile(): string | undefined {
    const { path, ignoredPath } = this.choosePath();
    return ignoredPath && `${ignoredPath} is ignored: ${basename(path)} is beside it`;
  }

  static find(folder: string, name: string): SettingsFile {
    return new SettingsFile(() => choosePath(folder, name));
  }

  read(): SettingsText {
    const { path } = this;
    if (!existsSync(path)) return { path };
    try {
      return { path, text: readFileSync(path, "utf8") };
    } catch (error) {
      return { path, readError: (error as Error).message };
    }
  }

  readModifiedAt(): number | undefined {
    return statSync(this.path, { throwIfNoEntry: false })?.mtimeMs;
  }

  parse(): { value?: unknown; problem?: string } {
    const { text, readError } = this.read();
    if (readError !== undefined) return { problem: `The file could not be read: ${readError}` };
    if (text === undefined) return {};

    const value = parseSettings(this.path, text);
    if (value === undefined) return { problem: `The file is not valid ${this.format}` };

    return { value };
  }

  validatedBy<Loaded>(validate: Validator<Loaded>): ValidatedFile<Loaded> {
    return new ValidatedFile(this, validate);
  }

  get format(): "YAML" | "JSON" {
    return detectFormat(this.path);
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

export class ValidatedFile<Loaded> {
  constructor(
    private readonly file: SettingsFile,
    private readonly validate: Validator<Loaded>,
  ) {}

  get path(): string {
    return this.file.path;
  }

  load(): { loaded?: Loaded; problems: string[] } {
    const appendPath = appendFilePath(this.path);

    const { value, problem } = this.file.parse();
    if (problem) return { problems: [appendPath(problem)] };
    if (value === undefined) return { problems: [] };

    const validated = this.validate(value);
    if ("loaded" in validated) return { loaded: validated.loaded, problems: [] };

    return { problems: validated.problems.map(appendPath) };
  }

  save(value: unknown): string | undefined {
    const isUnreadable = this.load().problems.length > 0;
    if (isUnreadable) return `${basename(this.path)} could not be read; fix it first`;

    return this.file.write(value);
  }
}
