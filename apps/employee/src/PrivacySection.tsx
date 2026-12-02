import { deleteMyAccount, exportMyData } from '@ridemesh/firebase';
import { useAuth } from '@ridemesh/firebase/react';
import {
  ConfirmDialog,
  DELETE_FAILED,
  EXPORT_FAILED,
  Notice,
  PrimaryButton,
  SecondaryButton,
  Text,
  TextButton,
  TextField,
  describeDataRightsError,
  exportFileName,
  exportJson,
  isDeleteConfirmed,
  useAuthTheme,
} from '@ridemesh/mobile-auth';
import { cardSurface, fontSize, fontWeight, spacing } from '@ridemesh/ui';
import { useState } from 'react';
import { Platform, Share, StyleSheet, View } from 'react-native';
import { employeeDeleteDialogMessage, employeePrivacyNotes } from './privacy';

/** Saves text as a file in a browser. Only called on web. */
function downloadJson(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

type DeleteStep = 'idle' | 'confirming' | 'typing';

/**
 * An employee's way to the export and account deletion the server already offers them (module A2c).
 * Export: the web build downloads a .json file, a phone opens the system share sheet. Deletion is
 * two steps on purpose: a dialog saying what goes and what stays, then typing DELETE. A refusal from
 * the server (a ride in progress, being the only administrator, too many tries) is shown as written.
 */
export function PrivacySection() {
  const theme = useAuthTheme();
  const { client, signOut } = useAuth();

  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const [step, setStep] = useState<DeleteStep>('idle');
  const [typed, setTyped] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const runExport = async () => {
    setExportNotice(null);
    setExportError(null);
    setExporting(true);
    try {
      const data = await exportMyData(client);
      const text = exportJson(data);
      if (Platform.OS === 'web') {
        downloadJson(exportFileName(data.exportedAt), text);
      } else {
        await Share.share({ title: 'My RideMesh Work data', message: text });
      }
      setExportNotice(
        data.truncated
          ? 'Your data is ready. It is very large, so some records were left out.'
          : Platform.OS === 'web'
            ? 'Your data was downloaded as a file.'
            : 'Your data is ready to save or share.',
      );
    } catch (error) {
      setExportError(describeDataRightsError(error, EXPORT_FAILED));
    } finally {
      setExporting(false);
    }
  };

  const cancelDelete = () => {
    setStep('idle');
    setTyped('');
    setDeleteError(null);
  };

  const runDelete = async () => {
    setDeleteError(null);
    setDeleting(true);
    try {
      await deleteMyAccount(client);
    } catch (error) {
      setDeleteError(describeDataRightsError(error, DELETE_FAILED));
      setDeleting(false);
      return;
    }
    // The account no longer exists; ending the local session returns the app to the welcome screen.
    try {
      await signOut();
    } catch {
      setDeleteError('Your account was deleted. Please close and reopen the app.');
      setDeleting(false);
    }
  };

  return (
    <View
      style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
      accessibilityLabel="Privacy and data"
    >
      <Text accessibilityRole="header" style={[styles.heading, { color: theme.textPrimary }]}>
        Privacy and data
      </Text>
      <View style={styles.notes}>
        {employeePrivacyNotes().map((note) => (
          <Text key={note} style={[styles.note, { color: theme.textSecondary }]}>
            {'•'} {note}
          </Text>
        ))}
      </View>

      {exportNotice ? <Notice tone="info">{exportNotice}</Notice> : null}
      {exportError ? <Notice tone="error">{exportError}</Notice> : null}
      <SecondaryButton
        label={exporting ? 'Preparing your data' : 'Download my data'}
        onPress={() => void runExport()}
        disabled={exporting || deleting}
      />

      {deleteError ? <Notice tone="error">{deleteError}</Notice> : null}
      {step === 'typing' ? (
        <>
          <TextField
            label="Type DELETE to confirm"
            value={typed}
            onChangeText={setTyped}
            autoCapitalize="characters"
            editable={!deleting}
            hint="This cannot be undone."
          />
          <PrimaryButton
            label="Permanently delete my account"
            onPress={() => void runDelete()}
            loading={deleting}
            disabled={!isDeleteConfirmed(typed)}
          />
          <TextButton label="Cancel deletion" onPress={cancelDelete} disabled={deleting} />
        </>
      ) : (
        <SecondaryButton
          label="Delete my account"
          onPress={() => {
            setDeleteError(null);
            setStep('confirming');
          }}
          disabled={exporting}
        />
      )}

      <ConfirmDialog
        visible={step === 'confirming'}
        title="Delete your account?"
        message={employeeDeleteDialogMessage()}
        confirmLabel="Continue"
        onConfirm={() => setStep('typing')}
        onCancel={cancelDelete}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { ...cardSurface, padding: spacing[6], gap: spacing[3] },
  heading: { fontSize: fontSize.lg, fontWeight: fontWeight.semibold },
  notes: { gap: spacing[1] },
  note: { fontSize: fontSize.sm },
});
