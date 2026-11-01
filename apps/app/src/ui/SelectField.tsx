import { useRef, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { color } from './theme';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectFieldProps {
  label: string;
  value: string;
  options: SelectOption[];
  onChange(value: string): void;
  error?: string;
  required?: boolean;
  placeholder?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  labelStyle?: StyleProp<TextStyle>;
  valueStyle?: StyleProp<TextStyle>;
}

export function SelectField({
  label,
  value,
  options,
  onChange,
  error,
  required = false,
  placeholder = 'Chọn',
  disabled = false,
  style,
  labelStyle,
  valueStyle,
}: SelectFieldProps) {
  const [visible, setVisible] = useState(false);
  const [popup, setPopup] = useState({ left: 12, top: 12, width: 200, height: 128 });
  const anchorRef = useRef<View>(null);
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const isWeb = Platform.OS === 'web' || screenWidth >= 640;

  const selectedOption = options.find((option) => option.value === value);
  const selectedLabel = selectedOption?.label ?? '';

  function openDropdown() {
    if (isWeb) {
      anchorRef.current?.measureInWindow((x, y, anchorWidth, anchorHeight) => {
        const popupWidth = Math.max(anchorWidth, 180);
        const popupHeight = Math.min(options.length * 40 + 8, 280, screenHeight * 0.6);
        const left = Math.max(12, Math.min(x, screenWidth - popupWidth - 12));
        const below = y + anchorHeight + 4;
        const top = below + popupHeight <= screenHeight - 12 ? below : Math.max(12, y - popupHeight - 4);
        setPopup({ left, top, width: popupWidth, height: popupHeight });
        setVisible(true);
      });
    } else {
      setVisible(true);
    }
  }

  return (
    <View style={styles.group}>
        <Text style={[styles.label, labelStyle]}>
        {label}
        {required ? ' *' : ''}
      </Text>
      <Pressable
        ref={anchorRef}
        accessibilityRole="combobox"
        accessibilityLabel={label}
          accessibilityState={{ expanded: visible, disabled }}
        onPress={openDropdown}
          disabled={disabled}
        style={[
          styles.input,
          style,
            disabled && styles.inputDisabled,
          visible && styles.inputFocused,
          Boolean(error) && styles.inputError,
        ]}
      >
        <Text
          numberOfLines={1}
            style={[styles.value, valueStyle, !selectedLabel && styles.placeholder]}
        >
          {selectedLabel || placeholder}
        </Text>
        <Text style={[styles.arrow, visible && styles.arrowFocused]}>▾</Text>
      </Pressable>
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Modal
        transparent
        visible={visible}
        animationType="fade"
        onRequestClose={() => setVisible(false)}
      >
        <View style={isWeb ? styles.webOverlay : styles.mobileOverlay}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Đóng danh sách lựa chọn"
            onPress={() => setVisible(false)}
            style={styles.overlayTap}
          />
          <View
            style={[
              isWeb ? [styles.webDropdown, popup] : styles.mobileDropdown,
            ]}
          >
            <ScrollView
              showsVerticalScrollIndicator={options.length > 6}
              contentContainerStyle={styles.dropdownContent}
            >
              {options.map((option, idx) => {
                const isSelected = option.value === value;
                const isLast = idx === options.length - 1;
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected, disabled: option.disabled }}
                    onPress={() => {
                      if (option.disabled) return;
                      onChange(option.value);
                      setVisible(false);
                    }}
                    style={[
                      styles.option,
                      isSelected && styles.optionSelected,
                        option.disabled && styles.optionDisabled,
                      isLast && styles.optionLast,
                    ]}
                    disabled={option.disabled}
                  >
                    <Text
                      style={[
                        styles.optionText,
                        isSelected && styles.optionTextSelected,
                        option.disabled && styles.optionTextDisabled,
                      ]}
                    >
                      {option.label}
                    </Text>
                    {isSelected ? <Text style={styles.checkmark}>✓</Text> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 6 },
  label: { color: color.text, fontSize: 14, fontWeight: '600' },
  input: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    backgroundColor: '#FFFFFF',
    outlineWidth: 0,
  },
  inputFocused: {
    borderColor: color.primary,
  },
  inputError: {
    borderColor: '#991B1B',
  },
    inputDisabled: {
      backgroundColor: '#E5E7EB',
      opacity: 0.72,
    },
  value: { flex: 1, color: color.text, fontSize: 14, lineHeight: 20 },
  placeholder: { color: color.textMuted },
  arrow: { color: '#5C5C5C', fontSize: 14, lineHeight: 18 },
  arrowFocused: { color: color.primary },
  error: { color: '#991B1B', fontSize: 13 },

  overlayTap: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  webOverlay: { flex: 1, backgroundColor: 'transparent' },
  mobileOverlay: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: color.overlay },

  webDropdown: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: '#D4D4D4',
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 6,
    overflow: 'hidden',
  },
  mobileDropdown: {
    maxHeight: '70%',
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  dropdownContent: { paddingVertical: 4 },
  option: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderColor: '#E5E7EB',
  },
  optionLast: {
    borderBottomWidth: 0,
  },
  optionSelected: {
    backgroundColor: '#EFF6FF',
  },
  optionText: { color: color.text, fontSize: 14, lineHeight: 20 },
  optionTextSelected: { color: color.primary, fontWeight: '600' },
    optionDisabled: { backgroundColor: '#F3F4F6' },
    optionTextDisabled: { color: '#9CA3AF' },
  checkmark: { color: color.primary, fontSize: 14, fontWeight: '700' },
});
