// Waits until the local emulators actually answer, before the first end-to-end test starts.
//
// Playwright starts the emulators as a web server and waits for their port to open, but a port can be
// open a moment before (or, rarely, briefly without) a working emulator behind it, and the first test
// then fails with "connection refused" at the very start of a run. This asks each emulator a plain HTTP
// question and keeps asking until it answers, and says exactly which one did not if it never does.

export interface Endpoint {
  /** What to call it in a message, for example "Auth emulator". */
  name: string;
  url: string;
}

export interface WaitOptions {
  /** How long to keep trying, in milliseconds. */
  timeoutMs?: number;
  /** How long to pause between tries. */
  intervalMs?: number;
  /** How long one try may take before it counts as no answer. */
  attemptTimeoutMs?: number;
}

const DEFAULTS = { timeoutMs: 60_000, intervalMs: 500, attemptTimeoutMs: 2_000 };

/** True when the address answers at all. Any HTTP reply counts, even a 404: it proves something is listening. */
async function answers(url: string, attemptTimeoutMs: number): Promise<string | null> {
  try {
    await fetch(url, { signal: AbortSignal.timeout(attemptTimeoutMs) });
    return null;
  } catch (error) {
    const cause = (error as { cause?: { message?: string } }).cause?.message;
    return cause ?? (error as Error).message;
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Resolves once every endpoint has answered. Rejects after the timeout with a message that names each
 * endpoint still silent, its address and the last error, so the cause is clear from the first line.
 */
export async function waitForEndpoints(
  endpoints: readonly Endpoint[],
  options: WaitOptions = {},
): Promise<void> {
  const { timeoutMs, intervalMs, attemptTimeoutMs } = { ...DEFAULTS, ...options };
  const deadline = Date.now() + timeoutMs;
  const lastError = new Map<string, string>();
  let waiting = [...endpoints];

  while (waiting.length > 0) {
    const results = await Promise.all(
      waiting.map(async (endpoint) => ({
        endpoint,
        problem: await answers(endpoint.url, attemptTimeoutMs),
      })),
    );
    waiting = [];
    for (const { endpoint, problem } of results) {
      if (problem === null) continue;
      lastError.set(endpoint.name, problem);
      waiting.push(endpoint);
    }
    if (waiting.length === 0) return;
    if (Date.now() + intervalMs > deadline) break;
    await sleep(intervalMs);
  }

  const lines = waiting.map(
    (endpoint) =>
      `  - ${endpoint.name} at ${endpoint.url} (last error: ${lastError.get(endpoint.name) ?? 'none'})`,
  );
  throw new Error(
    `The end-to-end tests need the emulators, and ${waiting.length === 1 ? 'one' : 'some'} did not answer within ${Math.round(timeoutMs / 1000)} seconds:\n${lines.join('\n')}\n` +
      'No test was started. Check that nothing else is using those ports and that the emulators started (see the "[WebServer]" lines above).',
  );
}
