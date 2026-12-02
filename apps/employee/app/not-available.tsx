import { APP_DISPLAY_NAMES } from '@ridemesh/config';
import { EMPLOYEE_APP_REFUSAL } from '@ridemesh/firebase/employee';
import { useAuth } from '@ridemesh/firebase/react';
import { AuthFrame, Heading, PrimaryButton } from '@ridemesh/mobile-auth';
import { theme } from '../src/theme';

/** Shown to a signed-in account that is not a company member (a passenger, a driver, staff). */
export default function NotAvailable() {
  const { signOut } = useAuth();
  return (
    <AuthFrame theme={theme}>
      <Heading
        title="Not available"
        subtitle={`${EMPLOYEE_APP_REFUSAL} ${APP_DISPLAY_NAMES.employee} is for employees of a company that has invited them.`}
      />
      <PrimaryButton label="Sign out" onPress={() => void signOut()} />
    </AuthFrame>
  );
}
