import { describe, expect, it } from 'vitest';
import {
  APPROXIMATE_GRID_DEGREES as functionsGrid,
  APPROXIMATE_RADIUS_METERS as functionsRadius,
  approximateArea,
  approximateCircle,
  matchDecision,
  placesRevealed,
} from '../functions/src/driverMatches';

// What a company driver may know about a ride before and after accepting it (module A5b). The rule:
// the exact pickup is revealed only when the driver accepted, or the window ended and the match
// stands, or the pickup started. Until then, a first name and an approximate area.

describe('approximateArea: removes house, flat and plot numbers', () => {
  it.each([
    // The product owner's examples.
    ['House 12, Street 5, F-7/2, Islamabad', 'Street 5, F-7/2, Islamabad'],
    ['Flat 3B, Block C, Gulberg III, Lahore', 'Block C, Gulberg III, Lahore'],
    // More realistic Pakistani addresses.
    ['Plot 45-B, Sector G-11/3, Islamabad', 'Sector G-11/3, Islamabad'],
    ['H# 12, Street 7, Sector H-8/2, Islamabad', 'Street 7, Sector H-8/2, Islamabad'],
    ['House No. 221, Block 4, Clifton, Karachi', 'Block 4, Clifton, Karachi'],
    ['Shop 7, Main Market, Gulberg II, Lahore', 'Main Market, Gulberg II, Lahore'],
    ['Flat 12, Floor 3, Askari Tower, DHA Phase 5, Karachi', 'Askari Tower, DHA Phase 5, Karachi'],
    [
      'Villa 9, Street 14, Bahria Town Phase 4, Rawalpindi',
      'Street 14, Bahria Town Phase 4, Rawalpindi',
    ],
    ['12 Main Boulevard, Gulberg III, Lahore 54660', 'Main Boulevard, Gulberg III, Lahore 54660'],
    ['House 12 Street 5 F-7/2 Islamabad', 'Street 5 F-7/2 Islamabad'],
    [
      'Bungalow 3, Jinnah Avenue, Blue Area, Islamabad, Pakistan',
      'Jinnah Avenue, Blue Area, Islamabad, Pakistan',
    ],
    // Other places, so the rule is not only for one country.
    ['10 Downing Street, London SW1A 2AA', 'Downing Street, London SW1A'],
    ['221B Baker Street, London NW1 6XE', 'Baker Street, London NW1'],
    [
      '1600 Pennsylvania Avenue NW, Washington, DC 20500',
      'Pennsylvania Avenue NW, Washington, DC 20500',
    ],
    ['5th Avenue, New York', '5th Avenue, New York'],
  ])('%s -> %s', (address, expected) => {
    expect(approximateArea(address)).toBe(expected);
  });

  it('keeps sectors, blocks, phases and streets that carry a number in their name', () => {
    expect(approximateArea('Street 5, F-7/2, Islamabad')).toBe('Street 5, F-7/2, Islamabad');
    expect(approximateArea('Block C, Gulberg III, Lahore')).toBe('Block C, Gulberg III, Lahore');
    expect(approximateArea('DHA Phase 5, Karachi')).toBe('DHA Phase 5, Karachi');
    expect(approximateArea('Sector H-8, Islamabad')).toBe('Sector H-8, Islamabad');
  });

  it('leaves no digit that could be a house, flat or plot number', () => {
    const addresses = [
      'House 12, Street 5, F-7/2, Islamabad',
      'Flat 3B, Block C, Gulberg III, Lahore',
      'Plot 45-B, Sector G-11/3, Islamabad',
      'House No. 221, Block 4, Clifton, Karachi',
      '12 Main Boulevard, Gulberg III, Lahore',
    ];
    for (const address of addresses) {
      const area = approximateArea(address)!;
      expect(area, address).not.toMatch(/\b(?:house|flat|plot)\b/i);
      expect(area, address).not.toMatch(/(^|, )\d+[A-Za-z]?\s/);
    }
    expect(approximateArea('House 12, Street 5, F-7/2, Islamabad')).not.toContain('12');
    expect(approximateArea('Flat 3B, Block C, Gulberg III, Lahore')).not.toContain('3B');
    expect(approximateArea('Plot 45-B, Sector G-11/3, Islamabad')).not.toContain('45');
  });

  it('understands house numbers written in Urdu', () => {
    expect(approximateArea('گھر نمبر 12، گلبرگ، لاہور')).toBe('گلبرگ, لاہور');
    expect(approximateArea('مکان ١٢، سیکٹر ایف سیون، اسلام آباد')).toBe(
      'سیکٹر ایف سیون, اسلام آباد',
    );
  });

  it('falls back to the town when nothing but the town is left', () => {
    expect(approximateArea('House 12, Lahore')).toBe('Lahore');
    expect(approximateArea('Lahore')).toBe('Lahore');
    expect(approximateArea('12, Lahore')).toBe('Lahore');
    expect(approximateArea('Lahore, Pakistan')).toBe('Lahore, Pakistan');
  });

  it('copes with empty, blank and number-only input', () => {
    expect(approximateArea('')).toBeNull();
    expect(approximateArea('   ')).toBeNull();
    expect(approximateArea(null)).toBeNull();
    expect(approximateArea(undefined)).toBeNull();
    expect(approximateArea('12')).toBeNull();
    expect(approximateArea('House 12')).toBeNull();
    expect(approximateArea('Flat 3B, 12/3, #7')).toBeNull();
    expect(approximateArea(', , ,')).toBeNull();
  });

  it('copes with unusual formats', () => {
    // Semicolons and new lines separate parts too, and spacing is tidied.
    expect(approximateArea('House 12;  Street 5 \n F-7/2 ;Islamabad')).toBe(
      'Street 5, F-7/2, Islamabad',
    );
    expect(approximateArea('  Street   5 ,   Islamabad  ')).toBe('Street 5, Islamabad');
    // The same part twice in a row is kept once.
    expect(approximateArea('Gulberg, Gulberg, Lahore')).toBe('Gulberg, Lahore');
    // Lower case, no commas after the number.
    expect(approximateArea('flat 3b block c gulberg iii lahore')).toBe(
      'block c gulberg iii lahore',
    );
    // A name that begins like a designator but has no number is left alone.
    expect(approximateArea('Office Road, Lahore')).toBe('Office Road, Lahore');
    expect(approximateArea('Unit Trust Road, Karachi')).toBe('Unit Trust Road, Karachi');
  });

  it('never returns more than it was given', () => {
    for (const address of [
      'House 12, Street 5, F-7/2, Islamabad',
      'Flat 3B, Block C, Gulberg III, Lahore',
      '10 Downing Street, London SW1A 2AA',
    ]) {
      expect(address.length).toBeGreaterThan(approximateArea(address)!.length);
    }
  });
});

