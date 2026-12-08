import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";

export type JsonText = { path: string; text?: string; unreadable?: string };

export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export class JsonFile {
  constructor(readonly path: string) {}

  read(): JsonText {
    const { path } = this;
    if (!existsSync(path)) return { path };
    try {
      return { path, text: readFileSync(path, "utf8") };
    } catch (error) {
      return { path, unreadable: (error as Error).message };
    }
  }

  readValue(): unknown {
    const { text } = this.read();
    return text === undefined ? undefined : parseJson(text);
  }

  write(value: unknown): string | undefined {
    try {
      mkdirSync(dirname(this.path), { recursive: true });
      writeFileSync(this.path, `${JSON.stringify(value, null, 2)}\n`);
      return undefined;
    } catch (error) {
      return `Couldn't save ${basename(this.path)}: ${(error as Error).message}`;
    }
  }
}
