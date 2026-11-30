import { describe, expect, it } from 'vitest';
import { employeeAppAccess, parseNotice } from './employee';

const member = { role: 'EMPLOYEE', companyId: 'c1', companyRole: 'EMPLOYEE' };
const admin = { role: 'EMPLOYEE', companyId: 'c1', companyRole: 'COMPANY_ADMIN' };

describe('employeeAppAccess', () => {
  it('lets a company member in, administrators included (they may commute too)', () => {
    expect(employeeAppAccess(member)).toBe('employee');
    expect(employeeAppAccess(admin)).toBe('employee');
    expect(employeeAppAccess({ ...member, email_verified: true, iat: 1 })).toBe('employee');
  });

  it('sends an account with no role yet to join a company', () => {
    expect(employeeAppAccess({})).toBe('joining');
    expect(employeeAppAccess({ email_verified: true })).toBe('joining');
    expect(employeeAppAccess({ role: null })).toBe('joining');
    expect(employeeAppAccess(null)).toBe('joining');
    expect(employeeAppAccess(undefined)).toBe('joining');
  });

  it.each([
    ['a passenger', { role: 'PASSENGER' }],
    ['a driver', { role: 'DRIVER' }],
    ['platform staff', { role: 'ADMIN' }],
    ['a super administrator', { role: 'SUPER_ADMIN' }],
    ['an employee token with no company', { role: 'EMPLOYEE' }],
    ['an employee token with no company role', { role: 'EMPLOYEE', companyId: 'c1' }],
    ['an unknown company role', { ...member, companyRole: 'OWNER' }],
    ['an empty company id', { ...member, companyId: '' }],
    ['a company role on a passenger', { ...member, role: 'PASSENGER' }],
    ['a role that is not text', { role: 7 }],
  ])('refuses %s', (_label, claims) => {
    expect(employeeAppAccess(claims)).toBe('refused');
  });
});

describe('parseNotice', () => {
  const stamp = (ms: number) => ({ toMillis: () => ms });

  it('reads a notice the server wrote', () => {
    expect(
      parseNotice('n1', {
        recipientId: 'u1',
        type: 'RELEASED_TO_SEARCHING',
        message: 'We are looking for a new match for you.',
        relatedEntity: 'tripRequests/t1',
        read: false,
        createdAt: stamp(5_000),
      }),
    ).toEqual({
      id: 'n1',
      type: 'RELEASED_TO_SEARCHING',
      message: 'We are looking for a new match for you.',
      createdAt: 5_000,
    });
  });

  it('has no time for a notice the server has not stamped yet', () => {
    expect(
      parseNotice('n2', { type: 'DRIVER_DELAYED', message: 'Delayed.', createdAt: null }),
    ).toEqual({ id: 'n2', type: 'DRIVER_DELAYED', message: 'Delayed.', createdAt: null });
    expect(
      parseNotice('n3', { type: 'DRIVER_DELAYED', message: 'Delayed.' })?.createdAt,
    ).toBeNull();
  });

  it.each([
    ['no message', { type: 'X', createdAt: stamp(1) }],
    ['an empty message', { type: 'X', message: '', createdAt: stamp(1) }],
    ['a message that is not text', { type: 'X', message: 7 }],
    ['no type', { message: 'Hi', createdAt: stamp(1) }],
    ['a type that is not text', { type: 7, message: 'Hi' }],
    ['nothing at all', {}],
  ])('ignores a document with %s', (_label, data) => {
    expect(parseNotice('n', data)).toBeNull();
  });
});