describe('approximateCircle', () => {
  const metres = (
    a: { latitude: number; longitude: number },
    b: { latitude: number; longitude: number },
  ) => {
    const dLat = (b.latitude - a.latitude) * 111_320;
    const dLng = (b.longitude - a.longitude) * 111_320 * Math.cos((a.latitude * Math.PI) / 180);
    return Math.hypot(dLat, dLng);
  };

  it('has the radius the app and the tests expect', () => {
    expect(functionsRadius).toBe(500);
    expect(functionsGrid).toBe(0.005);
    expect(approximateCircle({ latitude: 31.5204, longitude: 74.3587 }).radiusMeters).toBe(500);
  });

  it('always contains the real point, from the equator to far north and south, in both hemispheres', () => {
    for (let latitude = -70; latitude <= 70; latitude += 3.37) {
      for (let longitude = -179; longitude <= 179; longitude += 17.13) {
        const point = { latitude, longitude };
        const circle = approximateCircle(point);
        expect(metres(point, circle), JSON.stringify(point)).toBeLessThanOrEqual(
          circle.radiusMeters,
        );
      }
    }
  });

  it('puts the centre on a grid, so it is not the point', () => {
    const point = { latitude: 33.68421, longitude: 73.04786 };
    const circle = approximateCircle(point);
    expect(circle.latitude).not.toBe(point.latitude);
    expect(circle.longitude).not.toBe(point.longitude);
    expect(metres(point, circle)).toBeLessThan(500);
    // The centre has at most five decimals, so it is not a more exact copy of anything.
    expect(String(circle.latitude).split('.')[1]?.length ?? 0).toBeLessThanOrEqual(5);
    expect(String(circle.longitude).split('.')[1]?.length ?? 0).toBeLessThanOrEqual(5);
  });

  it('gives every point in the same cell the same circle, so the circle cannot narrow the point down', () => {
    const circle = approximateCircle({ latitude: 31.5201, longitude: 74.3581 });
    // Points a little way from the centre, still inside its cell, give exactly the same circle.
    for (const [dLat, dLng] of [
      [0.001, 0.001],
      [-0.002, 0.0015],
      [0.0015, -0.002],
      [0, 0],
    ] as const) {
      expect(
        approximateCircle({ latitude: circle.latitude + dLat, longitude: circle.longitude + dLng }),
      ).toEqual(circle);
    }
  });
});

