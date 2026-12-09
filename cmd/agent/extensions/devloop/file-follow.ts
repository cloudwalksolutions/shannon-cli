export function followFile(
  readModifiedAt: () => number | undefined,
  onChange: () => void,
  everyMs: number,
): () => void {
  let seen = readModifiedAt();
  const asking = setInterval(() => {
    const now = readModifiedAt();
    if (now === seen) return;
    seen = now;
    onChange();
  }, everyMs);
  return () => clearInterval(asking);
}
