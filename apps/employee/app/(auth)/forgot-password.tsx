import { ForgotPasswordScreen } from '@ridemesh/mobile-auth';
import { useRouter } from 'expo-router';
import { theme } from '../../src/theme';

export default function ForgotPassword() {
  const router = useRouter();
  // The shared screen asks for an `app` but only types it: it holds no passenger or driver logic, and
  // sends an ordinary password reset email whoever the account belongs to.
  return (
    <ForgotPasswordScreen
      app="passenger"
      theme={theme}
      onBackToSignIn={() => (router.canGoBack() ? router.back() : router.replace('/login'))}
    />
  );
}
