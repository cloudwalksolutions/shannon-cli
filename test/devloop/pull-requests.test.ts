import { describe, expect, it } from "vitest";
import { PullRequests } from "../../cmd/agent/extensions/devloop/pull-requests.ts";
import { Scopes } from "../../cmd/agent/extensions/devloop/scopes.ts";
import { fakeScopesFile, pr, spyExecWithReplies } from "./doubles.ts";

const source = {
  list: ["prs", "{search}"],
  fields: { id: "number", title: "title", branch: "branch", url: "url" },
  open: ["prs", "open", "{id}"],
  rename: ["prs", "rename", "{id}", "{title}"],
};

const scopes = new Scopes("all", {
  defaults: { mine: ["author:@me"], all: ["is:open"] },
  user: fakeScopesFile(),
  project: {},
});

describe("PullRequests", () => {
  it("lists a scope's PRs beside the checked-out branch", async () => {
    const { exec, calls } = spyExecWithReplies({
      git: { stdout: "feature\n" },
      prs: { stdout: JSON.stringify([{ number: 9, title: "Sign in", branch: "feature", url: "u" }]) },
    });
    const pullRequests = new PullRequests(
      source,
      scopes,
      () => exec,
      () => {},
    );

    const listed = await pullRequests.list("mine");

    expect({ listed, asked: calls.filter(([command]) => command === "prs") }).toEqual({
      listed: { branch: "feature", items: [{ id: "9", title: "Sign in", branch: "feature", url: "u" }] },
      asked: [["prs", "author:@me"]],
    });
  });

  it("says why instead of listing when nothing is checked out, and keeps the branch beside a search's error", async () => {
    const listedWith = (replies: Parameters<typeof spyExecWithReplies>[0]) =>
      new PullRequests(
        source,
        scopes,
        () => spyExecWithReplies(replies).exec,
        () => {},
      ).list("mine");

    expect([
      await listedWith({ git: { stderr: "fatal: not a git repository\n", code: 128 } }),
      await listedWith({ git: { stdout: "feat/login\n" }, prs: { stderr: "gh: not logged in\n", code: 4 } }),
    ]).toEqual([
      { branch: "", error: "Not a git repository" },
      { branch: "feat/login", error: "gh: not logged in" },
    ]);
  });

  it("opens a PR, saying why when it could not", async () => {
    const said: string[] = [];
    const { exec } = spyExecWithReplies({ prs: { stderr: "no browser", code: 1 } });
    const pullRequests = new PullRequests(
      source,
      scopes,
      () => exec,
      (why) => said.push(why),
    );

    await pullRequests.open(pr("9"));

    expect(said).toEqual(["Couldn't open PR #9: no browser"]);
  });

  it("renames a PR with its command, and says why when it could not", async () => {
    const { exec, calls } = spyExecWithReplies({ prs: { stderr: "not logged in", code: 1 } });
    const pullRequests = new PullRequests(
      source,
      scopes,
      () => exec,
      () => {},
    );

    const said = await pullRequests.rename(pr("9"), "Better title");

    expect({ said, calls }).toEqual({
      said: "Couldn't rename PR #9: not logged in",
      calls: [["prs", "rename", "9", "Better title"]],
    });
  });
});
