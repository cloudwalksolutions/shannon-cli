function callIgnoringErrors<T>(onView: (view: T) => void, view: T): void {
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
  readIntervalMs: () => number,
): Polling {
  let stopped = false;
  let stopLoop = startPollLoop(load, onView, readIntervalMs);
  return {
    restart() {
      if (stopped) return;
      stopLoop();
      stopLoop = startPollLoop(load, onView, readIntervalMs);
    },
    stop() {
      stopped = true;
      stopLoop();
    },
  };
}

function startPollLoop<T>(
  load: (signal: AbortSignal) => Promise<T>,
  onView: (view: T) => void,
  readIntervalMs: () => number,
): () => void {
  const stopController = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const loadOnce = async () => {
    const loaded = await load(stopController.signal).then(
      (view) => ({ view }),
      () => undefined,
    );
    if (stopController.signal.aborted) return;
    if (loaded) callIgnoringErrors(onView, loaded.view);
    if (!stopController.signal.aborted) timer = setTimeout(loadOnce, readIntervalMs());
  };
  loadOnce();
  return () => {
    stopController.abort();
    clearTimeout(timer);
  };
}
