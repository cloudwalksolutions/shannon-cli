import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, matchesGlob } from "node:path";
import { type ExtensionAPI, getAgentDir } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import defaults from "./defaults.json" with { type: "json" };

type Folders = { cwd: string; agentDir: string };

type Settings = typeof defaults;

const ENV_LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.]*)\s*=\s*(.*?)\s*$/;

const matchesAny = (name: string, patterns: string[]) =>
  patterns.some((pattern) => matchesGlob(name, pattern));

function readSettings(agentDir: string): Settings {
  try {
    return { ...defaults, ...JSON.parse(readFileSync(join(agentDir, "env-keys.json"), "utf8")) };
  } catch {
    return defaults;
  }
}

class EnvFiles {
  constructor(
    private readonly root: string,
    private readonly settings: Settings,
  ) {}

  isEnvFile(fileName: string): boolean {
    const { files, ignoredFiles } = this.settings;
    return matchesAny(fileName, files) && !matchesAny(fileName, ignoredFiles);
  }

  list(folder = "", depth = this.settings.maxFolderDepth): string[] {
    const entries = readdirSync(join(this.root, folder), { withFileTypes: true });
    const found = entries.flatMap((entry) => {
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.isFile()) return this.isEnvFile(entry.name) ? [path] : [];
      if (
        !entry.isDirectory() ||
        depth === 0 ||
        matchesAny(entry.name, this.settings.skippedFolders)
      )
        return [];
      return this.list(path, depth - 1);
    });
    return found.sort();
  }

  describe(file: string, keys: string[] | undefined): string {
    if (!this.isEnvFile(basename(file))) return `${file} is not an env file.`;
    const path = join(this.root, file);
    if (!statSync(path, { throwIfNoEntry: false })?.isFile()) return `${file} is not there.`;
    const settings = parseEnvFile(readFileSync(path, "utf8"));
    const lines = (keys ?? [...settings.keys()]).map((key) => {
      const value = settings.get(key);
      return value === undefined ? `  ${key}: missing` : `  ${key} = ${this.formatValue(value)}`;
    });
    return [file, ...lines].join("\n");
  }

  private formatValue(value: string): string {
    const { showValuePrefix, prefixLength, shortestValueWithPrefix } = this.settings;
    if (value === "") return "(empty)";
    if (!showValuePrefix) return "set";
    if (value.length < shortestValueWithPrefix) return countCharacters(value.length);
    return `${value.slice(0, prefixLength)}… (${countCharacters(value.length)})`;
  }
}

const unquote = (value: string) => value.replace(/^(['"])(.*)\1$/, "$2");

function parseEnvFile(text: string): Map<string, string> {
  const settings = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const match = ENV_LINE.exec(line);
    if (match) settings.set(match[1], unquote(match[2]));
  }
  return settings;
}

const countCharacters = (count: number) => `${count} character${count === 1 ? "" : "s"}`;

const Asked = Type.Object({
  file: Type.Optional(
    Type.String({
      description: "One env file, from the project's folder. Leave out for all of them.",
    }),
  ),
  keys: Type.Optional(
    Type.Array(Type.String(), {
      description: "Only these keys, each said to be set, empty or missing.",
    }),
  ),
});

export default function (
  pi: ExtensionAPI,
  folders: Folders = { cwd: process.cwd(), agentDir: getAgentDir() },
) {
  pi.registerTool({
    name: "list_env_keys",
    label: "list_env_keys",
    description:
      "List the keys in the project's env files and whether each is set, without their values. Use it instead of reading an env file, which is refused.",
    parameters: Asked,
    execute: async (_callId, { file, keys }) => {
      const envFiles = new EnvFiles(folders.cwd, readSettings(folders.agentDir));
      const found = file ? [file] : envFiles.list();
      const text = found.length
        ? found.map((path) => envFiles.describe(path, keys)).join("\n")
        : "This project has no env files.";
      return { content: [{ type: "text", text }], details: {} };
    },
  });
}
