// Captions (module A6b): every message the app announces is also written, whether or not it was
// spoken. The log is kept for the session only (never stored) and holds the last few messages.

export const CAPTION_LOG_SIZE = 10;

export interface Caption {
  id: number;
  text: string;
  /** ms since 1970 */
  at: number;
}

/** Adds one message and keeps only the newest CAPTION_LOG_SIZE, newest first. */
export function addCaption(log: readonly Caption[], caption: Caption): Caption[] {
  return [caption, ...log].slice(0, CAPTION_LOG_SIZE);
}

/** How long the bar shows a message before it clears itself. */
export const CAPTION_VISIBLE_MS = 8000;

/** The caption to show now, or null once it has been shown long enough. */
export function visibleCaption(latest: Caption | null, now: number): Caption | null {
  return latest !== null && now - latest.at < CAPTION_VISIBLE_MS ? latest : null;
}
