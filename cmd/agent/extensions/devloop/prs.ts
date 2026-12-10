import { type Static, Type } from "typebox";
import type { Listing } from "./row-list.ts";
import { defineStrictObject, forbidToProjects } from "./schema.ts";

export const PrSourceSchema = defineStrictObject({
  list: forbidToProjects(Type.Array(Type.String(), { minItems: 1 })),
  fields: forbidToProjects(
    defineStrictObject({
      id: Type.String(),
      title: Type.String(),
      branch: Type.String(),
      url: Type.String(),
      draft: Type.Optional(Type.String()),
    }),
  ),
  open: forbidToProjects(Type.Array(Type.String(), { minItems: 1 })),
  rename: forbidToProjects(Type.Array(Type.String(), { minItems: 1 })),
});

export type PrSource = Static<typeof PrSourceSchema>;

export type Pr = { id: string; title: string; branch: string; url: string; draft?: boolean };

export type PrsView = { branch: string } & Listing<Pr>;
