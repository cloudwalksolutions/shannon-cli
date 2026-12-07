import { describe, expect, it } from "vitest";
import { listPrs, openPr, type PrSource } from "../../cmd/agent/extensions/devloop/prs.ts";
import { spyExec, spyExecAnswering } from "./doubles.ts";

const github: PrSource = {
  list: ["gh", "pr", "list", "--search", "{search}", "--json", "number,title,headRefName,url"],
  fields: { id: "number", title: "title", branch: "headRefName", url: "url" },
  open: ["gh", "pr", "view", "{id}", "--web"],
};

describe("openPr", () => {
  it("fails with the command's own error when it exits non-zero", async () => {
    const { exec } = spyExecAnswering({ gh: { stderr: "gh: no browser found\n", code: 1 } });

    await expect(openPr(exec, github, { id: "9", title: "SSO", branch: "b", url: "u" })).rejects.toThrow(
      "gh: no browser found",
    );
  });

  it("runs the configured command with the PR's id and url filled in", async () => {
    const { exec, calls } = spyExec();

    await openPr(
      exec,
      { ...github, open: ["open", "{url}", "--pr={id}"] },
      { id: "9", title: "SSO", branch: "b", url: "https://gh/9" },
    );

    expect(calls).toEqual([["open", "https://gh/9", "--pr=9"]]);
  });
});

describe("listPrs", () => {
  it("says which PRs are drafts, when the source names that field", async () => {
    const source: PrSource = { ...github, fields: { ...github.fields, draft: "isDraft" } };
    const rows = [
      { number: 1, title: "WIP", headRefName: "a", url: "u", isDraft: true },
      { number: 2, title: "Ready", headRefName: "b", url: "u", isDraft: false },
    ];
    const { exec } = spyExecAnswering({ gh: { stdout: JSON.stringify(rows) } });

    const prs = await listPrs(exec, source, ["is:open"]);

    expect(prs.map((pr) => pr.draft)).toEqual([true, false]);
  });

  it("fails with a search's own error", async () => {
    const { exec } = spyExecAnswering({ gh: { stderr: "gh: not logged in", code: 4 } });

    await expect(listPrs(exec, github, ["author:@me"])).rejects.toThrow("gh: not logged in");
  });

  it("keeps only the visible text of a PR, dropping what would steer the terminal", async () => {
    const row = {
      number: 4,
      title: "\x1b[2JClear\rthe \x1b]52;c;c2VjcmV0\x07screen",
      headRefName: "feat/\x1b[31mred",
      url: "u",
    };
    const { exec } = spyExecAnswering({ gh: { stdout: JSON.stringify([row]) } });

    expect(await listPrs(exec, github, ["author:@me"])).toEqual([
      { id: "4", title: "Clear the screen", branch: "feat/red", url: "u" },
    ]);
  });

  it.each([
    ["id", { title: "SSO", headRefName: "feat/login", url: "u" }, "gh printed a PR with no number"],
    ["title", { number: 4, headRefName: "feat/login", url: "u" }, "gh printed a PR with no title"],
    ["branch", { number: 4, title: "SSO", url: "u" }, "gh printed a PR with no headRefName"],
  ])("fails naming the field when a PR has no %s, in place of a PR called undefined", async (_field, row, why) => {
    const { exec } = spyExecAnswering({ gh: { stdout: JSON.stringify([row]) } });

    await expect(listPrs(exec, github, ["author:@me"])).rejects.toThrow(why);
  });

  it("leaves a PR's page empty when the row names none", async () => {
    const row = { number: 4, title: "SSO", headRefName: "feat/login" };
    const { exec } = spyExecAnswering({ gh: { stdout: JSON.stringify([row]) } });

    expect((await listPrs(exec, github, ["author:@me"]))[0].url).toBe("");
  });

  it("joins its searches, showing a PR found by more than one only once", async () => {
    const pr = (number: number, title: string) => ({
      number,
      title,
      headRefName: `b${number}`,
      url: `https://gh/${number}`,
    });
    const found: Record<string, unknown[]> = {
      "author:@me": [pr(3, "mine"), pr(2, "both")],
      "review-requested:@me": [pr(2, "both"), pr(1, "theirs")],
    };
    const exec = async (_command: string, args: string[]) => ({
      stdout: JSON.stringify(found[args[args.indexOf("--search") + 1]]),
      stderr: "",
      code: 0,
    });

    const prs = await listPrs(exec, github, ["author:@me", "review-requested:@me"]);

    expect(prs).toEqual([
      { id: "3", title: "mine", branch: "b3", url: "https://gh/3" },
      { id: "2", title: "both", branch: "b2", url: "https://gh/2" },
      { id: "1", title: "theirs", branch: "b1", url: "https://gh/1" },
    ]);
  });
});
