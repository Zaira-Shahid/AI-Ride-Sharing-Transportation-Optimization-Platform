export interface NavItem {
  slug: string;
  label: string;
  href: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { slug: 'overview', label: 'Overview', href: '/' },
  { slug: 'employees', label: 'Employees', href: '/employees' },
  { slug: 'invitations', label: 'Invitations', href: '/invitations' },
  { slug: 'driver-applications', label: 'Driver applications', href: '/driver-applications' },
  { slug: 'settings', label: 'Settings', href: '/settings' },
];
