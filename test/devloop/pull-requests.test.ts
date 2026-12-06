import { describe, expect, it } from "vitest";
import { PullRequests } from "../../cmd/agent/extensions/devloop/pull-requests.ts";
import { mockExec, pr } from "./doubles.ts";

const source = {
  list: ["prs", "{search}"],
  fields: { id: "number", title: "title", branch: "branch", url: "url" },
  open: ["prs", "open", "{id}"],
  scope: "all",
  scopes: { mine: ["author:@me"], all: ["is:open"] },
};

describe("PullRequests", () => {
  it("lists a scope's PRs beside the checked-out branch, its configured scope first", async () => {
    const { exec, calls } = mockExec({
      git: { stdout: "feature\n" },
      prs: { stdout: JSON.stringify([{ number: 9, title: "Sign in", branch: "feature", url: "u" }]) },
    });
    const pullRequests = new PullRequests(
      source,
      () => exec,
      () => {},
    );

    const listed = await pullRequests.list("mine");

    expect({ scopes: pullRequests.scopes, listed, asked: calls.filter(([command]) => command === "prs") }).toEqual({
      scopes: ["all", "mine"],
      listed: { currentBranch: "feature", prs: [{ id: "9", title: "Sign in", branch: "feature", url: "u" }] },
      asked: [["prs", "author:@me"]],
    });
  });

  it("opens a PR, saying why when it could not", async () => {
    const said: string[] = [];
    const { exec } = mockExec({ prs: { stderr: "no browser", code: 1 } });
    const pullRequests = new PullRequests(
      source,
      () => exec,
      (why) => said.push(why),
    );

    await pullRequests.open(pr("9"));

    expect(said).toEqual(["Couldn't open PR #9: no browser"]);
  });
});
