import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadState, saveState } from "../../cmd/agent/extensions/devloop/state.ts";

const stateFile = (text?: string) => {
  const path = join(mkdtempSync(join(tmpdir(), "devloop-")), "devloop-state.json");
  if (text !== undefined) writeFileSync(path, text);
  return path;
};

describe("devloop state", () => {
  it("starts empty when the file is not what it wrote", () => {
    expect([loadState(stateFile("{ width")), loadState(stateFile('{"width":"wide"}'))]).toEqual([{}, {}]);
  });

  it("reads back what it saved, starting empty before the first save", () => {
    const path = stateFile();
    const before = loadState(path);

    saveState(path, { width: 45 });

    expect([before, loadState(path)]).toEqual([{}, { width: 45 }]);
  });

  it("keeps what it saved before when it saves something else", () => {
    const path = stateFile();

    saveState(path, { width: 45 });
    saveState(path, { tellAgent: { tests: false } });

    expect(loadState(path)).toEqual({ width: 45, tellAgent: { tests: false } });
  });
});
