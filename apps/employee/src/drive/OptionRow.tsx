import { Text, useAuthTheme } from '@ridemesh/mobile-auth';
import { fontSize, fontWeight, radius, spacing } from '@ridemesh/ui';
import { Pressable, StyleSheet, View } from 'react-native';

interface OptionRowProps<Value extends string> {
  label: string;
  options: readonly { value: Value; label: string }[];
  value: Value | '';
  onChange: (value: Value) => void;
  error?: string | undefined;
  disabled?: boolean;
}

/** A row of choices where exactly one is picked, read out as a group of radio buttons. */
export function OptionRow<Value extends string>({
  label,
  options,
  value,
  onChange,
  error,
  disabled = false,
}: OptionRowProps<Value>) {
  const theme = useAuthTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: theme.textPrimary }]}>{label}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.row}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityState={{ checked: selected, disabled }}
              // The checked state, in the form a browser's accessibility tree reads for a radio.
              aria-checked={selected}
              disabled={disabled}
              onPress={() => onChange(option.value)}
              style={[
                styles.option,
                {
                  borderColor: selected ? theme.primary : error ? theme.danger : theme.border,
                  backgroundColor: selected ? theme.primary : theme.surface,
                },
              ]}
            >
              <Text
                style={[
                  styles.optionText,
                  { color: selected ? theme.onPrimary : theme.textPrimary },
                ]}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {error ? (
        <Text accessibilityLiveRegion="polite" style={[styles.message, { color: theme.danger }]}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing[1] },
  label: { fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  option: {
    minHeight: 44,
    minWidth: 56,
    paddingHorizontal: spacing[4],
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionText: { fontSize: fontSize.base, fontWeight: fontWeight.medium },
  message: { fontSize: fontSize.sm },
});
