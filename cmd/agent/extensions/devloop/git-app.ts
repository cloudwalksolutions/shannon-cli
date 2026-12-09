import { Type } from "typebox";
import { defineStrictObject, forbidToProjects } from "./schema.ts";

export const GitAppSchema = defineStrictObject({
  command: forbidToProjects(Type.Array(Type.String(), { minItems: 1 })),
  tmux: Type.Union([Type.Literal("split"), Type.Literal("popup")]),
  runsIn: Type.Union([Type.Literal("terminal"), Type.Literal("window")]),
});
