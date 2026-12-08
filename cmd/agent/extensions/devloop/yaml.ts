import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { isDeepStrictEqual } from "node:util";
import { isPlainObject } from "./json.ts";

type Yaml = typeof import("yaml");

const fromTheRunningAgent = createRequire(realpathSync(process.argv[1]));

const yaml: Yaml = fromTheRunningAgent("yaml");

type Document = InstanceType<Yaml["Document"]>;

export function parseYaml(text: string): unknown {
  const document = yaml.parseDocument(text);
  return document.errors.length ? undefined : document.toJS();
}

export function rewriteYaml(text: string, value: unknown): string {
  const document: Document = yaml.parseDocument(text);
  document.contents = changeToHold(document, document.contents, value) as Document["contents"];
  return document.toString({ flowCollectionPadding: false });
}

function changeToHold(document: Document, written: unknown, value: unknown): unknown {
  if (yaml.isMap(written) && isPlainObject(value)) {
    for (const { key } of [...written.items]) if (!Object.hasOwn(value, String(key))) written.delete(key);
    for (const [key, inner] of Object.entries(value)) {
      written.set(key, changeToHold(document, written.get(key, true), inner));
    }
    return written;
  }
  if (yaml.isSeq(written) && Array.isArray(value)) {
    const kept = [...written.items];
    written.items = value.map((item) => {
      const unchanged = kept.findIndex((node) => isDeepStrictEqual(convertToPlain(document, node), item));
      return unchanged < 0 ? writeNew(document, item) : kept.splice(unchanged, 1)[0];
    });
    return written;
  }
  return isDeepStrictEqual(convertToPlain(document, written), value) ? written : writeNew(document, value);
}

const convertToPlain = (document: Document, node: unknown) => (yaml.isNode(node) ? node.toJS(document) : node);

function writeNew(document: Document, value: unknown): unknown {
  const node = document.createNode(value);
  yaml.visit(node, {
    Seq(_key, list) {
      if (list.items.every((item) => yaml.isScalar(item))) list.flow = true;
    },
  });
  return node;
}