describe('the reveal rule', () => {
  const NOW = 1_000_000;
  const open = { status: 'OPEN', deadlineMs: NOW + 60_000 };

  it('keeps the exact pickup back while the window is running and nothing was accepted', () => {
    const facts = { status: 'PICKUP_ASSIGNED', decision: open, now: NOW };
    expect(matchDecision(facts)).toBe('OPEN');
    expect(placesRevealed(facts)).toBe(false);
  });

  it('reveals it once the driver explicitly accepted', () => {
    const facts = {
      status: 'PICKUP_ASSIGNED',
      decision: { status: 'CONFIRMED', deadlineMs: NOW + 60_000 },
      now: NOW,
    };
    expect(matchDecision(facts)).toBe('CONFIRMED');
    expect(placesRevealed(facts)).toBe(true);
  });

  it('reveals it once the window has ended and the match stands, at the deadline and after', () => {
    for (const now of [NOW + 60_000, NOW + 60_001, NOW + 3_600_000]) {
      const facts = { status: 'PICKUP_ASSIGNED', decision: open, now };
      expect(matchDecision(facts), String(now)).toBe('STANDING');
      expect(placesRevealed(facts), String(now)).toBe(true);
    }
    // One millisecond earlier it is still not.
    expect(placesRevealed({ status: 'PICKUP_ASSIGNED', decision: open, now: NOW + 59_999 })).toBe(
      false,
    );
  });

  it('reveals it once the pickup has started, whatever the decision says', () => {
    for (const status of ['DRIVER_ARRIVING', 'PICKED_UP', 'IN_TRANSIT', 'DROPOFF_APPROACHING']) {
      expect(placesRevealed({ status, decision: open, now: NOW }), status).toBe(true);
    }
  });

  it('reveals a match that is final at once (a window of 0) and one with no decision at all', () => {
    expect(
      placesRevealed({
        status: 'PICKUP_ASSIGNED',
        decision: { status: 'CONFIRMED', deadlineMs: NOW },
        now: NOW - 1,
      }),
    ).toBe(true);
    expect(placesRevealed({ status: 'PICKUP_ASSIGNED', decision: null, now: NOW })).toBe(true);
  });

  it('treats an open decision with no deadline as still open', () => {
    expect(
      placesRevealed({
        status: 'PICKUP_ASSIGNED',
        decision: { status: 'OPEN', deadlineMs: null },
        now: NOW + 10 ** 9,
      }),
    ).toBe(false);
  });
});
