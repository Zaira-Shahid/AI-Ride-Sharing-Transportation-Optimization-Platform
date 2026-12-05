// Announcements (module A5b): the one place the app says "this is worth telling the person". In this
// module nothing is attached, so announcing does nothing and nothing is spoken. Module A6 attaches an
// announcer that speaks the text on the device and shows it as a caption (requirements V1 and V4); no
// screen changes when it does, because they already call `announce`.

export interface Announcement {
  text: string;
  /** Used so the same thing is not announced twice (for example a match id). */
  key?: string;
  /** Needs an answer soon: spoken ahead of ordinary messages. */
  urgent?: boolean;
}

export type Announcer = (announcement: Announcement) => void;

let announcer: Announcer | null = null;
const announced = new Set<string>();

/** Attaches (or, with null, detaches) the thing that speaks. Only module A6 and tests call this. */
export function setAnnouncer(next: Announcer | null): void {
  announcer = next;
  announced.clear();
}

/**
 * Tells the person something. A call with a `key` already used is ignored, so a screen that draws
 * again, or a list that arrives twice, never repeats itself. With no announcer attached this does
 * nothing at all.
 */
export function announce(text: string, key?: string, options: { urgent?: boolean } = {}): void {
  if (key !== undefined) {
    if (announced.has(key)) return;
    announced.add(key);
  }
  announcer?.({
    text,
    ...(key !== undefined ? { key } : {}),
    ...(options.urgent ? { urgent: true } : {}),
  });
}

/** Whether anything is attached to speak. The screens never need it; the voice settings of A6 do. */
export function hasAnnouncer(): boolean {
  return announcer !== null;
}
