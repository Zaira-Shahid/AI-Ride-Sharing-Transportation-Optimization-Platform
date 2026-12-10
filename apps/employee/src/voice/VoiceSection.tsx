import { Notice, SecondaryButton, Text, useAuthTheme } from '@ridemesh/mobile-auth';
import type { SpeakingSpeed } from '@ridemesh/voice';
import { cardSurface, fontSize, fontWeight, spacing } from '@ridemesh/ui';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { theme } from '../theme';
import { useVoice } from './VoiceProvider';

const SPEEDS: { value: SpeakingSpeed; label: string }[] = [
  { value: 'slow', label: 'Slow' },
  { value: 'normal', label: 'Normal' },
  { value: 'fast', label: 'Fast' },
];

function SwitchRow({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: boolean;
  onChange: (next: boolean) => void;
}) {
  const colours = useAuthTheme();
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={[styles.rowLabel, { color: colours.textPrimary }]}>{label}</Text>
        <Text style={[styles.hint, { color: colours.textSecondary }]}>{hint}</Text>
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ false: colours.border, true: theme.textPrimary }}
        thumbColor={colours.surface}
      />
    </View>
  );
}

/**
 * Voice settings on the Profile tab (module A6b): the master switch, whether updates are spoken on
 * their own (off until chosen), speaking speed, a test, and the last few messages as text. Voice
 * commands are not part of this version, and the section says so in plain words.
 */
export function VoiceSection() {
  const colours = useAuthTheme();
  const { settings, change, output, testVoice, recent } = useVoice();
  return (
    <View
      style={[styles.card, { backgroundColor: colours.surface, borderColor: colours.border }]}
      accessibilityLabel="Voice settings"
    >
      <Text accessibilityRole="header" style={[styles.title, { color: colours.textPrimary }]}>
        Voice
      </Text>
      <SwitchRow
        label="Voice"
        hint="The master switch. When off, nothing is ever spoken."
        value={settings.voiceOn}
        onChange={(voiceOn) => change({ voiceOn })}
      />
      <SwitchRow
        label="Speak updates"
        hint="Say ride updates and new matches out loud. Every message is also shown as text."
        value={settings.speakUpdates}
        onChange={(speakUpdates) => change({ speakUpdates })}
      />

      <Text style={[styles.rowLabel, { color: colours.textPrimary }]}>Speaking speed</Text>
      <View style={styles.speeds} role="radiogroup" aria-label="Speaking speed">
        {SPEEDS.map(({ value, label }) => {
          const selected = settings.speed === value;
          return (
            <Pressable
              key={value}
              role="radio"
              aria-checked={selected}
              aria-label={`${label} speed`}
              onPress={() => change({ speed: value })}
              style={[
                styles.speed,
                {
                  borderColor: colours.textPrimary,
                  backgroundColor: selected ? colours.textPrimary : colours.surface,
                },
              ]}
            >
              <Text
                style={[
                  styles.speedLabel,
                  { color: selected ? colours.surface : colours.textPrimary },
                ]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {output === 'none' ? (
        <Notice tone="info">
          This device cannot speak out loud. Messages will still appear as text.
        </Notice>
      ) : null}
      {output === 'screen-reader' ? (
        <Notice tone="info">
          Your screen reader is on, so it reads messages instead of the app speaking.
        </Notice>
      ) : null}
      {output === 'speech' ? (
        settings.voiceOn ? (
          <SecondaryButton label="Test voice" onPress={testVoice} />
        ) : null
      ) : null}
      {output === 'speech' && !settings.voiceOn ? (
        <Text style={[styles.hint, { color: colours.textSecondary }]}>
          Turn Voice on to test it.
        </Text>
      ) : null}

      <Text style={[styles.hint, { color: colours.textSecondary }]}>
        Voice commands are not available yet.
      </Text>

      <Text accessibilityRole="header" style={[styles.rowLabel, { color: colours.textPrimary }]}>
        Recent messages
      </Text>
      {recent.length === 0 ? (
        <Text style={[styles.hint, { color: colours.textSecondary }]}>
          Nothing yet. Messages from this visit will be listed here.
        </Text>
      ) : (
        recent.map((message) => (
          <Text key={message.id} style={[styles.message, { color: colours.textPrimary }]}>
            {message.text}
          </Text>
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { ...cardSurface, padding: spacing[6], gap: spacing[3] },
  title: { fontSize: fontSize.xl, fontWeight: fontWeight.semibold },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  rowText: { flex: 1, gap: spacing[1] },
  rowLabel: { fontSize: fontSize.base, fontWeight: fontWeight.semibold },
  hint: { fontSize: fontSize.sm },
  speeds: { flexDirection: 'row', gap: spacing[2] },
  speed: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 8,
  },
  speedLabel: { fontSize: fontSize.base, fontWeight: fontWeight.medium },
  message: { fontSize: fontSize.sm },
});
