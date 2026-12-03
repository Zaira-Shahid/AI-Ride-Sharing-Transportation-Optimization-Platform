import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  driveState,
  pendingSummary,
  rejectionLabel,
  type DriveInput,
  type DriveState,
} from '../apps/employee/src/drive';
import {
  countdownText,
  effectiveDecision,
  matchCardView,
  newMatchAnnouncement,
  openMatchCount,
  tripsNeedingRefresh,
} from '../apps/employee/src/matches';
import {
  availableVoiceActions,
  driveActions,
  matchActions,
  registerVoiceActions,
  runVoiceAction,
  unregisterVoiceActions,
} from '../apps/employee/src/voice/actions';
import { announce, hasAnnouncer, setAnnouncer } from '../apps/employee/src/voice/announce';
import type { MatchRow } from '../packages/tenancy/src';

// The Drive tab's own logic (module A5b): which step an employee is on, what a match card says before
// and after accepting, and the voice plug-in points.

const member = { canDrive: false, driverRequested: true };
const driver = (
  verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED',
  reason: string | null = null,
) => ({
  verificationStatus,
  verificationReason: reason,
});
const vehicle = (
  verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED',
  seatCapacity: number | null = 3,
  reason: string | null = null,
) => ({ verificationStatus, verificationReason: reason, seatCapacity });

describe('driveState', () => {
  it('starts with not having applied', () => {
    expect(
      driveState({
        member: { canDrive: false, driverRequested: false },
        driver: null,
        vehicle: null,
      }),
    ).toEqual({
      kind: 'not-applied',
    });
    expect(driveState({ member: null, driver: null, vehicle: null })).toEqual({
      kind: 'not-applied',
    });
  });

  it('asks for the vehicle once the person has applied and has none, or has no seats yet', () => {
    expect(driveState({ member, driver: driver('PENDING'), vehicle: null })).toEqual({
      kind: 'needs-vehicle',
    });
    expect(driveState({ member, driver: null, vehicle: null })).toEqual({ kind: 'needs-vehicle' });
    expect(
      driveState({ member, driver: driver('PENDING'), vehicle: vehicle('PENDING', null) }),
    ).toEqual({
      kind: 'needs-vehicle',
    });
  });

  it('waits for the administrator, saying what is waiting', () => {
    expect(driveState({ member, driver: driver('PENDING'), vehicle: vehicle('PENDING') })).toEqual({
      kind: 'waiting',
      pending: ['DRIVER', 'VEHICLE'],
    });
    expect(driveState({ member, driver: driver('VERIFIED'), vehicle: vehicle('PENDING') })).toEqual(
      {
        kind: 'waiting',
        pending: ['VEHICLE'],
      },
    );
    expect(driveState({ member, driver: driver('PENDING'), vehicle: vehicle('VERIFIED') })).toEqual(
      {
        kind: 'waiting',
        pending: ['DRIVER'],
      },
    );
  });

  it('shows what was rejected and why, for the driver details, the vehicle or both', () => {
    expect(
      driveState({
        member,
        driver: driver('PENDING'),
        vehicle: vehicle('REJECTED', 3, 'Plate unreadable'),
      }),
    ).toEqual({
      kind: 'rejected',
      rejections: [{ target: 'VEHICLE', reason: 'Plate unreadable' }],
    });
    expect(
      driveState({ member, driver: driver('REJECTED', 'No licence'), vehicle: vehicle('PENDING') }),
    ).toEqual({ kind: 'rejected', rejections: [{ target: 'DRIVER', reason: 'No licence' }] });
    expect(
      driveState({
        member,
        driver: driver('REJECTED', 'a'),
        vehicle: vehicle('REJECTED', 3, 'b'),
      }),
    ).toEqual({
      kind: 'rejected',
      rejections: [
        { target: 'DRIVER', reason: 'a' },
        { target: 'VEHICLE', reason: 'b' },
      ],
    });
  });

  it('is approved only when allowed to drive and both are verified', () => {
    const allowed = { canDrive: true, driverRequested: false };
    expect(
      driveState({ member: allowed, driver: driver('VERIFIED'), vehicle: vehicle('VERIFIED') }),
    ).toEqual({
      kind: 'approved',
    });
  });

  it.each<[string, DriveInput]>([
    [
      'not allowed by the administrator',
      { member, driver: driver('VERIFIED'), vehicle: vehicle('VERIFIED') },
    ],
    [
      'allowed, but the vehicle is back to pending',
      {
        member: { canDrive: true, driverRequested: false },
        driver: driver('VERIFIED'),
        vehicle: vehicle('PENDING'),
      },
    ],
    [
      'allowed, but the driver details are pending',
      {
        member: { canDrive: true, driverRequested: false },
        driver: driver('PENDING'),
        vehicle: vehicle('VERIFIED'),
      },
    ],
    [
      'allowed, but there is no vehicle',
      {
        member: { canDrive: true, driverRequested: false },
        driver: driver('VERIFIED'),
        vehicle: null,
      },
    ],
  ])('is not approved when %s', (_label, input) => {
    expect(driveState(input).kind).not.toBe('approved');
  });

  it('puts a revoked driver (permission gone, driver details rejected) back on the rejected step with the reason', () => {
    expect(
      driveState({
        member: { canDrive: false, driverRequested: false },
        driver: driver('REJECTED', 'Driving revoked: changed role'),
        vehicle: vehicle('VERIFIED'),
      }),
    ).toEqual({
      kind: 'rejected',
      rejections: [{ target: 'DRIVER', reason: 'Driving revoked: changed role' }],
    });
  });

  it('words what is waiting and what was rejected', () => {
    expect(pendingSummary(['DRIVER', 'VEHICLE'])).toBe('Your driver details and your vehicle');
    expect(pendingSummary(['VEHICLE'])).toBe('Your vehicle');
    expect(pendingSummary(['DRIVER'])).toBe('Your driver details');
    expect(pendingSummary([])).toBe('Your application');
    expect(rejectionLabel('DRIVER')).toBe('Driver details');
    expect(rejectionLabel('VEHICLE')).toBe('Vehicle');
  });
});

