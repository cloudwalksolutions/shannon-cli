import { Type } from "typebox";
import { closed, forbidToProjects } from "./schema.ts";

export const LazygitSchema = closed({
  command: forbidToProjects(Type.Array(Type.String(), { minItems: 1 })),
  tmux: Type.Union([Type.Literal("split"), Type.Literal("popup")]),
});
