// The voice plug-in points (module A5b, docs/a5-employee-app-design.md, section 7). Nothing here speaks or
// listens: that is module A6. This is the seam it plugs into, built now so that no screen has to be
// rewritten then, and tested so that it holds:
//
// 1. Actions. A screen describes what can be done on it as data: a name, a label, whether it changes
//    anything, and the same function the touch button calls. The touch buttons are drawn FROM this list,
//    so a voice action cannot exist without a touch equivalent (requirement V2).
// 2. Confirmation. An action that changes something says so (`confirm`), so the voice menu knows to ask
//    first (V3); the touch path already asks through a dialog.
// 3. Announcements: see announce.ts.

import type { MatchRow } from '@ridemesh/firebase/employee';
import type { DriveState } from '../drive';

export interface VoiceAction {
  /** Stable, unique on its screen: the name a voice menu refers to. */
  id: string;
  /** The words on the touch button, and what is read out as the option. */
  label: string;
  /** Other words a person might say for it. */
  phrases: readonly string[];
  /** Whether running it changes anything (an accept, a decline, an application). */
  changesState: boolean;
  /** Whether it must be confirmed (asked again, by dialog or by voice) before it runs. */
  confirm: boolean;
  /** What a confirmation asks, in a sentence; null when there is nothing to confirm. */
  confirmPrompt: string | null;
  /** Whether it can be done right now. */
  enabled: boolean;
  run: () => void | Promise<void>;
}

export interface MatchHandlers {
  accept: (tripId: string) => void | Promise<void>;
  decline: (tripId: string) => void | Promise<void>;
}

/** What a driver can do with one match. Both only while the window is running. */
export function matchActions(
  row: Pick<MatchRow, 'tripId' | 'riderFirstName' | 'decision'>,
  handlers: MatchHandlers,
  windowOpen: boolean,
): VoiceAction[] {
  const name = row.riderFirstName;
  const enabled = windowOpen && row.decision === 'OPEN';
  return [
    {
      id: `accept-match:${row.tripId}`,
      label: `Accept ${name}`,
      phrases: [`accept ${name}`, 'accept', 'yes'],
      changesState: true,
      confirm: false,
      confirmPrompt: null,
      enabled,
      run: () => handlers.accept(row.tripId),
    },
    {
      id: `decline-match:${row.tripId}`,
      label: `Decline ${name}`,
      phrases: [`decline ${name}`, 'decline', 'no'],
      changesState: true,
      confirm: true,
      confirmPrompt: `Decline ${name}? They will be told and will find another driver, and will not be offered to you again.`,
      enabled,
      run: () => handlers.decline(row.tripId),
    },
  ];
}

export interface DriveHandlers {
  apply: () => void | Promise<void>;
  askForReview: () => void | Promise<void>;
}

/** What an employee can do on the Drive tab before they are an approved driver. */
export function driveActions(state: DriveState, handlers: DriveHandlers): VoiceAction[] {
  if (state.kind === 'not-applied') {
    return [
      {
        id: 'apply-to-drive',
        label: 'Apply to drive',
        phrases: ['apply to drive', 'apply'],
        changesState: true,
        confirm: false,
        confirmPrompt: null,
        enabled: true,
        run: handlers.apply,
      },
    ];
  }
  if (state.kind === 'rejected') {
    return [
      {
        id: 'ask-for-review',
        label: 'Ask for another review',
        phrases: ['ask for another review', 'review again'],
        changesState: true,
        confirm: false,
        confirmPrompt: null,
        enabled: true,
        run: handlers.askForReview,
      },
    ];
  }
  return [];
}

// The actions of the screen that is open now, so the voice menu of module A6 can list and run them.
const registry = new Map<string, readonly VoiceAction[]>();

/** Records what a screen offers; call again to replace it, with an empty list when it has nothing. */
export function registerVoiceActions(screen: string, actions: readonly VoiceAction[]): void {
  if (actions.length === 0) registry.delete(screen);
  else registry.set(screen, actions);
}

export function unregisterVoiceActions(screen: string): void {
  registry.delete(screen);
}

/** Everything that can be done right now, on every screen that registered. */
export function availableVoiceActions(): VoiceAction[] {
  return [...registry.values()].flat().filter((action) => action.enabled);
}

/** Runs an action by id after checking it exists and is enabled. Returns false when it did not run. */
export async function runVoiceAction(id: string): Promise<boolean> {
  const action = availableVoiceActions().find((candidate) => candidate.id === id);
  if (!action) return false;
  await action.run();
  return true;
}
