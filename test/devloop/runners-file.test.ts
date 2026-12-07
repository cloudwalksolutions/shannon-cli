import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RunnersFile } from "../../cmd/agent/extensions/devloop/runners-file.ts";

const specs = { name: "specs", command: ["go", "test", "./..."] };

function aProject(written?: string) {
  const path = join(mkdtempSync(join(tmpdir(), "repo-")), ".pi", "test-runners.json");
  if (written !== undefined) {
    mkdirSync(join(path, ".."));
    writeFileSync(path, written);
  }
  return { path, file: new RunnersFile(path) };
}

describe("RunnersFile", () => {
  it("lists the runners it holds", () => {
    const { file } = aProject(JSON.stringify({ runners: [specs] }));

    expect(file.load()).toEqual({ runners: [specs], problems: [] });
  });

  it("has no list of runners, and no problem, while it does not exist", () => {
    expect(aProject().file.load()).toEqual({ problems: [] });
  });

  it("names itself when it is not JSON, listing no runners", () => {
    const { file, path } = aProject("{ runners: ");

    expect(file.load()).toEqual({ runners: [], problems: [`The file is not valid JSON (${path})`] });
  });

  it("names the field that is wrong, listing no runners", () => {
    const { file, path } = aProject(JSON.stringify({ runners: [{ name: "jest", command: "npx jest" }] }));

    expect(file.load()).toEqual({ runners: [], problems: [`runners.0.command must be array (${path})`] });
  });

  it("says why when it cannot be written", () => {
    const { path } = aProject("{}");
    const whereAFileIsInTheWay = new RunnersFile(join(path, "test-runners.json"));

    expect(whereAFileIsInTheWay.save([specs])).toContain("test-runners.json");
  });

  it("holds the runners saved to it, in a project that had no such file", () => {
    const { file } = aProject();

    file.save([specs]);

    expect(file.load()).toEqual({ runners: [specs], problems: [] });
  });
});
