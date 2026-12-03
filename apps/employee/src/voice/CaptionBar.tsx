import { Text } from '@ridemesh/mobile-auth';
import { fontSize, fontWeight, spacing } from '@ridemesh/ui';
import { Pressable, StyleSheet, View } from 'react-native';
import { theme } from '../theme';
import { useVoice } from './VoiceProvider';

/**
 * The written copy of whatever the app announces (module A6b). The container is always there and
 * announces politely to a screen reader when its text changes; it takes no space while empty.
 */
export function CaptionBar() {
  const { caption, dismissCaption } = useVoice();
  return (
    <View accessibilityLiveRegion="polite" role="status" testID="caption-bar">
      {caption ? (
        <View style={styles.bar}>
          <Text style={styles.text}>{caption.text}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss message"
            onPress={dismissCaption}
            style={styles.dismiss}
          >
            <Text style={styles.dismissLabel}>Dismiss</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    backgroundColor: theme.textPrimary,
  },
  text: {
    flex: 1,
    color: theme.background,
    fontSize: fontSize.base,
    fontWeight: fontWeight.medium,
  },
  dismiss: { minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: spacing[2] },
  dismissLabel: { color: theme.background, fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
});
