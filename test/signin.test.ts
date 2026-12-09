import { describe, expect, it } from "vitest";
import signin, { LAPSED } from "../cmd/agent/extensions/signin.ts";
import { loadExtension } from "./extension.ts";

type Ended = { role: string; errorMessage?: string };

function endMessage(message: Ended) {
  const onEnd =
    loadExtension(signin).handlerOf<(event: { message: Ended }) => { message: Ended } | undefined>("message_end");
  return onEnd({ message })?.message ?? message;
}

describe("signin", () => {
  it("leaves errors that are not about signing in to Shannon as they are", () => {
    const refused = '403 "This authentication method does not have sufficient permissions"';

    expect(endMessage({ role: "assistant", errorMessage: refused }).errorMessage).toBe(refused);
  });

  it("tells the user to sign in again when Shannon's credentials cannot be had", () => {
    const lapsed =
      'API key auth failed for provider shannon: Failed to resolve provider "shannon" header "cf-access-token"';

    expect(endMessage({ role: "assistant", errorMessage: lapsed }).errorMessage).toBe(LAPSED);
  });
});
