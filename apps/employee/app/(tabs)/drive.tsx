import { useDriverProfile, useVehicle } from '@ridemesh/firebase/react';
import {
  AuthFrame,
  AuthThemeProvider,
  DriverHomeScreen,
  Notice,
  SecondaryButton,
} from '@ridemesh/mobile-auth';
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { driveState, type DriveInput } from '../../src/drive';
import { MatchesView } from '../../src/drive/MatchesView';
import { OptionRow } from '../../src/drive/OptionRow';
import { ApplyCard, RejectedCard, WaitingCard } from '../../src/drive/SetupCards';
import { VehicleForm, type VehicleInitial } from '../../src/drive/VehicleForm';
import { useDrive } from '../../src/DriveProvider';
import { theme } from '../../src/theme';

// Expo only inlines variables that are referenced literally.
const placesApiKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() || undefined;

type View_ = 'today' | 'matches';

/**
 * Offering rides. Until the company's administrator has approved the employee as a driver this walks
 * them through it (apply, vehicle, waiting, and fixing what was rejected). Once approved, "Today" is
 * the driver Home screen exactly as drivers know it, and "Matches" answers the rides matched to them.
 */
export default function Drive() {
  const { membership, openCount, retry } = useDrive();
  const driver = useDriverProfile();
  const vehicle = useVehicle();
  const [view, setView] = useState<View_>('today');
  const [changingVehicle, setChangingVehicle] = useState(false);

  const loading =
    membership.status === 'loading' || driver.status === 'loading' || vehicle.status === 'loading';
  const failed =
    membership.status === 'error' || driver.status === 'error' || vehicle.status === 'error';

  if (failed) {
    return (
      <AuthFrame theme={theme} insets={false}>
        <Notice tone="error">We could not load your driving details. Please try again.</Notice>
        <SecondaryButton
          label="Try again"
          onPress={() => {
            retry();
            if (driver.status === 'error') driver.retry();
            if (vehicle.status === 'error') vehicle.retry();
          }}
        />
      </AuthFrame>
    );
  }
  if (loading) {
    return (
      <AuthFrame theme={theme} insets={false}>
        <ActivityIndicator accessibilityLabel="Loading your driving details" color={theme.accent} />
      </AuthFrame>
    );
  }

  const member = membership.status === 'ready' ? membership.membership : null;
  const input: DriveInput = {
    member,
    driver: driver.status === 'ready' ? driver.driver : null,
    vehicle: vehicle.status === 'ready' ? vehicle.vehicle : null,
  };
  const state = driveState(input);

  if (state.kind === 'approved') {
    return (
      <AuthThemeProvider theme={theme}>
        <View style={{ flex: 1, backgroundColor: theme.background }}>
          <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
            <OptionRow<View_>
              label="Drive view"
              options={[
                { value: 'today', label: 'Today' },
                { value: 'matches', label: openCount > 0 ? `Matches (${openCount})` : 'Matches' },
              ]}
              value={view}
              onChange={setView}
            />
          </View>
          <View style={{ flex: 1 }}>
            {view === 'today' ? (
              <DriverHomeScreen theme={theme} placesApiKey={placesApiKey} />
            ) : (
              <MatchesView />
            )}
          </View>
        </View>
      </AuthThemeProvider>
    );
  }

  const initialVehicle: VehicleInitial | undefined =
    vehicle.status === 'ready'
      ? {
          type: vehicle.vehicle.type,
          make: vehicle.vehicle.make,
          model: vehicle.vehicle.model,
          plateNumber: vehicle.vehicle.plateNumber,
          seats: vehicle.vehicle.seatCapacity === null ? '' : String(vehicle.vehicle.seatCapacity),
        }
      : undefined;

  return (
    <AuthFrame theme={theme} insets={false}>
      {state.kind === 'not-applied' ? <ApplyCard /> : null}
      {state.kind === 'needs-vehicle' ? (
        <VehicleForm
          title="Add your vehicle"
          submitLabel="Save and send for review"
          {...(initialVehicle ? { initial: initialVehicle } : {})}
          onDone={() => undefined}
        />
      ) : null}
      {state.kind === 'waiting' ? <WaitingCard pending={state.pending} /> : null}
      {state.kind === 'rejected' && !changingVehicle ? (
        <RejectedCard
          rejections={state.rejections}
          driverRequested={member?.driverRequested === true}
          onChangeVehicle={() => setChangingVehicle(true)}
        />
      ) : null}
      {state.kind === 'rejected' && changingVehicle ? (
        <VehicleForm
          title="Change your vehicle"
          submitLabel="Save changes"
          {...(initialVehicle ? { initial: initialVehicle } : {})}
          onDone={() => setChangingVehicle(false)}
          onCancel={() => setChangingVehicle(false)}
        />
      ) : null}
    </AuthFrame>
  );
}
