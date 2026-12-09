type DefinedItem<Definition> = { hasDefinition(definition: Definition): boolean };

export function syncWithDefinitions<Definition, Item extends DefinedItem<Definition>>(
  current: Item[],
  definitions: Definition[],
  build: (definition: Definition) => Item,
  isRunning: (item: Item) => boolean,
): Item[] {
  const defined = definitions.map(
    (definition) => current.find((item) => item.hasDefinition(definition)) ?? build(definition),
  );
  const runningButRemoved = current.filter((item) => isRunning(item) && !defined.includes(item));
  return [...defined, ...runningButRemoved];
}
