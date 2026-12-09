import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { type ExtensionAPI, getAgentDir } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { isEnvFileName } from "../lib/secret-paths.ts";

type Folders = { cwd: string; agentDir: string };

const MAX_FOLDER_DEPTH = 2;

const SKIPPED_FOLDERS = ["node_modules", "vendor", "dist", "build", "target"];

const PREFIX_LENGTH = 4;

const SHORTEST_VALUE_WITH_PREFIX = 12;

const ENV_LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.]*)\s*=\s*(.*?)\s*$/;

const isSkippedFolder = (name: string) => name.startsWith(".") || SKIPPED_FOLDERS.includes(name);

function findEnvFiles(root: string, folder = "", depth = MAX_FOLDER_DEPTH): string[] {
  const entries = readdirSync(join(root, folder), { withFileTypes: true });
  const found = entries.flatMap((entry) => {
    const path = folder ? `${folder}/${entry.name}` : entry.name;
    if (entry.isFile()) return isEnvFileName(entry.name) ? [path] : [];
    if (!entry.isDirectory() || depth === 0 || isSkippedFolder(entry.name)) return [];
    return findEnvFiles(root, path, depth - 1);
  });
  return found.sort();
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

function formatValue(value: string, showValuePrefix: boolean): string {
  if (value === "") return "(empty)";
  if (!showValuePrefix) return "set";
  if (value.length < SHORTEST_VALUE_WITH_PREFIX) return countCharacters(value.length);
  return `${value.slice(0, PREFIX_LENGTH)}… (${countCharacters(value.length)})`;
}

function readShowValuePrefix(agentDir: string): boolean {
  try {
    return JSON.parse(readFileSync(join(agentDir, "env-keys.json"), "utf8")).showValuePrefix !== false;
  } catch {
    return true;
  }
}

function describeEnvFile(path: string, text: string, keys: string[] | undefined, showValuePrefix: boolean): string {
  const settings = parseEnvFile(text);
  const lines = (keys ?? [...settings.keys()]).map((key) => {
    const value = settings.get(key);
    return value === undefined ? `  ${key}: missing` : `  ${key} = ${formatValue(value, showValuePrefix)}`;
  });
  return [path, ...lines].join("\n");
}

function describeOneFile(root: string, file: string, keys: string[] | undefined, showValuePrefix: boolean): string {
  if (!isEnvFileName(basename(file))) return `${file} is not an env file.`;
  const path = join(root, file);
  if (!statSync(path, { throwIfNoEntry: false })?.isFile()) return `${file} is not there.`;
  return describeEnvFile(file, readFileSync(path, "utf8"), keys, showValuePrefix);
}

const Asked = Type.Object({
  file: Type.Optional(
    Type.String({ description: "One env file, from the project's folder. Leave out for all of them." }),
  ),
  keys: Type.Optional(
    Type.Array(Type.String(), { description: "Only these keys, each said to be set, empty or missing." }),
  ),
});

export default function (pi: ExtensionAPI, folders: Folders = { cwd: process.cwd(), agentDir: getAgentDir() }) {
  pi.registerTool({
    name: "list_env_keys",
    label: "list_env_keys",
    description:
      "List the keys in the project's env files (.env, .env.local, ...) and whether each is set, without their values. Use it instead of reading an env file, which is refused.",
    parameters: Asked,
    execute: async (_callId, { file, keys }) => {
      const showValuePrefix = readShowValuePrefix(folders.agentDir);
      const files = findEnvFiles(folders.cwd);
      const describeFile = (path: string) => describeOneFile(folders.cwd, path, keys, showValuePrefix);
      const text = file
        ? describeFile(file)
        : files.length
          ? files.map(describeFile).join("\n")
          : "This project has no env files.";
      return { content: [{ type: "text", text }], details: {} };
    },
  });
}
