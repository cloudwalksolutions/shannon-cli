import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";

export type Ask = {
  for(question: string, filledIn?: string): Promise<string | undefined>;
  whether(question: string): Promise<boolean>;
};

export function askThrough(ui: Pick<ExtensionUIContext, "input" | "editor" | "confirm">): Ask {
  return {
    for: (question, filledIn) => (filledIn === undefined ? ui.input(question) : ui.editor(question, filledIn)),
    whether: (question) => ui.confirm(question, ""),
  };
}
