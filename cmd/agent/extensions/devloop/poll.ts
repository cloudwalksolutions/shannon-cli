function showWithoutStopping<T>(onView: (view: T) => void, view: T): void {
  try {
    onView(view);
  } catch {
    return;
  }
}

export type Polling = { restart(): void; stop(): void };

export function poll<T>(
  load: (signal: AbortSignal) => Promise<T>,
  onView: (view: T) => void,
  everyMs: () => number,
): Polling {
  let stopped = false;
  let stopThisRound = pollUntilStopped(load, onView, everyMs);
  return {
    restart() {
      if (stopped) return;
      stopThisRound();
      stopThisRound = pollUntilStopped(load, onView, everyMs);
    },
    stop() {
      stopped = true;
      stopThisRound();
    },
  };
}

function pollUntilStopped<T>(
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
    if (loaded) showWithoutStopping(onView, loaded.view);
    if (!stopping.signal.aborted) timer = setTimeout(next, everyMs());
  };
  next();
  return () => {
    stopping.abort();
    clearTimeout(timer);
  };
}
