import { Type } from "typebox";
import { defineStrictObject, forbidToProjects } from "./schema.ts";

export const LazygitSchema = defineStrictObject({
  command: forbidToProjects(Type.Array(Type.String(), { minItems: 1 })),
  tmux: Type.Union([Type.Literal("split"), Type.Literal("popup")]),
});
