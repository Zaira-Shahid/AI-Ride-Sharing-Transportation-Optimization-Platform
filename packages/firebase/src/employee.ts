import {
  parseCompanyClaims,
  type AcceptInvitationInput,
  type AcceptInvitationResult,
  type ApplyToDriveResult,
  type ConfirmMatchedRiderResult,
  type DeclineMatchedRiderResult,
  type ListMyMatchesResult,
} from '@ridemesh/tenancy';
import {
  validateLogin,
  type LoginFormValues,
  type RegistrationFormValues,
  type RequestReviewResult,
  type ReviewTarget,
  type SaveVehicleInput,
  type SaveVehicleResult,
  type SetVehicleCapacityInput,
  type SetVehicleCapacityResult,
} from '@ridemesh/types';
import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type DocumentData,
} from 'firebase/firestore';
import { AuthFlowError } from './auth-errors';
import type { FirebaseClient } from './client';
import { callCompany, registerRolelessAccount } from './company';

// The employee app's side of the company functions (module A5a, docs/a5-employee-app-design.md).
// Deliberately NOT exported from the package index: it is imported as '@ridemesh/firebase/employee',
// so the passenger and driver bundles never pull in the company model.

type Client = Pick<FirebaseClient, 'auth' | 'functions'>;

export const EMPLOYEE_APP_REFUSAL = 'This account cannot be used in this app.';

/**
 * What a signed-in account may do in the employee app, from its token claims. An account with no role
 * yet is still joining a company. A company member (an ordinary employee or an administrator, who may
 * commute too) is let in. A passenger, a driver, platform staff and a half-set token are refused.
 * This decides what to draw; every function still checks the membership document on the server.
 */
export type EmployeeAppAccess = 'joining' | 'employee' | 'refused';

export function employeeAppAccess(claims: unknown): EmployeeAppAccess {
  const role =
    typeof claims === 'object' && claims !== null ? (claims as { role?: unknown }).role : undefined;
  if (role === undefined || role === null) return 'joining';
  return parseCompanyClaims(claims) ? 'employee' : 'refused';
}

/**
 * Creates the account and sends the verification email. No role is assigned here: the invitation
 * does that when the person joins. An existing account that already belongs to another product is
 * not touched.
 */
export function registerEmployeeAccount(
  client: Client,
  values: Pick<RegistrationFormValues, 'name' | 'email' | 'password' | 'confirmPassword'>,
) {
  return registerRolelessAccount(
    client,
    values,
    (claims) => employeeAppAccess(claims) !== 'refused',
  );
}

/**
 * Signs in to the employee app. A passenger, driver, staff or half-set account is signed out again
 * and refused; an account with no role yet is let through to verify its email or join a company.
 */
export async function signInEmployee(
  client: Client,
  values: LoginFormValues,
): Promise<{ access: EmployeeAppAccess }> {
  const validation = validateLogin(values);
  if (!validation.ok) {
    throw new AuthFlowError('validation', 'Please check the highlighted fields.');
  }
  const { email, password } = validation.data;
  const credential = await signInWithEmailAndPassword(client.auth, email, password);
  const access = employeeAppAccess((await credential.user.getIdTokenResult()).claims);
  if (access === 'refused') {
    await signOut(client.auth).catch(() => undefined);
    throw new AuthFlowError('role-mismatch', EMPLOYEE_APP_REFUSAL);
  }
  return { access };
}

/**
 * Joins the company an invitation names, then reads the new token so the app sees the company's
 * claims. A wrong, used, revoked or expired code is refused in the same words every time, so nothing
 * is learnt about which invitations exist. A live code used with the wrong email address is told so,
 * because the person holds the code and needs to know why it does not work for them.
 */
export async function joinCompany(
  client: Client,
  input: AcceptInvitationInput,
): Promise<AcceptInvitationResult> {
  const result = await callCompany<AcceptInvitationInput, AcceptInvitationResult>(
    client,
    'acceptInvitation',
    input,
  );
  await client.auth.currentUser?.getIdToken(true);
  return result;
}

/** The name of the signed-in employee's own company (the rules let a member read their own company). */
export async function readMyCompanyName(
  client: Pick<FirebaseClient, 'auth' | 'firestore'>,
): Promise<string | null> {
  const user = client.auth.currentUser;
  if (!user) return null;
  const claims = parseCompanyClaims((await user.getIdTokenResult()).claims);
  if (!claims) return null;
  const snapshot = await getDoc(doc(client.firestore, 'companies', claims.companyId));
  const name: unknown = snapshot.exists() ? snapshot.get('name') : null;
  return typeof name === 'string' && name.length > 0 ? name : null;
}

// ---------------------------------------------------------------------------------------------
// Notices (the in-app Updates list)

export interface NoticeRow {
  id: string;
  /** What kind of change it is, as the server wrote it (MATCHED_INTO_SHARED_RIDE and so on). */
  type: string;
  message: string;
  /** When it was written, in ms since 1970; null for the moment before the server has stamped it. */
  createdAt: number | null;
}