const NOW = 1_000_000;
const row = (over: Partial<MatchRow> = {}): MatchRow => ({
  tripId: 't1',
  riderFirstName: 'Rana',
  area: 'Street 5, F-7/2, Islamabad',
  decision: 'OPEN',
  deadline: NOW + 272_000,
  revealed: false,
  approximate: { latitude: 33.7, longitude: 73.045, radiusMeters: 500 },
  ...over,
});
const revealedRow = (decision: 'CONFIRMED' | 'STANDING'): MatchRow => ({
  tripId: 't1',
  riderFirstName: 'Rana',
  area: 'Street 5, F-7/2, Islamabad',
  decision,
  deadline: NOW - 1_000,
  revealed: true,
  pickup: {
    address: 'House 12, Street 5, F-7/2, Islamabad',
    latitude: 33.70123,
    longitude: 73.04567,
  },
});

describe('countdownText', () => {
  it('counts down in minutes and seconds, rounding up, and never below zero', () => {
    expect(countdownText(NOW + 272_000, NOW)).toBe('4:32');
    expect(countdownText(NOW + 5_000, NOW)).toBe('0:05');
    expect(countdownText(NOW + 1, NOW)).toBe('0:01');
    expect(countdownText(NOW + 60_000, NOW)).toBe('1:00');
    expect(countdownText(NOW + 30 * 60_000, NOW)).toBe('30:00');
    expect(countdownText(NOW, NOW)).toBe('0:00');
    expect(countdownText(NOW - 5_000, NOW)).toBe('0:00');
  });
});

