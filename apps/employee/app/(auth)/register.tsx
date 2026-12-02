import { APP_DISPLAY_NAMES } from '@ridemesh/config';
import { describeAuthError, type AuthFailure } from '@ridemesh/firebase';
import { registerEmployeeAccount } from '@ridemesh/firebase/employee';
import { useAuth } from '@ridemesh/firebase/react';
import {
  AuthFrame,
  Heading,
  Notice,
  PrimaryButton,
  TextButton,
  TextField,
} from '@ridemesh/mobile-auth';
import { validateRegistration, type RegistrationField } from '@ridemesh/types';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import type { TextInput } from 'react-native';
import { theme } from '../../src/theme';

type Field = 'name' | 'email' | 'password' | 'confirmPassword';
type FieldErrors = Partial<Record<RegistrationField, string>>;

export default function Register() {
  const router = useRouter();
  const { client, runAuthFlow } = useAuth();
  const [values, setValues] = useState<Record<Field, string>>({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<AuthFailure | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const emailRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const confirmRef = useRef<TextInput>(null);

  const set = (field: Field) => (value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  };

  const submit = async () => {
    setFailure(null);
    const validation = validateRegistration({ ...values, phone: '' });
    if (!validation.ok) {
      setFieldErrors(validation.errors);
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      // The session only changes once the whole flow has finished, so the app does not jump to the
      // verification screen half-way through.
      await runAuthFlow(() => registerEmployeeAccount(client, values));
    } catch (error) {
      const described = describeAuthError(error);
      setFailure(described);
      if (described.kind === 'email-in-use') setFieldErrors({ email: described.message });
      if (described.kind === 'invalid-email') setFieldErrors({ email: described.message });
      if (described.kind === 'weak-password') setFieldErrors({ password: described.message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthFrame theme={theme}>
      <Heading
        title="Create your account"
        subtitle={`${APP_DISPLAY_NAMES.employee}. Use the email address your company invited.`}
      />

      {failure && failure.kind !== 'email-in-use' ? (
        <Notice tone="error">{failure.message}</Notice>
      ) : null}

      <TextField
        label="Full name"
        value={values.name}
        onChangeText={set('name')}
        error={fieldErrors.name}
        autoComplete="name"
        textContentType="name"
        autoCapitalize="words"
        returnKeyType="next"
        onSubmitEditing={() => emailRef.current?.focus()}
        editable={!submitting}
      />
      <TextField
        label="Email"
        value={values.email}
        onChangeText={set('email')}
        error={fieldErrors.email}
        inputRef={emailRef}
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
        hint="At least 8 characters."
        inputRef={passwordRef}
        secure
        autoComplete="new-password"
        textContentType="newPassword"
        autoCapitalize="none"
        returnKeyType="next"
        onSubmitEditing={() => confirmRef.current?.focus()}
        editable={!submitting}
      />
      <TextField
        label="Confirm password"
        value={values.confirmPassword}
        onChangeText={set('confirmPassword')}
        error={fieldErrors.confirmPassword}
        inputRef={confirmRef}
        secure
        autoComplete="new-password"
        textContentType="newPassword"
        autoCapitalize="none"
        returnKeyType="done"
        onSubmitEditing={() => void submit()}
        editable={!submitting}
      />

      <PrimaryButton
        label={
          submitting ? 'Creating account' : failure?.retryable ? 'Try again' : 'Create account'
        }
        onPress={() => void submit()}
        loading={submitting}
      />
      <TextButton
        label="Already have an account? Sign in"
        onPress={() => router.replace('/login')}
        disabled={submitting}
      />
    </AuthFrame>
  );
}
