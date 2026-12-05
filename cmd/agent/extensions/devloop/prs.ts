import { type Static, Type } from "typebox";
import { type Exec, fill, type Row, runList } from "./command.ts";
import { closed } from "./json.ts";

export const PrSourceSchema = closed({
  list: Type.Array(Type.String(), { minItems: 1 }),
  fields: closed({ id: Type.String(), title: Type.String(), branch: Type.String(), url: Type.String() }),
  open: Type.Array(Type.String(), { minItems: 1 }),
});

export type PrSource = Static<typeof PrSourceSchema>;

export type Pr = { id: string; title: string; branch: string; url: string };

export type PrsView = { currentBranch: string; prs?: Pr[]; error?: string };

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
  const [command, ...args] = fill(source.open, { id: pr.id, url: pr.url });
  await exec(command, args);
}

function toPr(row: Row, { fields }: PrSource): Pr {
  return {
    id: String(row[fields.id]),
    title: String(row[fields.title]),
    branch: String(row[fields.branch]),
    url: String(row[fields.url]),
  };
}
