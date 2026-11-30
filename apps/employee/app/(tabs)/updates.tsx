import {
  AuthFrame,
  AuthThemeProvider,
  Heading,
  Notice,
  SecondaryButton,
  Text,
  useAuthTheme,
} from '@ridemesh/mobile-auth';
import { cardSurface, fontSize, fontWeight, spacing } from '@ridemesh/ui';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { formatNoticeTime, noticeHeading, wasUnseen } from '../../src/notices';
import { useNotices } from '../../src/NoticesProvider';
import { theme } from '../../src/theme';

// How often the list looks at the clock again, for "5 minutes ago".
const NOW_REFRESH_MS = 60_000;

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), NOW_REFRESH_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function NoticeCard({
  heading,
  message,
  when,
  isNew,
}: {
  heading: string;
  message: string;
  when: string;
  isNew: boolean;
}) {
  const colours = useAuthTheme();
  return (
    <View
      accessibilityLabel={`${isNew ? 'New: ' : ''}${heading}. ${message}. ${when}`}
      style={[styles.card, { backgroundColor: colours.surface, borderColor: colours.border }]}
    >
      <Text style={[styles.heading, { color: colours.textPrimary }]}>
        {isNew ? '● ' : ''}
        {heading}
      </Text>
      <Text style={[styles.message, { color: colours.textPrimary }]}>{message}</Text>
      <Text style={[styles.when, { color: colours.textSecondary }]}>{when}</Text>
    </View>
  );
}

/** The person's updates, newest first. What the server tells them about their rides. */
export default function Updates() {
  const { state, seenUpTo, markSeen, retry } = useNotices();
  const now = useNow();
  // What the person had seen when they opened the list. The notices newer than that stay marked
  // while the list is on screen, even though opening it counts them as seen. Null while it is closed.
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  const latest = useRef(seenUpTo);
  latest.current = seenUpTo;

  useFocusEffect(
    useCallback(() => {
      setOpenedAt(latest.current);
      return () => setOpenedAt(null);
    }, []),
  );

  useEffect(() => {
    if (openedAt !== null && state.status === 'ready') markSeen();
  }, [openedAt, state, markSeen]);

  return (
    <AuthThemeProvider theme={theme}>
      <AuthFrame theme={theme} insets={false}>
        <Heading title="Updates" subtitle="What has changed with your rides, newest first." />
        {state.status === 'loading' ? (
          <ActivityIndicator accessibilityLabel="Loading your updates" color={theme.accent} />
        ) : null}
        {state.status === 'error' ? (
          <>
            <Notice tone="error">We could not load your updates. Please try again.</Notice>
            <SecondaryButton label="Try again" onPress={retry} />
          </>
        ) : null}
        {state.status === 'ready' && state.rows.length === 0 ? (
          <Notice tone="info">
            No updates yet. They appear here when something changes with a ride.
          </Notice>
        ) : null}
        {state.status === 'ready'
          ? state.rows.map((row) => (
              <NoticeCard
                key={row.id}
                heading={noticeHeading(row.type)}
                message={row.message}
                when={formatNoticeTime(row.createdAt, now)}
                isNew={openedAt !== null && wasUnseen(row, openedAt)}
              />
            ))
          : null}
      </AuthFrame>
    </AuthThemeProvider>
  );
}

const styles = StyleSheet.create({
  card: { ...cardSurface, padding: spacing[4], gap: spacing[1] },
  heading: { fontSize: fontSize.base, fontWeight: fontWeight.semibold },
  message: { fontSize: fontSize.base },
  when: { fontSize: fontSize.sm },
});
