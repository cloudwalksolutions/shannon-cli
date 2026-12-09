import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";

export type Prompts = {
  askText(question: string, initialText?: string): Promise<string | undefined>;
  confirm(question: string): Promise<boolean>;
};

export function buildPrompts(ui: Pick<ExtensionUIContext, "input" | "editor" | "confirm">): Prompts {
  return {
    askText: (question, initialText) =>
      initialText === undefined ? ui.input(question) : ui.editor(question, initialText),
    confirm: (question) => ui.confirm(question, ""),
  };
}
