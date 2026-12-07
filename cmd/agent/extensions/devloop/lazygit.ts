import { Type } from "typebox";
import { closed, yoursOnly } from "./schema.ts";

export const LazygitSchema = closed({
  command: yoursOnly(Type.Array(Type.String(), { minItems: 1 })),
  tmux: Type.Union([Type.Literal("split"), Type.Literal("popup")]),
});
