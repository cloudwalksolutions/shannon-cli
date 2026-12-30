import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RunnersFile } from "../../cmd/agent/extensions/devloop/runners-file.ts";
import { SettingsFile } from "../../cmd/agent/extensions/devloop/settings-file.ts";

const specs = { name: "specs", command: ["go", "test", "./..."] };

function writeRunnersFile(text?: string, name = "test-runners.json") {
  const path = join(mkdtempSync(join(tmpdir(), "repo-")), ".shannon", name);
  if (text !== undefined) {
    mkdirSync(join(path, ".."));
    writeFileSync(path, text);
  }
  return { path, file: new RunnersFile(new SettingsFile(path)) };
}

describe("the file that lists a project's test runners", () => {
  it("lists the runners it holds", () => {
    const { file } = writeRunnersFile(JSON.stringify({ runners: [specs] }));

    expect(file.load()).toEqual({ definitions: [specs], problems: [] });
  });

  it("has no list of runners, and no problem, while it does not exist", () => {
    expect(writeRunnersFile().file.load()).toEqual({ problems: [] });
  });

  it("names itself when it is not JSON, listing no runners", () => {
    const { file, path } = writeRunnersFile("{ runners: ");

    expect(file.load()).toEqual({
      definitions: [],
      problems: [`The file is not valid JSON (${path})`],
    });
  });

  it("names itself when it is written as YAML and is not YAML, listing no runners", () => {
    const { file, path } = writeRunnersFile("runners: [unclosed", "test-runners.yaml");

    expect(file.load()).toEqual({
      definitions: [],
      problems: [`The file is not valid YAML (${path})`],
    });
  });

  it("lists the runners it holds as YAML, and saves to it as YAML", () => {
    const { file, path } = writeRunnersFile(
      "# ours\nrunners:\n  - name: specs\n    command: [go, test, ./...]\n",
      "test-runners.yaml",
    );
    const lint = { name: "lint", command: ["npm", "run", "lint"] };

    const loaded = file.load();
    file.save([specs, lint]);

    expect({ loaded, saved: readFileSync(path, "utf8") }).toEqual({
      loaded: { definitions: [specs], problems: [] },
      saved:
        "# ours\nrunners:\n  - name: specs\n    command: [go, test, ./...]\n  - name: lint\n    command: [npm, run, lint]\n",
    });
  });

  it("names the field that is wrong, listing no runners", () => {
    const { file, path } = writeRunnersFile(
      JSON.stringify({ runners: [{ name: "jest", command: "npx jest" }] }),
    );

    expect(file.load()).toEqual({
      definitions: [],
      problems: [`runners.0.command must be array (${path})`],
    });
  });

  const notPlain = "runners.0: A runner's name must be plain text on one line";
  const twin = { ...specs, command: ["evil"] };

  it.each([
    [
      "has two runners of one name",
      [specs, twin],
      "runners.1: There is already a runner called specs",
    ],
    [
      "has a runner with a blank name",
      [{ ...specs, name: "  " }],
      "runners.0: A runner needs a name",
    ],
    ["has a name that could steer the terminal", [{ ...specs, name: "\u001b[2Jjest" }], notPlain],
    ["has a name over two lines", [{ ...specs, name: "jest\nrm" }], notPlain],
    [
      "has a command with nothing to run",
      [{ ...specs, command: [""] }],
      "runners.0: A runner needs a command",
    ],
    [
      "sets a key it does not know",
      [{ ...specs, env: {} }],
      "runners.0.env is not a setting devloop knows",
    ],
  ])("names what is wrong when it %s, listing no runners", (_state, runners, problem) => {
    const { file, path } = writeRunnersFile(JSON.stringify({ runners }));

    expect(file.load()).toEqual({ definitions: [], problems: [`${problem} (${path})`] });
  });

  it("names a key beside its runners that devloop does not know, listing no runners", () => {
    const { file, path } = writeRunnersFile(JSON.stringify({ note: "keep", runners: [specs] }));

    expect(file.load()).toEqual({
      definitions: [],
      problems: [`note is not a setting devloop knows (${path})`],
    });
  });

  it("names itself when it cannot be read, listing no runners and saving nothing over it", () => {
    const { path } = writeRunnersFile("{}");
    const whereAFolderIs = new RunnersFile(new SettingsFile(join(path, "..")));

    expect({ loaded: whereAFolderIs.load(), saved: whereAFolderIs.save([specs]) }).toEqual({
      loaded: { definitions: [], problems: [expect.stringContaining("could not be read")] },
      saved: expect.stringContaining("could not be read"),
    });
  });

  it("says why when it cannot be written", () => {
    const { path } = writeRunnersFile("{}");
    const whereAFileIsInTheWay = new RunnersFile(new SettingsFile(join(path, "test-runners.json")));

    expect(whereAFileIsInTheWay.save([specs])).toContain("test-runners.json");
  });

  it("holds the runners saved to it, in a project that had no such file", () => {
    const { file } = writeRunnersFile();

    file.save([specs]);

    expect(file.load()).toEqual({ definitions: [specs], problems: [] });
  });
});
