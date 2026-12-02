import { describeAuthError, type AuthFailure } from '@ridemesh/firebase';
import { applyToDrive, requestEmployeeDriverReview } from '@ridemesh/firebase/employee';
import { useAuth } from '@ridemesh/firebase/react';
import {
  Heading,
  Notice,
  PrimaryButton,
  SecondaryButton,
  Text,
  useAuthTheme,
} from '@ridemesh/mobile-auth';
import { cardSurface, fontSize, fontWeight, spacing } from '@ridemesh/ui';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { pendingSummary, rejectionLabel, type DriveState, type Rejection } from '../drive';
import { driveActions, registerVoiceActions, unregisterVoiceActions } from '../voice/actions';

/** Runs an action, showing a refusal in the server's own words. */
function useDoing() {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<AuthFailure | null>(null);
  const run = async (work: () => Promise<unknown>) => {
    setFailure(null);
    setBusy(true);
    try {
      await work();
    } catch (error) {
      setFailure(describeAuthError(error));
    } finally {
      setBusy(false);
    }
  };
  return { busy, failure, run };
}

/** Step one: an employee who has not asked to drive yet. */
export function ApplyCard() {
  const { client } = useAuth();
  const { busy, failure, run } = useDoing();
  const state: DriveState = { kind: 'not-applied' };
  const actions = driveActions(state, {
    apply: () => run(() => applyToDrive(client)),
    askForReview: () => undefined,
  });
  useEffect(() => {
    registerVoiceActions('drive', actions);
    return () => unregisterVoiceActions('drive');
  });

  return (
    <>
      <Heading
        title="Offer rides to colleagues"
        subtitle="Share your commute: your administrator approves you first, then colleagues heading your way can be matched with you."
      />
      {failure ? <Notice tone="error">{failure.message}</Notice> : null}
      {actions.map((action) => (
        <PrimaryButton
          key={action.id}
          label={busy ? 'Applying' : action.label}
          onPress={() => void action.run()}
          loading={busy}
          disabled={!action.enabled}
        />
      ))}
    </>
  );
}

/** Step three: everything is in, and the administrator has not decided. */
export function WaitingCard({ pending }: { pending: readonly ('DRIVER' | 'VEHICLE')[] }) {
  const theme = useAuthTheme();
  return (
    <>
      <Heading
        title="Waiting for review"
        subtitle="Your administrator is looking at your application. You will be able to offer rides as soon as they approve it."
      />
      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Being reviewed</Text>
        <Text style={[styles.cardText, { color: theme.textSecondary }]}>
          {pendingSummary(pending)}
        </Text>
      </View>
    </>
  );
}

/** Step four: something was rejected. Shows why, and how to fix it and ask again. */
export function RejectedCard({
  rejections,
  driverRequested,
  onChangeVehicle,
}: {
  rejections: readonly Rejection[];
  driverRequested: boolean;
  onChangeVehicle: () => void;
}) {
  const { client } = useAuth();
  const theme = useAuthTheme();
  const { busy, failure, run } = useDoing();
  const [asked, setAsked] = useState(false);
  const state: DriveState = { kind: 'rejected', rejections: [...rejections] };
  const actions = driveActions(state, {
    apply: () => undefined,
    askForReview: () =>
      run(async () => {
        // After driving was revoked the application is closed: open it again before asking.
        if (!driverRequested) await applyToDrive(client);
        for (const rejection of rejections) {
          await requestEmployeeDriverReview(client, rejection.target);
        }
        setAsked(true);
      }),
  });
  useEffect(() => {
    registerVoiceActions('drive', actions);
    return () => unregisterVoiceActions('drive');
  });
  const vehicleRejected = rejections.some((rejection) => rejection.target === 'VEHICLE');

  return (
    <>
      <Heading
        title="Not approved yet"
        subtitle="Your administrator asked for a change. Fix what they mention, then ask for another review."
      />
      {rejections.map((rejection) => (
        <View
          key={rejection.target}
          accessibilityLabel={`${rejectionLabel(rejection.target)} rejected`}
          style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
        >
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>
            {rejectionLabel(rejection.target)}: rejected
          </Text>
          <Text style={[styles.cardText, { color: theme.textSecondary }]}>
            {rejection.reason ? `Reason: ${rejection.reason}` : 'No reason was given.'}
          </Text>
        </View>
      ))}
      {failure ? <Notice tone="error">{failure.message}</Notice> : null}
      {asked ? <Notice tone="info">Thank you. Your administrator will look again.</Notice> : null}
      {vehicleRejected ? (
        <SecondaryButton label="Change my vehicle" onPress={onChangeVehicle} disabled={busy} />
      ) : null}
      {actions.map((action) => (
        <PrimaryButton
          key={action.id}
          label={busy ? 'Asking' : action.label}
          onPress={() => void action.run()}
          loading={busy}
          disabled={!action.enabled || asked}
        />
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  card: { ...cardSurface, padding: spacing[4], gap: spacing[1] },
  cardTitle: { fontSize: fontSize.base, fontWeight: fontWeight.semibold },
  cardText: { fontSize: fontSize.base },
});
