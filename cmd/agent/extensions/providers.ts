import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const SHANNONS_OWN = ["shannon", "local"];

export default function (pi: ExtensionAPI) {
  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "tui") return;
    const connected = ctx.modelRegistry.getAvailable().map((model) => model.provider);
    const others = [...new Set(connected)].filter((provider) => !SHANNONS_OWN.includes(provider));
    if (others.length === 0) return;
    ctx.ui.notify(
      `Also connected: ${others.join(", ")}. /model switches model (Ctrl+S keeps it as the default); /login adds a provider.`,
      "info",
    );
  });
}
