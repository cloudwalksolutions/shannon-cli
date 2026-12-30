import { describe, expect, it, vi } from "vitest";
import signin, { formatSignInFailure, LAPSED, RENEWING } from "../cmd/agent/extensions/signin.ts";
import { type Reply, spyPi } from "./extension.ts";

type Ended = { role: string; errorMessage?: string; content?: { type: string; text: string }[] };

const LAPSED_ERROR =
  'API key auth failed for provider shannon: Failed to resolve provider "shannon" header "cf-access-token"';

const ok = (): Reply => ({ stdout: "", stderr: "", code: 0 });
const failed = (stderr: string): Reply => ({ stdout: "", stderr, code: 1 });

type Given = { hasUI?: boolean; replies?: Record<string, Reply | Promise<Reply>> };

function openSignIn({ hasUI = true, replies = {} }: Given = {}) {
  const ran: string[] = [];
  const pi = spyPi(async (command, args) => {
    const line = [command, ...args].join(" ");
    ran.push(line);
    return replies[line] ?? ok();
  });
  signin(pi.api);
  const notes: string[][] = [];
  const ctx = {
    hasUI,
    ui: { notify: (message: string, level: string) => notes.push([message, level]) },
  };
  const end = (message: Ended) =>
    pi.handlerOf<(event: { message: Ended }, ctx: unknown) => { message: Ended } | undefined>(
      "message_end",
    )({ message }, ctx)?.message ?? message;
  const send = (text: string) => end({ role: "user", content: [{ type: "text", text }] });
  const lapse = () => end({ role: "assistant", errorMessage: LAPSED_ERROR });
  return { ran, notes, sentAgain: pi.sentAsUser, end, send, lapse };
}

describe("a reply that fails because the sign-in lapsed", () => {
  it("leaves errors that are not about signing in to Shannon as they are", () => {
    const refused = '403 "This authentication method does not have sufficient permissions"';

    expect(openSignIn().end({ role: "assistant", errorMessage: refused }).errorMessage).toBe(
      refused,
    );
  });

  it("tells the user to sign in again, opening nothing, when nobody is at the terminal", async () => {
    const { lapse, ran } = openSignIn({ hasUI: false });

    const said = lapse().errorMessage;
    await Promise.resolve();

    expect({ said, ran }).toEqual({ said: LAPSED, ran: [] });
  });

  it.each([
    [
      "the browser sign-in does not finish",
      failed("signing in to Cloudflare Access did not finish: closed"),
    ],
    ["shannon itself cannot be run", new Error("spawn shannon ENOENT")],
  ])(
    "says why signing in again did not finish, and sends nothing again, when %s",
    async (_when, failure) => {
      const reply = failure instanceof Error ? Promise.reject(failure) : failure;
      const { send, lapse, notes, sentAgain } = openSignIn({ replies: { "shannon login": reply } });
      send("check the build");

      const said = lapse().errorMessage;

      const reason = failure instanceof Error ? failure.message : failure.stderr;
      await vi.waitFor(() => expect(notes).toEqual([[formatSignInFailure(reason), "error"]]));
      expect({ said, sentAgain }).toEqual({ said: RENEWING, sentAgain: [] });
    },
  );

  it("signs in again in the browser, then sends the failed message again once", async () => {
    const { send, lapse, ran, sentAgain, notes } = openSignIn();
    send("check the build");

    lapse();
    await vi.waitFor(() => expect(sentAgain).toHaveLength(1));

    expect({ ran, sentAgain, notes }).toEqual({
      ran: ["shannon login"],
      sentAgain: [[{ type: "text", text: "check the build" }]],
      notes: [],
    });
  });

  it("opens one browser sign-in when a second reply lapses while the first sign-in is open", async () => {
    let finishLogin!: (reply: Reply) => void;
    const login = new Promise<Reply>((resolve) => {
      finishLogin = resolve;
    });
    const { lapse, ran } = openSignIn({ replies: { "shannon login": login } });

    lapse();
    lapse();
    finishLogin(ok());
    await login;
    await Promise.resolve();

    expect(ran).toEqual(["shannon login"]);
  });
});
