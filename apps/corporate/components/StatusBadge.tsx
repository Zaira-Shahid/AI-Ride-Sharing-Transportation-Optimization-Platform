const TONES = {
  good: 'bg-emerald/15 text-emerald',
  waiting: 'bg-amber/15 text-amber',
  bad: 'bg-danger-red/15 text-danger-text',
  neutral: 'bg-white/10 text-clean-white/80',
} as const;

/** A short status. The words carry the meaning; the colour only backs them up. */
export function StatusBadge({ tone, children }: { tone: keyof typeof TONES; children: string }) {
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>
      {children}
    </span>
  );
}
