import { describe, expect, it } from 'vitest';
import { themes } from '../packages/ui/src/tokens';
import { validateJoin } from '../apps/employee/src/join';
import {
  countUnseen,
  formatNoticeTime,
  newestTime,
  noticeHeading,
  unseenToShow,
  seenStorageKey,
  wasUnseen,
} from '../apps/employee/src/notices';
import { employeeDeleteDialogMessage, employeePrivacyNotes } from '../apps/employee/src/privacy';
import { ACCESSIBLE_DANGER, theme } from '../apps/employee/src/theme';
import type { NoticeRow } from '../packages/firebase/src/employee';

// The employee app's own logic (module A5a, docs/a5-employee-app-design.md), as plain functions: what
// the join form accepts, what the Updates tab says and counts, what the privacy section promises.

const notice = (over: Partial<NoticeRow> = {}): NoticeRow => ({
  id: 'n1',
  type: 'MATCHED_INTO_SHARED_RIDE',
  message: 'You have been matched.',
  createdAt: 1_000,
  ...over,
});

describe('validateJoin', () => {
  const good = { code: 'abc.def', name: 'Ada Lovelace', phone: '' };

  it('accepts good details, trims them, and leaves out an empty phone', () => {
    expect(validateJoin(good)).toEqual({
      ok: true,
      data: { code: 'abc.def', name: 'Ada Lovelace' },
    });
    expect(
      validateJoin({ code: '  abc.def  ', name: ' Ada ', phone: ' +44 20 7946 0958 ' }),
    ).toEqual({ ok: true, data: { code: 'abc.def', name: 'Ada', phone: '+44 20 7946 0958' } });
  });

  it('explains each problem next to its field', () => {
    const result = validateJoin({ code: '   ', name: '', phone: 'abc' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(Object.keys(result.errors).sort()).toEqual(['code', 'name', 'phone']);
      expect(result.errors.code).toMatch(/invitation code/);
    }
  });

  it.each([
    ['a code of 200 characters', { ...good, code: 'x'.repeat(200) }, true],
    ['a code of 201 characters', { ...good, code: 'x'.repeat(201) }, false],
    ['a name of 100 characters', { ...good, name: 'x'.repeat(100) }, true],
    ['a name of 101 characters', { ...good, name: 'x'.repeat(101) }, false],
    ['a phone with 6 digits', { ...good, phone: '123456' }, false],
    ['a phone with 7 digits', { ...good, phone: '1234567' }, true],
  ])('treats %s correctly', (_label, values, ok) => {
    expect(validateJoin(values).ok).toBe(ok);
  });
});

describe('noticeHeading', () => {
  it('gives each kind the server writes a short heading, and an unknown kind a plain one', () => {
    expect(noticeHeading('MATCHED_INTO_SHARED_RIDE')).toBe('Ride matched');
    expect(noticeHeading('ROUTE_ADJUSTED_FOR_NEW_PASSENGER')).toBe('Route changed');
    expect(noticeHeading('RELEASED_TO_SEARCHING')).toBe('Finding a new driver');
    expect(noticeHeading('DRIVER_DELAYED')).toBe('Driver delayed');
    expect(noticeHeading('ROUTE_UPDATED_AFTER_DELAY')).toBe('Route updated');
    expect(noticeHeading('SOMETHING_NEW')).toBe('Update');
  });
});

describe('what the person has seen', () => {
  const rows = [
    notice({ id: 'a', createdAt: 3_000 }),
    notice({ id: 'b', createdAt: 2_000 }),
    notice({ id: 'c', createdAt: 1_000 }),
  ];

  it('counts only the notices newer than the time seen up to', () => {
    expect(countUnseen(rows, 0)).toBe(3);
    expect(countUnseen(rows, 1_000)).toBe(2);
    expect(countUnseen(rows, 2_000)).toBe(1);
    expect(countUnseen(rows, 3_000)).toBe(0);
    expect(countUnseen([], 0)).toBe(0);
  });

  it('counts a notice the server has not stamped yet as new', () => {
    const fresh = notice({ id: 'x', createdAt: null });
    expect(wasUnseen(fresh, 9_999_999)).toBe(true);
    expect(countUnseen([fresh, ...rows], 3_000)).toBe(1);
  });

  it('decides one notice at a time, and a notice exactly at the seen time is seen', () => {
    expect(wasUnseen(notice({ createdAt: 2_001 }), 2_000)).toBe(true);
    expect(wasUnseen(notice({ createdAt: 2_000 }), 2_000)).toBe(false);
    expect(wasUnseen(notice({ createdAt: 1_999 }), 2_000)).toBe(false);
  });

  it('finds the newest time, and 0 for nothing', () => {
    expect(newestTime(rows)).toBe(3_000);
    expect(newestTime([])).toBe(0);
    expect(newestTime([notice({ createdAt: null })])).toBe(0);
  });

  it('shows no count until the list and the remembered time have both arrived', () => {
    expect(unseenToShow(null, 0, true)).toBe(0);
    expect(unseenToShow(rows, 0, false)).toBe(0);
    expect(unseenToShow(rows, 0, true)).toBe(3);
    expect(unseenToShow(rows, 2_000, true)).toBe(1);
    expect(unseenToShow([], 0, true)).toBe(0);
  });

  it('keeps one remembered time per person', () => {
    expect(seenStorageKey('u1')).not.toBe(seenStorageKey('u2'));
    expect(seenStorageKey('u1')).toContain('u1');
  });
});

describe('formatNoticeTime', () => {
  const now = Date.UTC(2026, 10, 30, 12, 0, 0);
  const ago = (ms: number) => now - ms;
  const MIN = 60_000;
  const HOUR = 60 * MIN;

  it('writes recent times in words', () => {
    expect(formatNoticeTime(null, now)).toBe('Just now');
    expect(formatNoticeTime(ago(30_000), now)).toBe('Just now');
    expect(formatNoticeTime(ago(MIN), now)).toBe('1 minute ago');
    expect(formatNoticeTime(ago(5 * MIN), now)).toBe('5 minutes ago');
    expect(formatNoticeTime(ago(59 * MIN), now)).toBe('59 minutes ago');
    expect(formatNoticeTime(ago(HOUR), now)).toBe('1 hour ago');
    expect(formatNoticeTime(ago(3 * HOUR), now)).toBe('3 hours ago');
    expect(formatNoticeTime(ago(23 * HOUR), now)).toBe('23 hours ago');
  });

  it('says yesterday, then gives the date', () => {
    expect(formatNoticeTime(ago(24 * HOUR), now)).toBe('Yesterday');
    expect(formatNoticeTime(ago(47 * HOUR), now)).toBe('Yesterday');
    // From two days back it is a date, not "yesterday".
    expect(formatNoticeTime(ago(48 * HOUR), now)).toBe('28 Nov 2026');
    expect(formatNoticeTime(ago(60 * HOUR), now)).toBe('28 Nov 2026');
    expect(formatNoticeTime(Date.UTC(2026, 10, 20, 23, 30), now)).toBe('20 Nov 2026');
  });
});

describe('the privacy section', () => {
  it('says what an employee can export, what a company sees, and what blocks deletion', () => {
    const notes = employeePrivacyNotes().join(' ');
    expect(notes).toContain('download a copy');
    expect(notes).toContain('never sees where you go');
    expect(notes).toContain('only administrator');
    expect(notes).toContain('ride in progress');
    expect(notes).not.toMatch(/saved card|fare|receipt/i);
  });

  it('says what goes and what stays when the account is deleted', () => {
    const message = employeeDeleteDialogMessage();
    expect(message).toContain('permanently deletes');
    expect(message).toContain('cannot be undone');
    expect(message).toContain('without your name or email');
  });
});

// Error text is small, so it needs 4.5:1 (WCAG AA) on the app's background and cards.
function luminance(hex: string): number {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}
const contrast = (a: string, b: string) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
};

describe('the employee app theme', () => {
  it('draws error text in a red that is readable on its background and its cards', () => {
    expect(theme.danger).toBe(ACCESSIBLE_DANGER);
    expect(contrast(theme.danger, theme.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(theme.danger, theme.surface)).toBeGreaterThanOrEqual(4.5);
  });

  it('is below the standard with the shared red, which is why the app has its own', () => {
    expect(contrast(themes.light.danger, themes.light.background)).toBeLessThan(4.5);
  });

  it('changes nothing else of the shared light theme', () => {
    const { danger: ownDanger, ...rest } = theme;
    const { danger: sharedDanger, ...shared } = themes.light;
    expect(rest).toEqual(shared);
    expect(ownDanger).not.toBe(sharedDanger);
  });
});
