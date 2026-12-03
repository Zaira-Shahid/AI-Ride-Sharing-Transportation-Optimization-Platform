import { themes, type ThemeColors } from '@ridemesh/ui';

// The shared light theme, with one change: error text. The shared red (#EF4444) is only about 3.5:1 on
// the light background, below the 4.5:1 that small text needs (WCAG AA), and the error messages in
// every form are drawn with it. This app has its own theme object, so it uses a darker red here
// (about 5.9:1) instead of changing the shared theme that the passenger and driver apps also use.
export const ACCESSIBLE_DANGER = '#B91C1C';

export const theme: ThemeColors = { ...themes.light, danger: ACCESSIBLE_DANGER };
export const tabActiveTint = theme.textPrimary;
