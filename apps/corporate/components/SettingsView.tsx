'use client';

import { describeAuthError } from '@ridemesh/firebase';
import { readCompanySettings, updateCompanySettings } from '@ridemesh/firebase/company';
import { useAuth } from '@ridemesh/firebase/react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  validateSettings,
  windowExplanation,
  type SettingsBaseline,
  type SettingsValues,
} from '../lib/management';
import { primaryButtonClass } from '../lib/ui';
import { ErrorNotice, InfoNotice } from './AuthCard';
import { PageShell } from './PageShell';
import { TextField } from './TextField';

/** The company's name and how long a driver has to decline a match. */
export function SettingsView() {
  const { client } = useAuth();
  const [baseline, setBaseline] = useState<SettingsBaseline | null>(null);
  const [values, setValues] = useState<SettingsValues>({ name: '', window: '' });
  const [errors, setErrors] = useState<Partial<Record<keyof SettingsValues, string>>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const settings = await readCompanySettings(client);
      setBaseline(settings);
      setValues({ name: settings.name, window: String(settings.driverDeclineWindowMinutes) });
      setLoadError(null);
    } catch (error) {
      setLoadError(describeAuthError(error).message);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const set = (field: keyof SettingsValues) => (value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setSaved(false);
  };

  const checked = baseline ? validateSettings(baseline, values) : null;
  // Nothing to save only when the form is valid and matches what is stored; an invalid form can still be
  // submitted so that its mistakes are explained.
  const nothingToSave = checked?.ok === true && checked.changes === null;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!baseline || !checked) return;
    setFailure(null);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    if (!checked.changes) return;
    setSaving(true);
    try {
      const result = await updateCompanySettings(client, checked.changes);
      setBaseline({
        name: result.name,
        driverDeclineWindowMinutes: result.driverDeclineWindowMinutes,
      });
      setValues({ name: result.name, window: String(result.driverDeclineWindowMinutes) });
      setSaved(true);
    } catch (error) {
      setFailure(describeAuthError(error).message);
    } finally {
      setSaving(false);
    }
  };

  const minutes = Number(values.window);
  const explanation =
    values.window.trim() !== '' && Number.isInteger(minutes) && minutes >= 0 && minutes <= 30
      ? windowExplanation(minutes)
      : null;

  return (
    <PageShell title="Settings">
      <div className="max-w-md space-y-4">
        {loadError ? <ErrorNotice message={loadError} /> : null}
        {!baseline && !loadError ? (
          <p role="status" className="text-clean-white/70">
            Loading…
          </p>
        ) : null}
        {baseline ? (
          <form onSubmit={(event) => void submit(event)} className="space-y-4" noValidate>
            {failure ? <ErrorNotice message={failure} /> : null}
            {saved ? <InfoNotice message="Your settings are saved." /> : null}
            <TextField
              label="Company name"
              autoComplete="organization"
              value={values.name}
              onChange={set('name')}
              error={errors.name}
              disabled={saving}
            />
            <TextField
              label="Minutes a driver has to decline a match"
              type="number"
              inputMode="numeric"
              min={0}
              max={30}
              step={1}
              value={values.window}
              onChange={set('window')}
              error={errors.window}
              hint={explanation ?? 'A whole number from 0 to 30.'}
              disabled={saving}
            />
            <button
              type="submit"
              disabled={saving || nothingToSave}
              className={`${primaryButtonClass} sm:w-auto`}
            >
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </form>
        ) : null}
      </div>
    </PageShell>
  );
}
