import { describe, expect, it } from "vitest";
import { Pipeline } from "../../cmd/agent/extensions/devloop/pipeline.ts";
import type { Provider } from "../../cmd/agent/extensions/devloop/runs.ts";
import { run, spyExecWithReplies } from "./doubles.ts";

const github: Provider = {
  list: [
    "gh",
    "run",
    "list",
    "--branch",
    "{branch}",
    "--json",
    "databaseId,name,status,conclusion,url",
  ],
  logs: ["gh", "run", "view", "{id}", "--log"],
  view: ["gh", "run", "view", "{id}", "--json", "databaseId,name,status,conclusion,url"],
  fields: { id: "databaseId", name: "name", url: "url", status: ["conclusion", "status"] },
  status: { in_progress: "running", success: "pass", failure: "fail", skipped: "skipped" },
};

function buildPipeline(replies: Parameters<typeof spyExecWithReplies>[0], provider = github) {
  const { exec, calls } = spyExecWithReplies(replies);
  return { pipeline: new Pipeline(provider, () => exec), calls };
}

const listRunsOnMain = (replies: Parameters<typeof spyExecWithReplies>[0], provider = github) =>
  buildPipeline(replies, provider).pipeline.listRuns("main");

const readError = (asked: Promise<unknown>) =>
  asked.then(
    () => undefined,
    (error: Error) => error.message,
  );

describe("a run's logs, from the pipeline", () => {
  it("are printed by the provider's logs command, the run's id filled in", async () => {
    const { pipeline, calls } = buildPipeline({ gh: { stdout: "build\tok\n" } });

    expect({ logs: await pipeline.readLogs({ ...run("ci"), id: "42" }), calls }).toEqual({
      logs: "build\tok\n",
      calls: [["gh", "run", "view", "42", "--log"]],
    });
  });

  it("are only the newest 64 KiB when they are very long", async () => {
    const { pipeline } = buildPipeline({ gh: { stdout: `${"x".repeat(70_000)}the end` } });

    const kept = await pipeline.readLogs(run("ci"));

    expect({ length: kept.length, newest: kept.slice(-7) }).toEqual({
      length: 64 * 1024,
      newest: "the end",
    });
  });
});

describe("a run looked up by the pipeline", () => {
  it("fails with the command's own error when it exits non-zero", async () => {
    const { pipeline } = buildPipeline({ gh: { stderr: "run 7 not found", code: 1 } });

    expect(await readError(pipeline.lookUp(run("7")))).toBe("run 7 not found");
  });

  it.each([
    ["is not JSON", "✓ ci"],
    ["is a list, not one run", "[]"],
    ["is not an object", "null"],
  ])("fails naming the command when what it prints %s", async (_how, stdout) => {
    const { pipeline } = buildPipeline({ gh: { stdout } });

    expect(await readError(pipeline.lookUp(run("7")))).toBe("gh did not print a JSON object");
  });

  it("fails naming the field when the run it prints has no id", async () => {
    const { pipeline } = buildPipeline({
      gh: { stdout: JSON.stringify({ name: "ci", status: "completed" }) },
    });

    expect(await readError(pipeline.lookUp(run("7")))).toBe("gh printed a run with no databaseId");
  });

  it("is the run the command prints, with the id it was asked for filled in", async () => {
    const row = { databaseId: 7, name: "ci", url: "u", status: "completed", conclusion: "success" };
    const { pipeline, calls } = buildPipeline({ gh: { stdout: JSON.stringify(row) } });

    expect({ run: await pipeline.lookUp(run("7")), calls }).toEqual({
      run: { id: "7", name: "ci", url: "u", status: "pass" },
      calls: [["gh", "run", "view", "7", "--json", "databaseId,name,status,conclusion,url"]],
    });
  });
});

