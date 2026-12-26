/**
 * Runs at most `size` tasks at once and the rest in the order they were asked for (issue #820). A player can pick 80 clips together: without this every file's length would be read
 * and every upload would start in the same moment, which a phone's browser and connection cannot take.
 */
export function taskLane(size: number) {
  const waiting: (() => void)[] = [];
  let running = 0;
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (running < size) running++;
    else await new Promise<void>(start => waiting.push(start));
    // A task that ends hands its place to the next one, so `running` only falls when nobody waits.
    try { return await task(); } finally { const next = waiting.shift(); if (next) next(); else running--; }
  };
}
