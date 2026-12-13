type DefinedItem<Definition> = {
  name: string;
  hasDefinition(definition: Definition): boolean;
  redefine(definition: Definition): void;
};

export function syncWithDefinitions<
  Definition extends { name: string },
  Item extends DefinedItem<Definition>,
>(
  current: Item[],
  definitions: Definition[],
  build: (definition: Definition) => Item,
  isRunning: (item: Item) => boolean,
): Item[] {
  const redefineRunning = (definition: Definition) => {
    const running = current.find((item) => item.name === definition.name && isRunning(item));
    running?.redefine(definition);
    return running;
  };
  const defined = definitions.map(
    (definition) =>
      current.find((item) => item.hasDefinition(definition)) ??
      redefineRunning(definition) ??
      build(definition),
  );
  const runningButRemoved = current.filter((item) => isRunning(item) && !defined.includes(item));
  return [...defined, ...runningButRemoved];
}
