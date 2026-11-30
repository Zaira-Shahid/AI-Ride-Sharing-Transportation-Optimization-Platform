import { describeAuthError, type AuthFailure } from '@ridemesh/firebase';
import { joinCompany } from '@ridemesh/firebase/employee';
import { useAuth } from '@ridemesh/firebase/react';
import {
  AuthFrame,
  Heading,
  Notice,
  PrimaryButton,
  TextButton,
  TextField,
} from '@ridemesh/mobile-auth';
import { useRef, useState } from 'react';
import type { TextInput } from 'react-native';
import { validateJoin, type JoinField, type JoinValues } from '../src/join';
import { theme } from '../src/theme';

type FieldErrors = Partial<Record<JoinField, string>>;

export default function Join() {
  const { client, user, runAuthFlow, signOut } = useAuth();
  const [values, setValues] = useState<JoinValues>({
    code: '',
    name: user?.displayName ?? '',
    phone: '',
  });
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<AuthFailure | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const nameRef = useRef<TextInput>(null);
  const phoneRef = useRef<TextInput>(null);

  const set = (field: JoinField) => (value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  };

  const submit = async () => {
    setFailure(null);
    const validation = validateJoin(values);
    if (!validation.ok) {
      setFieldErrors(validation.errors);
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      // The app moves on to the tabs once the new token has been read, not half-way through.
      await runAuthFlow(() => joinCompany(client, validation.data));
    } catch (error) {
      setFailure(describeAuthError(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthFrame theme={theme}>
      <Heading
        title="Join your company"
        subtitle="Enter the invitation code your company administrator sent you. It only works for the email address it was sent to."
      />

      {failure ? <Notice tone="error">{failure.message}</Notice> : null}

      <TextField
        label="Invitation code"
        value={values.code}
        onChangeText={set('code')}
        error={fieldErrors.code}
        autoCapitalize="none"
        returnKeyType="next"
        onSubmitEditing={() => nameRef.current?.focus()}
        editable={!submitting}
      />
      <TextField
        label="Full name"
        value={values.name}
        onChangeText={set('name')}
        error={fieldErrors.name}
        inputRef={nameRef}
        autoComplete="name"
        textContentType="name"
        autoCapitalize="words"
        returnKeyType="next"
        onSubmitEditing={() => phoneRef.current?.focus()}
        editable={!submitting}
      />
      <TextField
        label="Phone number (optional)"
        value={values.phone}
        onChangeText={set('phone')}
        error={fieldErrors.phone}
        inputRef={phoneRef}
        autoComplete="tel"
        textContentType="telephoneNumber"
        keyboardType="phone-pad"
        returnKeyType="done"
        onSubmitEditing={() => void submit()}
        editable={!submitting}
      />

      <PrimaryButton
        label={submitting ? 'Joining' : failure?.retryable ? 'Try again' : 'Join company'}
        onPress={() => void submit()}
        loading={submitting}
      />
      <TextButton
        label="Use a different account"
        onPress={() => void signOut()}
        disabled={submitting}
      />
    </AuthFrame>
  );
}
