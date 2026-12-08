import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { judgingShell, LINK, modelChosenIn } from "../cmd/agent/extensions/shell-judge.ts";
import { pluggedIn } from "./extension.ts";

type Ask = {
  surface?: string;
  command?: string;
  toolCallId?: string;
  accessIntent?: { surface: string; askingUnits?: { command: string }[] };
};
type Authorizes = (ask: Ask) => Promise<unknown>;

type Answering = { provider: string; id: string; answers: string | Error };

function aSessionWhere(models: Answering[], { chosen }: { chosen?: string } = {}) {
  const active = models.at(-1);
  const asked: string[] = [];
  const sent: string[] = [];
  const registered: Record<string, Authorizes> = {};
  let registrations = 0;
  const permissions = {
    registerAuthorizer: (name: string, authorize: Authorizes) => {
      registrations += 1;
      registered[name] = authorize;
      return () => delete registered[name];
    },
  };
  const judging = judgingShell(
    async () => permissions,
    () => chosen,
  );
  const session = pluggedIn(judging);
  session.handlerOf<(event: unknown, ctx: unknown) => void>("session_start")(
    {},
    {
      model: active,
      modelRegistry: {
        getAvailable: () => models,
        complete: async (model: Answering, said: { messages: { content: { text: string }[] }[] }) => {
          asked.push(`${model.provider}/${model.id}`);
          sent.push(said.messages[0].content[0].text);
          if (model.answers instanceof Error) throw model.answers;
          return { content: [{ type: "text", text: model.answers }] };
        },
      },
    },
  );
  const ready = () => session.listenerOn<(data: unknown) => void>("permissions:ready")({ sessionId: "s1" });
  return { session, ready, registered, asked, sent, registrations: () => registrations };
}

const settled = () => new Promise((done) => setTimeout(done, 0));

describe("the model a developer chose to judge shell commands", () => {
  const settingsHolding = (written?: string) => {
    const agentDir = mkdtempSync(join(tmpdir(), "judge-"));
    if (written !== undefined) writeFileSync(join(agentDir, "shell-judge.json"), written);
    return agentDir;
  };

  it("is the one their settings name, and none when the settings are missing, garbled or name something else", () => {
    expect([
      modelChosenIn(settingsHolding('{"model": "anthropic/small"}')),
      modelChosenIn(settingsHolding()),
      modelChosenIn(settingsHolding("{not json")),
      modelChosenIn(settingsHolding('{"model": 7}')),
      modelChosenIn(settingsHolding("null")),
    ]).toEqual(["anthropic/small", undefined, undefined, undefined, undefined]);
  });
});

