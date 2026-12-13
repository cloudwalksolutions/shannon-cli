import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Validator } from "../../cmd/agent/extensions/devloop/schema.ts";
import { SettingsFile } from "../../cmd/agent/extensions/devloop/settings-file.ts";

function writeFolder(files: Record<string, string> = {}) {
  const folder = mkdtempSync(join(tmpdir(), "settings-"));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
  return folder;
}

describe("the settings file of a name, in a folder", () => {
  const findFile = (folder: string) => {
    const file = SettingsFile.find(folder, "programs");
    return { path: file.path, ignored: file.ignoredPath };
  };

  it("is the YAML one when a JSON one sits beside it, which it names as ignored", () => {
    const folder = writeFolder({ "programs.yaml": "", "programs.json": "{}" });

    expect(findFile(folder)).toEqual({
      path: join(folder, "programs.yaml"),
      ignored: join(folder, "programs.json"),
    });
  });

  it("is the JSON one when there is no YAML one", () => {
    const folder = writeFolder({ "programs.json": "{}" });

    expect(findFile(folder)).toEqual({ path: join(folder, "programs.json"), ignored: undefined });
  });

  it("is a YAML one still to be written when there is neither", () => {
    const folder = writeFolder();

    expect(findFile(folder)).toEqual({ path: join(folder, "programs.yaml"), ignored: undefined });
  });
});

describe("a settings file written as YAML", () => {
  it("has no value when it is not YAML", () => {
    const folder = writeFolder({ "programs.yaml": "servers: [unclosed" });

    expect(new SettingsFile(join(folder, "programs.yaml")).readValue()).toBeUndefined();
  });

  it("holds what was written", () => {
    const folder = writeFolder({
      "programs.yaml": "servers:\n  - name: api\n    command: [make, watch]\n",
    });

    expect(new SettingsFile(join(folder, "programs.yaml")).readValue()).toEqual({
      servers: [{ name: "api", command: ["make", "watch"] }],
    });
  });

  it("keeps its comments and what did not change when something is added to it", () => {
    const commented = [
      "# how this project runs",
      "servers:",
      "  # the api",
      "  - name: api",
      "    command: [make, watch]",
      "",
    ];
    const path = join(writeFolder({ "programs.yaml": commented.join("\n") }), "programs.yaml");
    const api = { name: "api", command: ["make", "watch"] };

    new SettingsFile(path).write({
      servers: [api, { name: "web", command: ["yarn", "dev"], port: 5273 }],
    });

    expect(readFileSync(path, "utf8").split("\n")).toEqual([
      ...commented.slice(0, -1),
      "  - name: web",
      "    command: [yarn, dev]",
      "    port: 5273",
      "",
    ]);
  });

  it("drops what is no longer set and rewrites only the entry that changed", () => {
    const written = [
      "# mine",
      "prs:",
      "  scope: team # shown first",
      "  scopes:",
      "    team: [is:open]",
      "dock:",
      "  width: 40% # wide",
      "",
    ];
    const path = join(writeFolder({ "devloop.yaml": written.join("\n") }), "devloop.yaml");

    new SettingsFile(path).write({
      prs: { scopes: { team: ["is:open", "author:@me"] } },
      dock: { width: "40%" },
    });

    expect(readFileSync(path, "utf8").split("\n")).toEqual([
      "# mine",
      "prs:",
      "  scopes:",
      "    team: [is:open, author:@me]",
      "dock:",
      "  width: 40% # wide",
      "",
    ]);
  });

  it("is written with each short list on one line when it did not exist", () => {
    const path = join(writeFolder(), ".shannon", "test-runners.yaml");

    new SettingsFile(path).write({
      runners: [{ name: "go", command: ["go", "test", "./..."], cwd: "api" }],
    });

    expect(readFileSync(path, "utf8")).toBe(
      "runners:\n  - name: go\n    command: [go, test, ./...]\n    cwd: api\n",
    );
  });
});

describe("a settings file given its validator", () => {
  const acceptNumbers: Validator<number> = (value) =>
    typeof value === "number" ? { loaded: value } : { problems: ["is not a number"] };

  const findCount = (text?: string) => {
    const folder = writeFolder(text === undefined ? {} : { "count.json": text });

    return new SettingsFile(join(folder, "count.json")).validatedBy(acceptNumbers);
  };

  it("names the file in a problem the validator finds", () => {
    const count = findCount('"three"');

    expect(count.load()).toEqual({ problems: [expect.stringContaining(count.path)] });
  });

  it("leaves a file it cannot read when asked to save", () => {
    const count = findCount("{ broken");

    const problem = count.save(4);

    expect({ problem, text: readFileSync(count.path, "utf8") }).toEqual({
      problem: expect.any(String),
      text: "{ broken",
    });
  });

  it("loads what it saved", () => {
    const count = findCount();

    count.save(4);

    expect(count.load()).toEqual({ loaded: 4, problems: [] });
  });
});
