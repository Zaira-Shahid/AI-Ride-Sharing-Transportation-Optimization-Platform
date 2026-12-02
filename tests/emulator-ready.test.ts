import { createServer, type Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { waitForEndpoints } from './emulator-ready';

// The wait that stands between starting the emulators and the first end-to-end test.

const servers: Server[] = [];

function listen(status = 200, port = 0): Promise<{ url: string; port: number }> {
  return new Promise((resolve) => {
    const server = createServer((_request, response) => {
      response.statusCode = status;
      response.end('ok');
    });
    servers.push(server);
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      const actual = typeof address === 'object' && address ? address.port : 0;
      resolve({ url: `http://127.0.0.1:${actual}/`, port: actual });
    });
  });
}

/** A port nothing listens on: one that was just free. */
async function freePort(): Promise<number> {
  const { port } = await listen();
  await new Promise<void>((resolve) => servers.pop()!.close(() => resolve()));
  return port;
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))),
  );
});

describe('waitForEndpoints', () => {
  it('returns at once when everything already answers', async () => {
    const [a, b] = await Promise.all([listen(), listen()]);
    await expect(
      waitForEndpoints([
        { name: 'Auth emulator', url: a.url },
        { name: 'Firestore emulator', url: b.url },
      ]),
    ).resolves.toBeUndefined();
  });

  it('counts any HTTP reply as an answer, even a 404 or a 500', async () => {
    const [a, b] = await Promise.all([listen(404), listen(500)]);
    await expect(
      waitForEndpoints([
        { name: 'one', url: a.url },
        { name: 'two', url: b.url },
      ]),
    ).resolves.toBeUndefined();
  });

  it('keeps trying until an emulator that starts late answers', async () => {
    const port = await freePort();
    const started = Date.now();
    setTimeout(() => void listen(200, port), 400);
    await waitForEndpoints([{ name: 'Auth emulator', url: `http://127.0.0.1:${port}/` }], {
      intervalMs: 50,
      timeoutMs: 5_000,
    });
    expect(Date.now() - started).toBeGreaterThanOrEqual(350);
  });

  it('names the emulator, its address and the error when one never answers', async () => {
    const up = await listen();
    const port = await freePort();
    const error = await waitForEndpoints(
      [
        { name: 'Firestore emulator', url: up.url },
        { name: 'Auth emulator', url: `http://127.0.0.1:${port}/` },
      ],
      { intervalMs: 50, timeoutMs: 400 },
    ).then(
      () => null,
      (caught: Error) => caught,
    );
    expect(error).toBeInstanceOf(Error);
    expect(error!.message).toContain('Auth emulator');
    expect(error!.message).toContain(`http://127.0.0.1:${port}/`);
    expect(error!.message).toMatch(/last error: .*ECONNREFUSED/);
    expect(error!.message).toContain('No test was started');
    // The one that answered is not blamed.
    expect(error!.message).not.toContain('Firestore emulator');
  });

  it('says so when several are silent', async () => {
    const [portA, portB] = await Promise.all([freePort(), freePort()]);
    const error = await waitForEndpoints(
      [
        { name: 'Auth emulator', url: `http://127.0.0.1:${portA}/` },
        { name: 'Functions emulator', url: `http://127.0.0.1:${portB}/` },
      ],
      { intervalMs: 50, timeoutMs: 300 },
    ).then(
      () => null,
      (caught: Error) => caught,
    );
    expect(error!.message).toContain('some did not answer');
    expect(error!.message).toContain('Auth emulator');
    expect(error!.message).toContain('Functions emulator');
  });

  it('treats a reply that takes too long as no answer', async () => {
    const slow = createServer(() => undefined);
    servers.push(slow);
    await new Promise<void>((resolve) => slow.listen(0, '127.0.0.1', () => resolve()));
    const address = slow.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const error = await waitForEndpoints(
      [{ name: 'Slow emulator', url: `http://127.0.0.1:${port}/` }],
      {
        intervalMs: 50,
        timeoutMs: 400,
        attemptTimeoutMs: 100,
      },
    ).then(
      () => null,
      (caught: Error) => caught,
    );
    expect(error?.message).toContain('Slow emulator');
  });
});
