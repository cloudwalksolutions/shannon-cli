type Defined<Definition> = { isAsWritten(definition: Definition): boolean };

export function syncWithDefinitions<Definition, Item extends Defined<Definition>>(
  current: Item[],
  definitions: Definition[],
  build: (definition: Definition) => Item,
  isRunning: (item: Item) => boolean,
): Item[] {
  const defined = definitions.map(
    (definition) => current.find((item) => item.isAsWritten(definition)) ?? build(definition),
  );
  const runningButRemoved = current.filter((item) => isRunning(item) && !defined.includes(item));
  return [...defined, ...runningButRemoved];
}
