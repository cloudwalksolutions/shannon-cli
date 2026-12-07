import { type Static, Type } from "typebox";
import { type Exec, type Row, readField, readRequiredField, runFilled, runList } from "./command.ts";
import type { Listing } from "./row-list.ts";
import { closed, forbidToProjects } from "./schema.ts";

export const PrSourceSchema = closed({
  list: forbidToProjects(Type.Array(Type.String(), { minItems: 1 })),
  fields: forbidToProjects(
    closed({
      id: Type.String(),
      title: Type.String(),
      branch: Type.String(),
      url: Type.String(),
      draft: Type.Optional(Type.String()),
    }),
  ),
  open: forbidToProjects(Type.Array(Type.String(), { minItems: 1 })),
});

export type PrSource = Static<typeof PrSourceSchema>;

export type Pr = { id: string; title: string; branch: string; url: string; draft?: boolean };

export type PrsView = { currentBranch: string } & Listing<Pr>;

export async function listPrs(exec: Exec, source: PrSource, searches: string[]): Promise<Pr[]> {
  const found = await Promise.all(searches.map((search) => runList(exec, source.list, { search })));
  const prs = new Map<string, Pr>();
  for (const row of found.flat()) {
    const pr = toPr(row, source);
    if (!prs.has(pr.id)) prs.set(pr.id, pr);
  }
  return [...prs.values()];
}

export async function openPr(exec: Exec, source: PrSource, pr: Pr): Promise<void> {
  await runFilled(exec, source.open, { id: pr.id, url: pr.url });
}

function toPr(row: Row, { list, fields }: PrSource): Pr {
  const printed = { by: list[0], a: "a PR" };
  return {
    id: readRequiredField(row, fields.id, printed),
    title: readRequiredField(row, fields.title, printed),
    branch: readRequiredField(row, fields.branch, printed),
    url: readField(row, fields.url),
    draft: fields.draft ? row[fields.draft] === true : undefined,
  };
}