describe("runs listed by the pipeline", () => {
  it.each([
    [
      "the command's own error when it exits non-zero",
      { stderr: "gh: not logged in", code: 4 },
      "gh: not logged in",
    ],
    [
      "the command and its exit code when it says nothing about why",
      { code: 1 },
      "gh exited with 1",
    ],
    [
      "that the command took too long when it was stopped at its limit",
      { code: 143, killed: true },
      "gh took too long and was stopped",
    ],
    [
      "the command when its output is not a JSON list",
      { stdout: "STATUS  NAME\n✓ ci" },
      "gh did not print a JSON list",
    ],
  ])("fail naming %s", async (_what, reply, why) => {
    expect(await listRunsOnMain({ gh: reply })).toEqual({ branch: "main", error: why });
  });

  it.each(["stale", "constructor", "toString"])(
    "show the unmapped status %s as unknown",
    async (word) => {
      const rows = [{ databaseId: 7, name: "ci", url: "u", status: "completed", conclusion: word }];

      const { items } = await listRunsOnMain({ gh: { stdout: JSON.stringify(rows) } });

      expect(items?.[0].status).toBe("unknown");
    },
  );

  it("come from a provider that has no page to open for a run", async () => {
    const pageless: Provider = {
      list: ["cloud", "runs", "--branch", "{branch}"],
      fields: { id: "id", name: "flow", status: ["status"] },
      status: { succeeded: "pass" },
    };
    const rows = [{ id: "api-x7", flow: "api", status: "succeeded" }];

    const { items } = await listRunsOnMain({ cloud: { stdout: JSON.stringify(rows) } }, pageless);

    expect(items).toEqual([{ id: "api-x7", name: "api", url: "", status: "pass" }]);
  });

  it("say what a run is for and when it started, when the provider names those fields", async () => {
    const provider: Provider = {
      ...github,
      fields: { ...github.fields, title: "displayTitle", age: "createdAt" },
    };
    const rows = [
      {
        databaseId: 1,
        name: "ci",
        displayTitle: "Fix \x1b[31mlogin",
        createdAt: "2026-12-05T10:00:00Z",
      },
      { databaseId: 2, name: "lint", displayTitle: "", createdAt: "yesterday-ish" },
    ];

    const { items = [] } = await listRunsOnMain({ gh: { stdout: JSON.stringify(rows) } }, provider);

    expect(items.map(({ title, started }) => ({ title, started }))).toEqual([
      { title: "Fix login", started: Date.parse("2026-12-05T10:00:00Z") },
      { title: "", started: undefined },
    ]);
  });

  it("map a status that is still empty through the provider's empty word", async () => {
    const provider: Provider = { ...github, status: { "": "running" } };
    const rows = [{ databaseId: 3, name: "ci", url: "u", status: "", conclusion: "" }];

    const { items } = await listRunsOnMain({ gh: { stdout: JSON.stringify(rows) } }, provider);

    expect(items?.[0].status).toBe("running");
  });

  it("keep only the visible text of a run's name", async () => {
    const rows = [
      {
        databaseId: 5,
        name: "\x1b[2Jc\x1b[31mi",
        url: "u",
        status: "completed",
        conclusion: "success",
      },
    ];

    const { items } = await listRunsOnMain({ gh: { stdout: JSON.stringify(rows) } });

    expect(items?.[0].name).toBe("ci");
  });

  it.each([
    ["id", { name: "ci", url: "u", status: "completed" }, "gh printed a run with no databaseId"],
    [
      "name",
      { databaseId: 5, name: null, url: "u", status: "completed" },
      "gh printed a run with no name",
    ],
  ])(
    "fail naming the field when a run has no %s, in place of a run called undefined",
    async (_field, row, why) => {
      expect(await listRunsOnMain({ gh: { stdout: JSON.stringify([row]) } })).toEqual({
        branch: "main",
        error: why,
      });
    },
  );

  it("leave a run's page empty when the row names none", async () => {
    const rows = [{ databaseId: 5, name: "ci", status: "completed", conclusion: "success" }];

    const { items } = await listRunsOnMain({ gh: { stdout: JSON.stringify(rows) } });

    expect(items?.[0].url).toBe("");
  });

  it("map each row to a run, reading the first status field that is set", async () => {
    const rows = [
      { databaseId: 2, name: "lint", url: "https://gh/2", status: "in_progress", conclusion: "" },
      {
        databaseId: 1,
        name: "ci",
        url: "https://gh/1",
        status: "completed",
        conclusion: "success",
      },
    ];

    const { items } = await listRunsOnMain({ gh: { stdout: JSON.stringify(rows) } });

    expect(items).toEqual([
      { id: "2", name: "lint", url: "https://gh/2", status: "running" },
      { id: "1", name: "ci", url: "https://gh/1", status: "pass" },
    ]);
  });

  it("fill the branch into the command", async () => {
    const { pipeline, calls } = buildPipeline({ gh: { stdout: "[]" } });

    await pipeline.listRuns("feat/login");

    expect(calls).toEqual([
      [
        "gh",
        "run",
        "list",
        "--branch",
        "feat/login",
        "--json",
        "databaseId,name,status,conclusion,url",
      ],
    ]);
  });
});
