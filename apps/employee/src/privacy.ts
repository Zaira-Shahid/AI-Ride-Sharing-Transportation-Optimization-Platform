// What the employee's "Privacy and data" section tells them (module A5a), written from what the server
// does for an employee (docs/a2c-employee-data-rights-design.md). Plain functions, unit tested.

/** What the section tells the person about keeping and removing data, in plain language. */
export function employeePrivacyNotes(): readonly string[] {
  return [
    'You can download a copy of your details, your company membership, your driving details, your rides and your updates.',
    'Your company never sees where you go. It sees only counts, your name and whether you are a driver.',
    'If you delete your account, your profile, vehicle details and updates are removed, and your past rides are no longer linked to you.',
    'Your company keeps a record that you were a member, without your name or email, so its past rides still add up.',
    'You cannot delete your account while you are online, have a ride in progress or have a ride request open.',
    'If you are your company’s only administrator and others are still members, make someone else an administrator first.',
    'We also keep a log that an action happened. It holds an account ID, never your name or email.',
  ];
}

/** The deletion dialog's text: what goes and what stays. */
export function employeeDeleteDialogMessage(): string {
  return 'This permanently deletes your profile, vehicle details and updates, and your past rides will no longer be linked to you. Your company keeps a record of your membership without your name or email. This cannot be undone.';
}
