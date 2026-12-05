export function poll<T>(
  load: (signal: AbortSignal) => Promise<T>,
  onView: (view: T) => void,
  everyMs: () => number,
): () => void {
  const stopping = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const next = async () => {
    const loaded = await load(stopping.signal).then(
      (view) => ({ view }),
      () => undefined,
    );
    if (stopping.signal.aborted) return;
    if (loaded) onView(loaded.view);
    if (!stopping.signal.aborted) timer = setTimeout(next, everyMs());
  };
  next();
  return () => {
    stopping.abort();
    clearTimeout(timer);
  };
}
