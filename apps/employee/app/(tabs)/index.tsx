import { PassengerHomeScreen } from '@ridemesh/mobile-auth';
import { theme } from '../../src/theme';

// Expo only inlines variables that are referenced literally.
const placesApiKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() || undefined;

// An employee asks for a ride on exactly the screen a passenger does. The server sees an employee
// and matches them with colleagues only; the screen shows no fare because a company ride has none.
export default function Ride() {
  return <PassengerHomeScreen theme={theme} placesApiKey={placesApiKey} />;
}
