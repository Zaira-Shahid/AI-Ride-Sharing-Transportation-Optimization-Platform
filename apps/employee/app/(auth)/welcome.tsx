import { APP_DISPLAY_NAMES } from '@ridemesh/config';
import {
  AuthFrame,
  BrandMark,
  Heading,
  PrimaryButton,
  SecondaryButton,
} from '@ridemesh/mobile-auth';
import { spacing } from '@ridemesh/ui';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { theme } from '../../src/theme';

export default function Welcome() {
  const router = useRouter();
  return (
    <AuthFrame theme={theme}>
      <View style={{ flex: 1, justifyContent: 'center', gap: spacing[6] }}>
        <BrandMark size={72} />
        <Heading
          title={APP_DISPLAY_NAMES.employee}
          subtitle="Share your commute with colleagues. Sign in, or create an account and join your company with the code you were sent."
        />
        <PrimaryButton label="Sign in" onPress={() => router.push('/login')} />
        <SecondaryButton label="Create account" onPress={() => router.push('/register')} />
      </View>
    </AuthFrame>
  );
}
