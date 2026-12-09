import { globSync } from "node:fs";
import { resolve } from "node:path";

const WORD_SEPARATORS = /[\s'"`()[\]{},;|&<>=:]+/;

const GLOB_CHARACTER = /[*?[]/;

export type NamedPath = { written: string; candidates: string[] };

function expandHome(word: string, home: string): string {
  return word === "~" || word.startsWith("~/") ? home + word.slice(1) : word;
}

function expandGlob(path: string, cwd: string): string[] {
  try {
    return globSync(path, { cwd }).map((match) => resolve(cwd, match));
  } catch {
    return [];
  }
}

export function listNamedPaths(command: string, cwd: string, home: string): NamedPath[] {
  return command
    .split(WORD_SEPARATORS)
    .filter(Boolean)
    .map((written) => {
      const path = resolve(cwd, expandHome(written, home));
      const matches = GLOB_CHARACTER.test(written) ? expandGlob(path, cwd) : [];
      return { written, candidates: [path, ...matches] };
    });
}
