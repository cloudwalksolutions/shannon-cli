export function watchFile(
  readModifiedAt: () => number | undefined,
  onChange: () => void,
  intervalMs: number,
  onFailure: (error: Error) => void,
): () => void {
  const reportFailures = (act: () => void) => () => {
    try {
      act();
    } catch (error) {
      onFailure(error as Error);
    }
  };
  let lastModifiedAt: number | undefined;
  reportFailures(() => {
    lastModifiedAt = readModifiedAt();
  })();
  const timer = setInterval(
    reportFailures(() => {
      const modifiedAt = readModifiedAt();
      if (modifiedAt === lastModifiedAt) return;
      lastModifiedAt = modifiedAt;
      onChange();
    }),
    intervalMs,
  );
  return () => clearInterval(timer);
}
