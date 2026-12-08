import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { parseJson } from "./json.ts";

export type SettingsText = { path: string; text?: string; unreadable?: string };

export class SettingsFile {
  constructor(readonly path: string) {}

  read(): SettingsText {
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
