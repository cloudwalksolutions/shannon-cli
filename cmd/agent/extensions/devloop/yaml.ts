import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { isDeepStrictEqual } from "node:util";
import { isPlainObject } from "./json.ts";

type Yaml = typeof import("yaml");

const requireFromAgent = createRequire(realpathSync(process.argv[1]));

const yaml: Yaml = requireFromAgent("yaml");

type Document = InstanceType<Yaml["Document"]>;

export function parseYaml(text: string): unknown {
  const document = yaml.parseDocument(text);
  return document.errors.length ? undefined : document.toJS();
}

export function rewriteYaml(text: string, value: unknown): string {
  const document: Document = yaml.parseDocument(text);
  document.contents = updateNode(document, document.contents, value) as Document["contents"];
  return document.toString({ flowCollectionPadding: false });
}

function updateNode(document: Document, node: unknown, value: unknown): unknown {
  if (yaml.isMap(node) && isPlainObject(value)) {
    for (const { key } of [...node.items]) if (!Object.hasOwn(value, String(key))) node.delete(key);
    for (const [key, inner] of Object.entries(value)) {
      node.set(key, updateNode(document, node.get(key, true), inner));
    }
    return node;
  }
  if (yaml.isSeq(node) && Array.isArray(value)) {
    const unused = [...node.items];
    node.items = value.map((item) => {
      const unchanged = unused.findIndex((existing) =>
        isDeepStrictEqual(convertToPlain(document, existing), item),
      );
      return unchanged < 0 ? createNode(document, item) : unused.splice(unchanged, 1)[0];
    });
    return node;
  }
  return isDeepStrictEqual(convertToPlain(document, node), value)
    ? node
    : createNode(document, value);
}

const convertToPlain = (document: Document, node: unknown) =>
  yaml.isNode(node) ? node.toJS(document) : node;

function createNode(document: Document, value: unknown): unknown {
  const node = document.createNode(value);
  yaml.visit(node, {
    Seq(_key, list) {
      if (list.items.every((item) => yaml.isScalar(item))) list.flow = true;
    },
  });
  return node;
}
