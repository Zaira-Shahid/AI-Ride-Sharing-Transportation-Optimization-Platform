import { describeAuthError, type AuthFailure } from '@ridemesh/firebase';
import { acceptMatch, declineMatch, type MatchRow } from '@ridemesh/firebase/employee';
import { useAuth } from '@ridemesh/firebase/react';
import {
  AuthFrame,
  ConfirmDialog,
  Heading,
  Notice,
  PrimaryButton,
  SecondaryButton,
  Text,
  useAuthTheme,
} from '@ridemesh/mobile-auth';
import { cardSurface, fontSize, fontWeight, spacing } from '@ridemesh/ui';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useDrive } from '../DriveProvider';
import { matchCardView } from '../matches';
import { theme as appTheme } from '../theme';
import {
  matchActions,
  registerVoiceActions,
  unregisterVoiceActions,
  type VoiceAction,
} from '../voice/actions';
import { announce } from '../voice/announce';

// One empty list for "nothing yet", so what is built from the rows is not rebuilt on every draw.
const NO_MATCHES: MatchRow[] = [];

/**
 * The rides the driver has been matched to and has not started. Before they accept, a card shows the
 * rider's first name, an approximate area and the time left; Accept and Decline are offered while the
 * window runs. After they accept (or the window ends and the match stands) it shows the full pickup.
 * Silence confirms: doing nothing is allowed, and the card says so.
 */
export function MatchesView() {
  const { client } = useAuth();
  const { matches, now, refreshMatches } = useDrive();
  const [failure, setFailure] = useState<AuthFailure | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [declining, setDeclining] = useState<MatchRow | null>(null);

  const rows = matches.status === 'ready' ? matches.rows : NO_MATCHES;

  const answer = async (work: () => Promise<unknown>, tripId: string) => {
    setFailure(null);
    setBusyId(tripId);
    try {
      await work();
    } catch (error) {
      setFailure(describeAuthError(error));
    } finally {
      await refreshMatches();
      setBusyId(null);
    }
  };

  const handlers = useMemo(
    () => ({
      accept: (tripId: string) =>
        answer(async () => {
          await acceptMatch(client, tripId);
          announce('You accepted the ride.');
        }, tripId),
      decline: async (tripId: string) => {
        setDeclining(null);
        await answer(async () => {
          await declineMatch(client, tripId);
          announce('You declined the ride. They will be matched with another driver.');
        }, tripId);
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [client],
  );

  // What a voice menu will be able to do here; the touch buttons below are drawn from the same list.
  const actionsByTrip = useMemo(
    () =>
      new Map(
        rows.map((row) => [
          row.tripId,
          matchActions(
            row,
            {
              accept: handlers.accept,
              // A confirmation comes first, by dialog here and by voice in module A6.
              decline: () => setDeclining(row),
            },
            matchCardView(row, now).canAnswer,
          ),
        ]),
      ),
    [rows, now, handlers],
  );
  useEffect(() => {
    registerVoiceActions('matches', [...actionsByTrip.values()].flat());
    return () => unregisterVoiceActions('matches');
  }, [actionsByTrip]);

  return (
    <AuthFrame theme={appTheme} insets={false}>
      <Heading
        title="Matches"
        subtitle="Colleagues matched to your ride. If you do nothing, the match stands."
      />
      {failure ? <Notice tone="error">{failure.message}</Notice> : null}
      {matches.status === 'loading' ? (
        <ActivityIndicator accessibilityLabel="Loading your matches" color={appTheme.accent} />
      ) : null}
      {matches.status === 'error' ? (
        <>
          <Notice tone="error">We could not load your matches. Please try again.</Notice>
          <SecondaryButton label="Try again" onPress={() => void refreshMatches()} />
        </>
      ) : null}
      {matches.status === 'ready' && rows.length === 0 ? (
        <Notice tone="info">
          No matches right now. When a colleague is matched to your ride, they appear here.
        </Notice>
      ) : null}
      {rows.map((row) => (
        <MatchCard
          key={row.tripId}
          row={row}
          now={now}
          busy={busyId === row.tripId}
          actions={actionsByTrip.get(row.tripId) ?? []}
        />
      ))}
      <ConfirmDialog
        visible={declining !== null}
        title={`Decline ${declining?.riderFirstName ?? ''}?`}
        message={`${declining?.riderFirstName ?? 'They'} will be told and will find another driver. They will not be offered to you again.`}
        confirmLabel="Yes, decline"
        cancelLabel="Keep the match"
        busy={busyId !== null}
        onConfirm={() => {
          if (declining) void handlers.decline(declining.tripId);
        }}
        onCancel={() => setDeclining(null)}
      />
    </AuthFrame>
  );
}

function MatchCard({
  row,
  now,
  busy,
  actions,
}: {
  row: MatchRow;
  now: number;
  busy: boolean;
  actions: readonly VoiceAction[];
}) {
  const theme = useAuthTheme();
  const view = matchCardView(row, now);
  return (
    <View
      accessibilityLabel={`Match: ${view.title}`}
      style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
    >
      <Text accessibilityRole="header" style={[styles.title, { color: theme.textPrimary }]}>
        {view.title}
      </Text>
      <Text style={[styles.line, { color: theme.textSecondary }]}>{view.statusLine}</Text>
      {view.pickupAddress ? (
        <Text style={[styles.line, { color: theme.textPrimary }]}>
          Pickup: {view.pickupAddress}
        </Text>
      ) : null}
      {view.decision === 'OPEN' ? (
        <Text style={[styles.hint, { color: theme.textSecondary }]}>
          You will see the exact pickup once you accept, or when the time to answer ends.
        </Text>
      ) : null}
      {view.waitingForPickup ? (
        <Text style={[styles.hint, { color: theme.textSecondary }]}>Getting the pickup…</Text>
      ) : null}
      {view.canAnswer
        ? actions.map((action) =>
            action.id.startsWith('accept') ? (
              <PrimaryButton
                key={action.id}
                label={action.label}
                onPress={() => void action.run()}
                loading={busy}
                disabled={!action.enabled || busy}
              />
            ) : (
              <SecondaryButton
                key={action.id}
                label={action.label}
                onPress={() => void action.run()}
                disabled={!action.enabled || busy}
              />
            ),
          )
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { ...cardSurface, padding: spacing[4], gap: spacing[2] },
  title: { fontSize: fontSize.lg, fontWeight: fontWeight.semibold },
  line: { fontSize: fontSize.base },
  hint: { fontSize: fontSize.sm },
});
