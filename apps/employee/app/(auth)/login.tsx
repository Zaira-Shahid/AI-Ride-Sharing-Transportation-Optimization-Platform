import { APP_DISPLAY_NAMES } from '@ridemesh/config';
import { describeAuthError, type AuthFailure } from '@ridemesh/firebase';
import { signInEmployee } from '@ridemesh/firebase/employee';
import { useAuth } from '@ridemesh/firebase/react';
import {
  AuthFrame,
  Heading,
  Notice,
  PrimaryButton,
  TextButton,
  TextField,
} from '@ridemesh/mobile-auth';
import { validateLogin, type LoginField, type LoginFormValues } from '@ridemesh/types';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import type { TextInput } from 'react-native';
import { theme } from '../../src/theme';

type FieldErrors = Partial<Record<LoginField, string>>;

export default function Login() {
  const router = useRouter();
  const { client, runAuthFlow } = useAuth();
  const [values, setValues] = useState<LoginFormValues>({ email: '', password: '' });
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<AuthFailure | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const passwordRef = useRef<TextInput>(null);

  const set = (field: LoginField) => (value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  };

  const submit = async () => {
    setFailure(null);
    const validation = validateLogin(values);
    if (!validation.ok) {
      setFieldErrors(validation.errors);
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      await runAuthFlow(() => signInEmployee(client, values));
    } catch (error) {
      const described = describeAuthError(error);
      setFailure(described);
      if (described.kind === 'invalid-email') setFieldErrors({ email: described.message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthFrame theme={theme}>
      <Heading title="Welcome back" subtitle={APP_DISPLAY_NAMES.employee} />

      {failure && failure.kind !== 'invalid-email' ? (
        <Notice tone="error">{failure.message}</Notice>
      ) : null}

      <TextField
        label="Email"
        value={values.email}
        onChangeText={set('email')}
        error={fieldErrors.email}
        autoComplete="email"
        textContentType="emailAddress"
        keyboardType="email-address"
        autoCapitalize="none"
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
        editable={!submitting}
      />
      <TextField
        label="Password"
        value={values.password}
        onChangeText={set('password')}
        error={fieldErrors.password}
        inputRef={passwordRef}
        secure
        autoComplete="current-password"
        textContentType="password"
        autoCapitalize="none"
        returnKeyType="done"
        onSubmitEditing={() => void submit()}
        editable={!submitting}
      />

      <PrimaryButton
        label={submitting ? 'Signing in' : failure?.retryable ? 'Try again' : 'Sign in'}
        onPress={() => void submit()}
        loading={submitting}
      />
      <TextButton
        label="Forgot password?"
        onPress={() => router.push('/forgot-password')}
        disabled={submitting}
      />
      <TextButton
        label={`New to ${APP_DISPLAY_NAMES.employee}? Create account`}
        onPress={() => router.replace('/register')}
        disabled={submitting}
      />
    </AuthFrame>
  );
}
