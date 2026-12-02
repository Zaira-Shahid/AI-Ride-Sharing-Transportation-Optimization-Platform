import { VerifyEmailScreen } from '@ridemesh/mobile-auth';
import { theme } from '../src/theme';

// The shared screen asks for an `app` but only types it: it sends and re-checks the verification email
// and holds no passenger or driver logic.
export default function VerifyEmail() {
  return <VerifyEmailScreen app="passenger" theme={theme} />;
}
