import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ProgramsFile } from "../../cmd/agent/extensions/devloop/programs-file.ts";
import { SettingsFile } from "../../cmd/agent/extensions/devloop/settings-file.ts";

const api = { name: "api", command: ["make", "watch"], cwd: "src/api", port: 8100 };
const db = { name: "db", command: ["make", "db-up"], stop: ["make", "db-down"] };
const migrate = { name: "migrate", command: ["make", "migrate"] };

function writeProgramsFile(text?: string) {
  const path = join(mkdtempSync(join(tmpdir(), "repo-")), ".shannon", "programs.yaml");
  if (text !== undefined) {
    mkdirSync(join(path, ".."));
    writeFileSync(path, text);
  }
  return { path, file: new ProgramsFile(new SettingsFile(path)) };
}

const writeProgramsJson = (programs: object) => writeProgramsFile(JSON.stringify(programs));

describe("the file that says how a project runs", () => {
  it("lists no programs, and has no problem, while it does not exist", () => {
    expect(writeProgramsFile().file.load()).toEqual({ problems: [] });
  });

  it("names itself when it is not YAML, listing no programs", () => {
    const { file, path } = writeProgramsFile("servers: [unclosed");

    expect(file.load()).toEqual({
      definitions: { servers: [], jobs: [] },
      problems: [`The file is not valid YAML (${path})`],
    });
  });

  it.each([
    [
      "has a server and a job of one name",
      { servers: [api], jobs: [{ ...migrate, name: "api" }] },
      "jobs.0: There is already a program called api",
    ],
    [
      "has a server with a blank name",
      { servers: [{ ...api, name: " " }] },
      "servers.0: A program needs a name",
    ],
    [
      "has a job with nothing to run",
      { jobs: [{ ...migrate, command: [""] }] },
      "jobs.0: A program needs a command",
    ],
    [
      "has a server whose stop has nothing to run",
      { servers: [{ ...db, stop: [] }] },
      "servers.0: Its stop needs a command",
    ],
    [
      "gives a logs command to a server that has no stop",
      { servers: [{ ...api, logs: ["make", "logs"] }] },
      "servers.0: A logs command is only for a server with a stop command",
    ],
    [
      "has a server whose logs has nothing to run",
      { servers: [{ ...db, logs: [] }] },
      "servers.0: Its logs needs a command",
    ],
    [
      "gives a job a port",
      { jobs: [{ ...migrate, port: 80 }] },
      "jobs.0.port is not a setting devloop knows",
    ],
    [
      "gives a server a port that is no port",
      { servers: [{ ...api, port: 70000 }] },
      "servers.0.port must be <= 65535",
    ],
    ["sets a list it does not know", { cronjobs: [] }, "cronjobs is not a setting devloop knows"],
  ])("names what is wrong when it %s, listing no programs", (_state, programs, problem) => {
    const { file, path } = writeProgramsJson(programs);

    expect(file.load()).toEqual({
      definitions: { servers: [], jobs: [] },
      problems: [`${problem} (${path})`],
    });
  });

  it("lists the servers and the jobs it holds, either list left out being empty", () => {
    expect([
      writeProgramsJson({ servers: [api, db], jobs: [migrate] }).file.load(),
      writeProgramsJson({ jobs: [migrate] }).file.load(),
    ]).toEqual([
      { definitions: { servers: [api, db], jobs: [migrate] }, problems: [] },
      { definitions: { servers: [], jobs: [migrate] }, problems: [] },
    ]);
  });

  it("refuses to save over what it could not read, saying so", () => {
    const { file, path } = writeProgramsFile("servers: [unclosed");

    expect({
      refused: file.save({ servers: [api], jobs: [] }),
      left: readFileSync(path, "utf8"),
    }).toEqual({
      refused: "programs.yaml could not be read; fix it first",
      left: "servers: [unclosed",
    });
  });

  it("holds the programs saved to it, in a project that had no such file, leaving out a list that is empty", () => {
    const { file, path } = writeProgramsFile();

    file.save({ servers: [api], jobs: [] });

    expect({ loaded: file.load(), written: readFileSync(path, "utf8") }).toEqual({
      loaded: { definitions: { servers: [api], jobs: [] }, problems: [] },
      written:
        "servers:\n  - name: api\n    command: [make, watch]\n    cwd: src/api\n    port: 8100\n",
    });
  });
});
