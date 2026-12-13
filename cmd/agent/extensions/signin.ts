import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

export const LAPSED =
  "Your sign-in to Shannon has lapsed; run: shannon login, then send your message again.";

export const RENEWING = "Your sign-in to Shannon lapsed; signing you in again in the browser…";

export const formatSignInFailure = (reason: string) =>
  `Signing in again did not finish: ${reason}. Run: shannon login, then send your message again.`;

const isLapsed = (errorMessage: string | undefined) =>
  errorMessage?.includes("auth failed for provider shannon");

async function signInAgain(pi: ExtensionAPI): Promise<string | undefined> {
  try {
    const login = await pi.exec("shannon", ["login"]);
    return login.code === 0 ? undefined : login.stderr.trim();
  } catch (error) {
    return (error as Error).message;
  }
}

export default function (pi: ExtensionAPI) {
  let isSigningIn = false;
  let lastAsked: Parameters<ExtensionAPI["sendUserMessage"]>[0] | undefined;
  const renewSignIn = async (ctx: ExtensionContext) => {
    const failure = await signInAgain(pi);
    if (failure !== undefined) ctx.ui.notify(formatSignInFailure(failure), "error");
    else if (lastAsked !== undefined) await pi.sendUserMessage(lastAsked);
  };
  const startSignIn = (ctx: ExtensionContext) => {
    if (isSigningIn) return;
    isSigningIn = true;
    void renewSignIn(ctx).finally(() => {
      isSigningIn = false;
    });
  };
  pi.on("message_end", (event, ctx) => {
    const { message } = event;
    if (message.role === "user") lastAsked = message.content;
    if (message.role !== "assistant" || !isLapsed(message.errorMessage)) return;
    if (!ctx.hasUI) return { message: { ...message, errorMessage: LAPSED } };
    startSignIn(ctx);
    return { message: { ...message, errorMessage: RENEWING } };
  });
}