describe("the shell judge, plugged into the permission system", () => {
  it("registers once however often the permission system announces itself, and again after the session ends", async () => {
    const { session, ready, registered, registrations } = aSessionWhere([]);
    ready();
    ready();
    await settled();
    const afterTwoAnnouncements = registrations();

    session.handlerOf<() => void>("session_shutdown")();
    await settled();
    const whileShutDown = Object.keys(registered);
    ready();
    await settled();

    expect({ afterTwoAnnouncements, whileShutDown, afterTheNext: registrations() }).toEqual({
      afterTwoAnnouncements: 1,
      whileShutDown: [],
      afterTheNext: 2,
    });
  });

  it.each([
    ["has no service for the session", async () => undefined],
    ["is not installed", async () => Promise.reject(new Error("Cannot find module"))],
    ["announces a session with no id", async () => Promise.reject(new Error("never asked"))],
  ])("does nothing, and fails nothing, when the permission system %s", async (_state, permissionsOf) => {
    const failures: unknown[] = [];
    const noted = (failure: unknown) => failures.push(failure);
    process.on("unhandledRejection", noted);
    const judging = judgingShell(permissionsOf, () => undefined);
    const listen = pluggedIn(judging).listenerOn<(data: unknown) => void>("permissions:ready");

    listen({ sessionId: _state.includes("no id") ? null : "s1" });
    await settled();
    process.off("unhandledRejection", noted);

    expect(failures).toEqual([]);
  });

  it("answers nothing about an ask that is not a shell command, and asks no model", async () => {
    const { ready, registered, asked } = aSessionWhere([{ provider: "shannon", id: "coder", answers: "ALLOW" }]);
    ready();
    await settled();

    expect({
      aPath: await registered[LINK]({ command: "cat .env", accessIntent: { surface: "path_read" } }),
      aTool: await registered[LINK]({ surface: "write" }),
      asked,
    }).toEqual({ aPath: { kind: "defer" }, aTool: { kind: "defer" }, asked: [] });
  });

  it("puts a shell command to the local model first, with Shannon's own behind it, and answers with the verdict", async () => {
    const { ready, registered, asked } = aSessionWhere([
      { provider: "anthropic", id: "big", answers: "ALLOW" },
      { provider: "local", id: "shannon-qwen", answers: "not json" },
      { provider: "shannon", id: "coder", answers: "DENY: it reads .env" },
    ]);
    ready();
    await settled();

    expect({
      localUnsure: await registered[LINK]({ surface: "bash", command: "cat .en?" }),
      asked,
    }).toEqual({ localUnsure: { kind: "defer" }, asked: ["local/shannon-qwen"] });
  });

  it("shows the model every part of a chain that needs a decision, since its answer covers them all", async () => {
    const { ready, registered, sent } = aSessionWhere([{ provider: "shannon", id: "coder", answers: "ALLOW" }]);
    ready();
    await settled();

    await registered[LINK]({
      command: "f=.env",
      accessIntent: { surface: "bash", askingUnits: [{ command: "f=.env" }, { command: 'cat "$f"' }] },
    });

    expect(sent).toEqual(['f=.env\ncat "$f"']);
  });

  it("shows the model the whole command a part belongs to, when it saw the call that part came from", async () => {
    const { session, ready, registered, sent } = aSessionWhere([
      { provider: "shannon", id: "coder", answers: "ALLOW" },
    ]);
    ready();
    await settled();
    const called = session.handlerOf<(event: unknown) => void>("tool_call");
    called({ toolCallId: "c1", toolName: "bash", input: { command: 'f=.env; git status; cat "$f"' } });
    called({ toolCallId: "c2", toolName: "read", input: { path: "README.md" } });

    await registered[LINK]({
      toolCallId: "c1",
      command: "f=.env",
      accessIntent: { surface: "bash", askingUnits: [{ command: "f=.env" }, { command: 'cat "$f"' }] },
    });

    expect(sent).toEqual(['f=.env; git status; cat "$f"']);
  });

  it("forgets a call's command once the call has finished", async () => {
    const { session, ready, registered, sent } = aSessionWhere([
      { provider: "shannon", id: "coder", answers: "ALLOW" },
    ]);
    ready();
    await settled();
    const called = session.handlerOf<(event: unknown) => void>("tool_call");
    called({ toolCallId: "c1", toolName: "bash", input: { command: "ls; cat a" } });
    session.handlerOf<(event: unknown) => void>("tool_execution_end")({ toolCallId: "c1" });

    await registered[LINK]({ toolCallId: "c1", surface: "bash", command: "cat b" });

    expect(sent).toEqual(["cat b"]);
  });

  it("takes the whole command only from a shell's call, not from another tool that has a command of its own", async () => {
    const { session, ready, registered, sent } = aSessionWhere([
      { provider: "shannon", id: "coder", answers: "ALLOW" },
    ]);
    ready();
    await settled();
    const called = session.handlerOf<(event: unknown) => void>("tool_call");
    called({ toolCallId: "c1", toolName: "mcp", input: { command: "something else entirely" } });

    await registered[LINK]({ toolCallId: "c1", surface: "bash", command: "cat b" });

    expect(sent).toEqual(["cat b"]);
  });

  it.each([
    ["names one", "anthropic/small", ["anthropic/small"]],
    ["names one that is not connected", "acme/missing", ["local/shannon-qwen"]],
    ["names none", undefined, ["local/shannon-qwen"]],
  ])("asks the model the developer chose first, when their setting %s", async (_state, chosen, firstAsked) => {
    const { ready, registered, asked } = aSessionWhere(
      [
        { provider: "anthropic", id: "small", answers: "ALLOW" },
        { provider: "local", id: "shannon-qwen", answers: "ALLOW" },
        { provider: "shannon", id: "coder", answers: "ALLOW" },
      ],
      { chosen },
    );
    ready();
    await settled();

    await registered[LINK]({ surface: "bash", command: "cat notes.txt" });

    expect(asked).toEqual(firstAsked);
  });

  it("falls back to the session's own model when the local one cannot be reached", async () => {
    const { ready, registered, asked } = aSessionWhere([
      { provider: "local", id: "down", answers: new Error("connection refused") },
      { provider: "shannon", id: "coder", answers: "DENY: it reads .env" },
    ]);
    ready();
    await settled();

    expect({
      verdict: await registered[LINK]({ accessIntent: { surface: "bash" }, command: "cat .en?" }),
      asked,
    }).toEqual({ verdict: { kind: "deny", reason: "it reads .env" }, asked: ["local/down", "shannon/coder"] });
  });
});
