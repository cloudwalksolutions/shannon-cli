import type { Paint } from "../../cmd/agent/extensions/devloop/panel.ts";

export const plain: Paint = { fg: (_token, text) => text, bg: (_token, text) => text };

export const tagged: Paint = { fg: (token, text) => `<${token}>${text}`, bg: (_token, text) => text };

export const selection: Paint = { fg: (_token, text) => text, bg: (_token, text) => `[${text}]` };
