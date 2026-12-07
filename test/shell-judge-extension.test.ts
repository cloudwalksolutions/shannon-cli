import { describe, expect, it } from "vitest";
import { judgingShell, LINK } from "../cmd/agent/extensions/shell-judge.ts";
import { pluggedIn } from "./extension.ts";

type Ask = { surface?: string; command?: string; accessIntent?: { surface: string } };
type Authorizes = (ask: Ask) => Promise<unknown>;

type Answering = { provider: string; id: string; answers: string | Error };

function aSessionWhere(models: Answering[], active = models.at(-1)) {
  const asked: string[] = [];
  const registered: Record<string, Authorizes> = {};
  let registrations = 0;
  const permissions = {
    registerAuthorizer: (name: string, authorize: Authorizes) => {
      registrations += 1;
      registered[name] = authorize;
      return () => delete registered[name];
    },
  };
  const session = pluggedIn(judgingShell(async () => permissions));
  session.handlerOf<(event: unknown, ctx: unknown) => void>("session_start")(
    {},
    {
      model: active,
      modelRegistry: {
        getAvailable: () => models,
        complete: async (model: Answering) => {
          asked.push(`${model.provider}/${model.id}`);
          if (model.answers instanceof Error) throw model.answers;
          return { content: [{ type: "text", text: model.answers }] };
        },
      },
    },
  );
  const ready = () => session.listenerOn<(data: unknown) => void>("permissions:ready")({ sessionId: "s1" });
  return { session, ready, registered, asked, registrations: () => registrations };
}

const settled = () => new Promise((done) => setTimeout(done, 0));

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
    const listen = pluggedIn(judgingShell(permissionsOf)).listenerOn<(data: unknown) => void>("permissions:ready");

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
