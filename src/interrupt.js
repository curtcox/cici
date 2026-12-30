/** Lets a command clean up when someone stops it. Tests have their own process groups, so Ctrl-C doesn't reach them by itself. */
import { constants } from 'node:os';

/**
 * For commands that start tests. A second signal of the same kind ends cici at once, as usual.
 * @returns {AbortSignal} announces the first one
 */
export function interrupted() {
  const stop = new AbortController();
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(name, () => {
    process.exitCode = 128 + constants.signals[name];
    stop.abort(new Error('Stopped before the end'));
  });
  return stop.signal;
}
