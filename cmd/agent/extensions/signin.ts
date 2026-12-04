import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const LAPSED = "Your sign-in to Shannon has lapsed; run: shannon login, then send your message again.";

export default function (pi: ExtensionAPI) {
  pi.on("message_end", (event) => {
    const { message } = event;
    if (message.role !== "assistant" || !message.errorMessage?.includes("auth failed for provider shannon")) return;
    return { message: { ...message, errorMessage: LAPSED } };
  });
}
