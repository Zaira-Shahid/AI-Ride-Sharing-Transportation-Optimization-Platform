import { validateProfileUpdate } from '@ridemesh/types';

// The "Join your company" form's check (module A5a). Plain, so it can be unit tested. The server
// checks again and has the final word, including whether the code is real.

export interface JoinValues {
  code: string;
  name: string;
  phone: string;
}
export type JoinField = keyof JoinValues;

/** The longest code the server accepts. */
export const JOIN_CODE_MAX = 200;

export type JoinValidation =
  | { ok: true; data: { code: string; name: string; phone?: string } }
  | { ok: false; errors: Partial<Record<JoinField, string>> };

export function validateJoin(values: JoinValues): JoinValidation {
  const errors: Partial<Record<JoinField, string>> = {};
  const code = values.code.trim();
  if (code.length === 0) errors.code = 'Enter the invitation code you were sent.';
  else if (code.length > JOIN_CODE_MAX)
    errors.code = 'That code is too long. Check it and try again.';

  const person = validateProfileUpdate({ name: values.name, phone: values.phone });
  if (!person.ok) {
    if (person.errors.name) errors.name = person.errors.name;
    if (person.errors.phone) errors.phone = person.errors.phone;
  }

  if (Object.keys(errors).length > 0 || !person.ok) return { ok: false, errors };
  return {
    ok: true,
    data: {
      code,
      name: person.data.name,
      ...(person.data.phone ? { phone: person.data.phone } : {}),
    },
  };
}