describe('the match card before the driver accepts', () => {
  it('names the rider by first name and the approximate area, with the time left and both buttons', () => {
    const view = matchCardView(row(), NOW);
    expect(view.title).toBe('Rana, near Street 5, F-7/2, Islamabad');
    expect(view.statusLine).toBe('Answer within 4:32. If you do nothing, the match stands.');
    expect(view.canAnswer).toBe(true);
    expect(view.decision).toBe('OPEN');
    expect(view.pickupAddress).toBeNull();
    expect(view.waitingForPickup).toBe(false);
  });

  it('never shows an exact pickup before the reveal, even if one were somehow in the data', () => {
    const leaky = row({ pickup: { address: 'House 12, Street 5', latitude: 1, longitude: 2 } });
    const view = matchCardView(leaky, NOW);
    expect(view.pickupAddress).toBeNull();
    expect(JSON.stringify(view)).not.toContain('House 12');
  });

  it('copes with a window that has no end', () => {
    expect(matchCardView(row({ deadline: null }), NOW).statusLine).toContain(
      'Waiting for your answer',
    );
  });
});

describe('the match card after the reveal', () => {
  it('shows the full pickup once the driver accepted', () => {
    const view = matchCardView(revealedRow('CONFIRMED'), NOW);
    expect(view.statusLine).toBe('You accepted this ride.');
    expect(view.pickupAddress).toBe('House 12, Street 5, F-7/2, Islamabad');
    expect(view.canAnswer).toBe(false);
  });

  it('shows the full pickup once the window ended and the match stands', () => {
    const view = matchCardView(revealedRow('STANDING'), NOW);
    expect(view.statusLine).toBe('The time to answer has ended, so the match stands.');
    expect(view.pickupAddress).toBe('House 12, Street 5, F-7/2, Islamabad');
    expect(view.canAnswer).toBe(false);
  });

  it('says the match stands the moment the clock passes the deadline, before the server has sent the pickup', () => {
    const expired = row({ deadline: NOW - 1 });
    expect(effectiveDecision(expired, NOW)).toBe('STANDING');
    const view = matchCardView(expired, NOW);
    expect(view.canAnswer).toBe(false);
    expect(view.pickupAddress).toBeNull();
    expect(view.waitingForPickup).toBe(true);
    expect(tripsNeedingRefresh([expired, row({ tripId: 't2' })], NOW)).toEqual(['t1']);
  });

  it('counts only the matches still waiting for an answer', () => {
    const rows = [row(), row({ tripId: 't2', deadline: NOW - 1 }), revealedRow('CONFIRMED')];
    expect(openMatchCount(rows, NOW)).toBe(1);
    expect(openMatchCount([], NOW)).toBe(0);
  });
});

describe('announcing a new match', () => {
  it('says who, where in general, and how long there is, and that silence confirms', () => {
    const text = newMatchAnnouncement(row(), NOW);
    expect(text).toContain('Rana is near Street 5, F-7/2, Islamabad');
    expect(text).toContain('4:32');
    expect(text).toContain('If you do nothing, the match stands');
    expect(text).not.toMatch(/House|\d{2}\.\d{3}/);
  });
});

