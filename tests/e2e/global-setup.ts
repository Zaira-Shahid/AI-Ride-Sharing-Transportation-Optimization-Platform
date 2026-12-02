import { waitForEndpoints } from '../emulator-ready';
import { positionalReply, startFakeNominatim } from '../fake-nominatim';
import { positionalRouteReply, startFakeOsrm } from '../fake-osrm';
import { TEST_PORTS } from '../test-ports';

/**
 * Runs once before the end-to-end tests: starts the fake geocoder and the fake route server the tests'
 * emulators are told to use (functions/.env.demo-ridemesh), so that no test can reach the real
 * OpenStreetMap or routing servers, and stops them afterwards. Each answers by position (E2E_GEOCODING
 * in tests/fake-nominatim.ts, E2E_ROUTING in tests/fake-osrm.ts), which is what lets tests that run
 * side by side share them. Every trip request made in a test gets its estimate from the fake route
 * server a moment later, as it does from the real one.
 *
 * It first waits until the Auth, Firestore and Functions emulators really answer. Playwright only waits
 * for the Auth port to open, and a test that starts a moment too early fails with "connection refused"
 * instead of running; here that becomes either a short wait or one clear message naming the emulator.
 */
export default async function globalSetup() {
  await waitForEndpoints([
    { name: 'Auth emulator', url: `http://127.0.0.1:${TEST_PORTS.auth}/` },
    { name: 'Firestore emulator', url: `http://127.0.0.1:${TEST_PORTS.firestore}/` },
    { name: 'Functions emulator', url: `http://127.0.0.1:${TEST_PORTS.functions}/` },
  ]);
  const nominatim = await startFakeNominatim({ defaultReply: positionalReply });
  const osrm = await startFakeOsrm({ defaultReply: positionalRouteReply });
  return async () => {
    await Promise.all([nominatim.close(), osrm.close()]);
  };
}
