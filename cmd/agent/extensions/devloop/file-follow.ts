export function watchFile(
  readModifiedAt: () => number | undefined,
  onChange: () => void,
  intervalMs: number,
): () => void {
  let lastModifiedAt = readModifiedAt();
  const timer = setInterval(() => {
    const modifiedAt = readModifiedAt();
    if (modifiedAt === lastModifiedAt) return;
    lastModifiedAt = modifiedAt;
    onChange();
  }, intervalMs);
  return () => clearInterval(timer);
}