describe('voice: actions', () => {
  afterEach(() => {
    unregisterVoiceActions('matches');
    unregisterVoiceActions('drive');
  });

  const handlers = () => ({ accept: vi.fn(), decline: vi.fn() });

  it('gives every match an accept and a decline, and only a decline needs confirming', () => {
    const [accept, decline] = matchActions(row(), handlers(), true);
    expect(accept).toMatchObject({
      id: 'accept-match:t1',
      label: 'Accept Rana',
      changesState: true,
      confirm: false,
      enabled: true,
    });
    expect(decline).toMatchObject({
      id: 'decline-match:t1',
      label: 'Decline Rana',
      changesState: true,
      confirm: true,
      enabled: true,
    });
    expect(decline!.confirmPrompt).toContain('Decline Rana?');
    expect(accept!.phrases).toContain('accept Rana');
  });

  it('runs the very function the touch buttons call', async () => {
    const h = handlers();
    const [accept, decline] = matchActions(row(), h, true);
    await accept!.run();
    await decline!.run();
    expect(h.accept).toHaveBeenCalledWith('t1');
    expect(h.decline).toHaveBeenCalledWith('t1');
  });

  it('is disabled once the window is over or the driver has answered', () => {
    for (const actions of [
      matchActions(row(), handlers(), false),
      matchActions(revealedRow('CONFIRMED'), handlers(), true),
      matchActions(revealedRow('STANDING'), handlers(), true),
    ]) {
      expect(actions.every((action) => !action.enabled)).toBe(true);
    }
  });

  it('offers to apply, or to ask for another review, and nothing at the other steps', () => {
    const h = { apply: vi.fn(), askForReview: vi.fn() };
    expect(driveActions({ kind: 'not-applied' }, h).map((a) => a.id)).toEqual(['apply-to-drive']);
    expect(
      driveActions({ kind: 'rejected', rejections: [{ target: 'VEHICLE', reason: null }] }, h).map(
        (a) => a.id,
      ),
    ).toEqual(['ask-for-review']);
    const others: DriveState[] = [
      { kind: 'needs-vehicle' },
      { kind: 'approved' },
      { kind: 'waiting', pending: ['DRIVER'] },
    ];
    for (const state of others) expect(driveActions(state, h)).toEqual([]);
  });

  it('lists what is on screen, runs one by name, and forgets a screen that has gone', async () => {
    const h = handlers();
    registerVoiceActions('matches', matchActions(row(), h, true));
    expect(availableVoiceActions().map((a) => a.id)).toEqual([
      'accept-match:t1',
      'decline-match:t1',
    ]);

    expect(await runVoiceAction('accept-match:t1')).toBe(true);
    expect(h.accept).toHaveBeenCalledOnce();
    expect(await runVoiceAction('no-such-action')).toBe(false);

    unregisterVoiceActions('matches');
    expect(availableVoiceActions()).toEqual([]);
    expect(await runVoiceAction('accept-match:t1')).toBe(false);
  });

  it('never runs an action that is not enabled', async () => {
    const h = handlers();
    registerVoiceActions('matches', matchActions(revealedRow('CONFIRMED'), h, true));
    expect(availableVoiceActions()).toEqual([]);
    expect(await runVoiceAction('accept-match:t1')).toBe(false);
    expect(h.accept).not.toHaveBeenCalled();
  });

  it('replaces a screen’s actions when it registers again, and an empty list removes them', () => {
    registerVoiceActions(
      'drive',
      driveActions({ kind: 'not-applied' }, { apply: vi.fn(), askForReview: vi.fn() }),
    );
    expect(availableVoiceActions()).toHaveLength(1);
    registerVoiceActions('drive', []);
    expect(availableVoiceActions()).toEqual([]);
  });
});

describe('voice: announcements', () => {
  afterEach(() => setAnnouncer(null));

  it('does nothing at all while nothing is attached', () => {
    expect(hasAnnouncer()).toBe(false);
    expect(() => announce('New match.', 'k')).not.toThrow();
  });

  it('hands the text to whatever is attached, and says each keyed thing once', () => {
    const spoken: string[] = [];
    setAnnouncer(({ text }) => spoken.push(text));
    expect(hasAnnouncer()).toBe(true);
    announce('New match, Rana.', 'match:t1');
    announce('New match, Rana.', 'match:t1');
    announce('New match, Sam.', 'match:t2');
    announce('Something with no key.');
    announce('Something with no key.');
    expect(spoken).toEqual([
      'New match, Rana.',
      'New match, Sam.',
      'Something with no key.',
      'Something with no key.',
    ]);
  });

  it('starts afresh when an announcer is attached, so what was held back is not lost', () => {
    announce('Before anyone listened.', 'k');
    const spoken: string[] = [];
    setAnnouncer(({ text }) => spoken.push(text));
    announce('Before anyone listened.', 'k');
    expect(spoken).toEqual(['Before anyone listened.']);
  });
});