export const NOTICES_LIMIT = 50;

/** One notice, or null for a document that is not shaped like one. */
export function parseNotice(id: string, data: DocumentData): NoticeRow | null {
  const { type, message, createdAt } = data as {
    type?: unknown;
    message?: unknown;
    createdAt?: { toMillis?: () => number } | null;
  };
  if (typeof type !== 'string' || typeof message !== 'string' || message.length === 0) return null;
  const when = typeof createdAt?.toMillis === 'function' ? createdAt.toMillis() : null;
  return { id, type, message, createdAt: when };
}

/**
 * Follows the signed-in person's own notices, newest first. The query filters on `recipientId`, the
 * very field the security rule checks, so it is allowed; a notice for anyone else is never returned.
 */
export function subscribeToNotices(
  client: Pick<FirebaseClient, 'firestore'>,
  uid: string,
  onChange: (rows: NoticeRow[]) => void,
  onError: (error: unknown) => void,
): () => void {
  return onSnapshot(
    query(
      collection(client.firestore, 'notifications'),
      where('recipientId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(NOTICES_LIMIT),
    ),
    (snapshot) =>
      onChange(
        snapshot.docs
          .map((entry) => parseNotice(entry.id, entry.data()))
          .filter((row): row is NoticeRow => row !== null),
      ),
    onError,
  );
}

// ---------------------------------------------------------------------------------------------
// Driving: applying, the vehicle, and review

type Functions = Pick<FirebaseClient, 'functions'>;

/** Tells the company the employee wants to drive. Safe to repeat. */
export function applyToDrive(client: Functions) {
  return callCompany<Record<string, never>, ApplyToDriveResult>(client, 'applyToDrive', {});
}

export function saveEmployeeVehicle(client: Functions, input: SaveVehicleInput) {
  return callCompany<SaveVehicleInput, SaveVehicleResult>(client, 'saveEmployeeVehicle', input);
}

export function setEmployeeVehicleCapacity(client: Functions, input: SetVehicleCapacityInput) {
  return callCompany<SetVehicleCapacityInput, SetVehicleCapacityResult>(
    client,
    'setEmployeeVehicleCapacity',
    input,
  );
}

/** Asks the administrator to look again at a driver profile or vehicle that was rejected. */
export function requestEmployeeDriverReview(client: Functions, target: ReviewTarget) {
  return callCompany<{ target: ReviewTarget }, RequestReviewResult>(
    client,
    'requestEmployeeDriverReview',
    { target },
  );
}

/** What the signed-in employee's own membership says about driving. */
export interface MembershipData {
  /** The administrator's permission to drive. */
  canDrive: boolean;
  /** Whether the employee has applied and is waiting for a decision. */
  driverRequested: boolean;
}

/**
 * Follows the signed-in employee's own membership document live (a member may read their own).
 * Calls `onChange(null)` when there is none, for example for someone who has not joined a company.
 */
export function subscribeToMembership(
  client: Pick<FirebaseClient, 'auth' | 'firestore'>,
  onChange: (membership: MembershipData | null) => void,
  onError: (error: unknown) => void,
): () => void {
  let stop: () => void = () => undefined;
  let closed = false;
  const user = client.auth.currentUser;
  if (!user) {
    onChange(null);
    return stop;
  }
  user
    .getIdTokenResult()
    .then((token) => {
      if (closed) return;
      const claims = parseCompanyClaims(token.claims);
      if (!claims) {
        onChange(null);
        return;
      }
      stop = onSnapshot(
        doc(client.firestore, 'companies', claims.companyId, 'members', user.uid),
        (snapshot) =>
          onChange(
            snapshot.exists()
              ? {
                  canDrive: snapshot.get('canDrive') === true,
                  driverRequested: snapshot.get('driverRequestedAt') != null,
                }
              : null,
          ),
        onError,
      );
    })
    .catch(onError);
  return () => {
    closed = true;
    stop();
  };
}

// ---------------------------------------------------------------------------------------------
// Matches

/**
 * The rides the signed-in company driver has been matched to and has not started: the rider's first
 * name and an approximate area before the driver has accepted, and the exact pickup only once it may
 * be shown (see functions/src/driverMatches.ts).
 */
export function listMyMatches(client: Functions) {
  return callCompany<Record<string, never>, ListMyMatchesResult>(client, 'listMyMatches', {});
}

/** Accepts a match, which ends its window and reveals the pickup. Safe to repeat. */
export function acceptMatch(client: Functions, tripId: string) {
  return callCompany<{ tripId: string }, ConfirmMatchedRiderResult>(client, 'confirmMatchedRider', {
    tripId,
  });
}

/** Declines a match inside its window: the rider is told and finds another driver. */
export function declineMatch(client: Functions, tripId: string) {
  return callCompany<{ tripId: string }, DeclineMatchedRiderResult>(client, 'declineMatchedRider', {
    tripId,
  });
}

export type { ListMyMatchesResult, MatchDecision, MatchRow } from '@ridemesh/tenancy';
