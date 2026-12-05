import { Type } from "typebox";
import { closed } from "./schema.ts";

export const LazygitSchema = closed({
  command: Type.Array(Type.String(), { minItems: 1 }),
  tmux: Type.Union([Type.Literal("split"), Type.Literal("popup")]),
});
