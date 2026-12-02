import { describeAuthError, type AuthFailure } from '@ridemesh/firebase';
import { saveEmployeeVehicle, setEmployeeVehicleCapacity } from '@ridemesh/firebase/employee';
import { useAuth } from '@ridemesh/firebase/react';
import { Heading, Notice, PrimaryButton, TextButton, TextField } from '@ridemesh/mobile-auth';
import {
  SEAT_CAPACITY_MAX,
  SEAT_CAPACITY_MIN,
  VEHICLE_TYPES,
  validateSeatCapacity,
  validateVehicle,
  type VehicleField,
  type VehicleFormValues,
} from '@ridemesh/types';
import { useRef, useState } from 'react';
import type { TextInput } from 'react-native';
import { OptionRow } from './OptionRow';

const TYPE_LABELS: Record<(typeof VEHICLE_TYPES)[number], string> = {
  CAR: 'Car',
  VAN: 'Van',
  MINIBUS: 'Minibus',
};
const TYPE_OPTIONS = VEHICLE_TYPES.map((type) => ({ value: type, label: TYPE_LABELS[type] }));
const SEAT_OPTIONS = Array.from({ length: SEAT_CAPACITY_MAX - SEAT_CAPACITY_MIN + 1 }, (_, i) => {
  const seats = String(SEAT_CAPACITY_MIN + i);
  return { value: seats, label: seats };
});

type FieldErrors = Partial<Record<VehicleField | 'seats', string>>;

export interface VehicleInitial extends VehicleFormValues {
  seats: string;
}

const EMPTY: VehicleInitial = { type: '', make: '', model: '', plateNumber: '', seats: '' };

/**
 * The vehicle an employee offers rides in: the same checks the server makes, then the employee's own
 * save functions (their vehicle is reviewed by their company's administrator, not by platform staff).
 */
export function VehicleForm({
  initial = EMPTY,
  title,
  submitLabel,
  onDone,
  onCancel,
}: {
  initial?: VehicleInitial;
  title: string;
  submitLabel: string;
  onDone: () => void;
  onCancel?: () => void;
}) {
  const { client } = useAuth();
  const [values, setValues] = useState<VehicleInitial>(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<AuthFailure | null>(null);
  const [saving, setSaving] = useState(false);
  const modelRef = useRef<TextInput>(null);
  const plateRef = useRef<TextInput>(null);

  const set =
    <Field extends keyof VehicleInitial>(field: Field) =>
    (value: VehicleInitial[Field]) => {
      setValues((current) => ({ ...current, [field]: value }));
      setErrors((current) => ({ ...current, [field]: undefined }));
    };

  const submit = async () => {
    setFailure(null);
    const vehicle = validateVehicle(values);
    const seats = validateSeatCapacity(values.seats === '' ? null : Number(values.seats));
    if (!vehicle.ok || !seats.ok) {
      setErrors({
        ...(vehicle.ok ? {} : vehicle.errors),
        ...(seats.ok ? {} : { seats: seats.error }),
      });
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      await saveEmployeeVehicle(client, vehicle.data);
      await setEmployeeVehicleCapacity(client, seats.data);
      onDone();
    } catch (error) {
      setFailure(describeAuthError(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Heading
        title={title}
        subtitle="Your administrator looks at these before you can offer rides."
      />
      {failure ? <Notice tone="error">{failure.message}</Notice> : null}
      <OptionRow
        label="Vehicle type"
        options={TYPE_OPTIONS}
        value={values.type}
        onChange={set('type')}
        error={errors.type}
        disabled={saving}
      />
      <TextField
        label="Make"
        value={values.make}
        onChangeText={set('make')}
        error={errors.make}
        hint="For example Toyota."
        autoCapitalize="words"
        returnKeyType="next"
        onSubmitEditing={() => modelRef.current?.focus()}
        editable={!saving}
      />
      <TextField
        label="Model"
        value={values.model}
        onChangeText={set('model')}
        error={errors.model}
        hint="For example Corolla."
        inputRef={modelRef}
        autoCapitalize="words"
        returnKeyType="next"
        onSubmitEditing={() => plateRef.current?.focus()}
        editable={!saving}
      />
      <TextField
        label="Plate number"
        value={values.plateNumber}
        onChangeText={set('plateNumber')}
        error={errors.plateNumber}
        inputRef={plateRef}
        autoCapitalize="characters"
        returnKeyType="done"
        editable={!saving}
      />
      <OptionRow
        label="Seats for passengers (not counting you)"
        options={SEAT_OPTIONS}
        value={values.seats}
        onChange={set('seats')}
        error={errors.seats}
        disabled={saving}
      />
      <PrimaryButton
        label={saving ? 'Saving' : failure?.retryable ? 'Try again' : submitLabel}
        onPress={() => void submit()}
        loading={saving}
      />
      {onCancel ? <TextButton label="Cancel" onPress={onCancel} disabled={saving} /> : null}
    </>
  );
}
