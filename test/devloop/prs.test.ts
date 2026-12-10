import { describe, expect, it } from "vitest";
import type { PrSource } from "../../cmd/agent/extensions/devloop/prs.ts";
import { PullRequests } from "../../cmd/agent/extensions/devloop/pull-requests.ts";
import { Scopes } from "../../cmd/agent/extensions/devloop/scopes.ts";
import { fakeScopesFile, spyExecWithReplies } from "./doubles.ts";

const github: PrSource = {
  list: ["gh", "pr", "list", "--search", "{search}", "--json", "number,title,headRefName,url"],
  fields: { id: "number", title: "title", branch: "headRefName", url: "url" },
  open: ["gh", "pr", "view", "{id}", "--web"],
  rename: ["gh", "pr", "edit", "{id}", "--title", "{title}"],
};

const scopes = new Scopes("mine", {
  defaults: { mine: ["author:@me"], both: ["author:@me", "review-requested:@me"] },
  user: fakeScopesFile(),
  project: {},
});

const ignoreError = () => {};

function buildPullRequests(replies: Parameters<typeof spyExecWithReplies>[0], source = github) {
  const { exec, calls } = spyExecWithReplies({ git: { stdout: "main\n" }, ...replies });
  return { pullRequests: new PullRequests(source, scopes, () => exec, ignoreError), calls };
}

const listMinePrs = (replies: Parameters<typeof spyExecWithReplies>[0], source = github) =>
  buildPullRequests(replies, source).pullRequests.list("mine");

describe("a PR opened by the pull requests", () => {
  it("is opened with the configured command, its id and url filled in", async () => {
    const opening = { ...github, open: ["open", "{url}", "--pr={id}"] };
    const { pullRequests, calls } = buildPullRequests({ open: { stdout: "" } }, opening);

    await pullRequests.open({ id: "9", title: "SSO", branch: "b", url: "https://gh/9" });

    expect(calls).toEqual([["open", "https://gh/9", "--pr=9"]]);
  });
});

describe("PRs listed by the pull requests", () => {
  it("say which are drafts, when the source names that field", async () => {
    const source: PrSource = { ...github, fields: { ...github.fields, draft: "isDraft" } };
    const rows = [
      { number: 1, title: "WIP", headRefName: "a", url: "u", isDraft: true },
      { number: 2, title: "Ready", headRefName: "b", url: "u", isDraft: false },
    ];

    const { items = [] } = await listMinePrs({ gh: { stdout: JSON.stringify(rows) } }, source);

    expect(items.map((pr) => pr.draft)).toEqual([true, false]);
  });

  it("fail with a search's own error", async () => {
    const listed = await listMinePrs({ gh: { stderr: "gh: not logged in", code: 4 } });

    expect(listed.error).toBe("gh: not logged in");
  });

  it("keep only the visible text of a PR, dropping what would steer the terminal", async () => {
    const row = {
      number: 4,
      title: "\x1b[2JClear\rthe \x1b]52;c;c2VjcmV0\x07screen",
      headRefName: "feat/\x1b[31mred",
      url: "u",
    };

    const { items } = await listMinePrs({ gh: { stdout: JSON.stringify([row]) } });

    expect(items).toEqual([{ id: "4", title: "Clear the screen", branch: "feat/red", url: "u" }]);
  });

  it.each([
    ["id", { title: "SSO", headRefName: "feat/login", url: "u" }, "gh printed a PR with no number"],
    ["title", { number: 4, headRefName: "feat/login", url: "u" }, "gh printed a PR with no title"],
    ["branch", { number: 4, title: "SSO", url: "u" }, "gh printed a PR with no headRefName"],
  ])("fail naming the field when a PR has no %s, in place of a PR called undefined", async (_field, row, why) => {
    const listed = await listMinePrs({ gh: { stdout: JSON.stringify([row]) } });

    expect(listed.error).toBe(why);
  });

  it("leave a PR's page empty when the row names none", async () => {
    const row = { number: 4, title: "SSO", headRefName: "feat/login" };

    const { items } = await listMinePrs({ gh: { stdout: JSON.stringify([row]) } });

    expect(items?.[0].url).toBe("");
  });

  it("join the scope's searches, showing a PR found by more than one only once", async () => {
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
    const exec = async (command: string, args: string[]) => ({
      stdout: command === "git" ? "main\n" : JSON.stringify(found[args[args.indexOf("--search") + 1]]),
      stderr: "",
      code: 0,
    });

    const { items } = await new PullRequests(github, scopes, () => exec, ignoreError).list("both");

    expect(items).toEqual([
      { id: "3", title: "mine", branch: "b3", url: "https://gh/3" },
      { id: "2", title: "both", branch: "b2", url: "https://gh/2" },
      { id: "1", title: "theirs", branch: "b1", url: "https://gh/1" },
    ]);
  });
});
