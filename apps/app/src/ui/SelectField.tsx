import { useRef, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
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
  searchable?: boolean;
  searchPlaceholder?: string;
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
  searchable,
  searchPlaceholder = 'Tìm trong danh sách',
  style,
  labelStyle,
  valueStyle,
}: SelectFieldProps) {
  const [visible, setVisible] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [popup, setPopup] = useState({ left: 12, top: 12, width: 200, height: 128 });
  const anchorRef = useRef<View>(null);
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const isWeb = Platform.OS === 'web' || screenWidth >= 640;
  const showSearch = searchable ?? true;
  const normalizedSearch = normalizeSearchText(searchText);
  const visibleOptions = showSearch && normalizedSearch
    ? options.filter((option) => normalizeSearchText(option.label).includes(normalizedSearch))
    : options;

  const selectedOption = options.find((option) => option.value === value);
  const selectedLabel = selectedOption?.label ?? '';

  function showDropdown() {
    if (isWeb) {
      anchorRef.current?.measureInWindow((x, y, anchorWidth, anchorHeight) => {
        const popupWidth = Math.max(anchorWidth, 180);
        const popupContentHeight = options.length * 40 + (showSearch ? 56 : 8);
        const popupHeight = Math.min(popupContentHeight, 280, screenHeight * 0.6);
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

  function openDropdown() {
    setSearchText('');
    showDropdown();
  }

  function closeDropdown() {
    setVisible(false);
    setSearchText('');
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
        <Text numberOfLines={1} style={[styles.value, valueStyle, !selectedLabel && styles.placeholder]}>
          {selectedLabel || placeholder}
        </Text>
        <Text style={[styles.arrow, visible && styles.arrowFocused]}>▾</Text>
      </Pressable>
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Modal
        transparent
        visible={visible}
        animationType="fade"
        onRequestClose={closeDropdown}
      >
        <View style={isWeb ? styles.webOverlay : styles.mobileOverlay}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Đóng danh sách lựa chọn"
            onPress={closeDropdown}
            style={styles.overlayTap}
          />
          <View
            style={[
              isWeb ? [styles.webDropdown, popup] : styles.mobileDropdown,
            ]}
          >
            {showSearch ? (
              <View style={styles.searchBox}>
                <TextInput
                  accessibilityLabel={`Tìm ${label}`}
                  value={searchText}
                  onChangeText={setSearchText}
                  placeholder={searchPlaceholder}
                  placeholderTextColor={color.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoFocus
                  returnKeyType="search"
                  style={styles.searchInput}
                />
              </View>
            ) : null}
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={visibleOptions.length > 6}
              contentContainerStyle={styles.dropdownContent}
            >
              {visibleOptions.length === 0 ? (
                <Text style={styles.noResults}>Không tìm thấy lựa chọn phù hợp.</Text>
              ) : visibleOptions.map((option, idx) => {
                const isSelected = option.value === value;
                const isLast = idx === visibleOptions.length - 1;
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected, disabled: option.disabled }}
                    onPress={() => {
                      if (option.disabled) return;
                      onChange(option.value);
                      closeDropdown();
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
  label: { color: color.text, fontSize: 16, lineHeight: 24, fontWeight: '600' },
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
  inputDisabled: { backgroundColor: '#E5E7EB' },
  value: { flex: 1, color: color.text, fontSize: 16, lineHeight: 24 },
  placeholder: { color: color.textMuted },
  arrow: { color: color.textMuted, fontSize: 16, lineHeight: 24 },
  arrowFocused: { color: color.primary },
  error: { color: '#991B1B', fontSize: 16, lineHeight: 24 },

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
  searchBox: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
  },
  searchInput: {
    height: 48,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: '#D4D4D4',
    borderRadius: 6,
    color: color.text,
    fontSize: 16,
    outlineWidth: 0,
  },
  noResults: { paddingHorizontal: 16, paddingVertical: 14, color: color.textMuted, fontSize: 16, lineHeight: 24 },
  option: {
    minHeight: 48,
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
  optionText: { color: color.text, fontSize: 16, lineHeight: 24 },
  optionTextSelected: { color: color.primary, fontWeight: '600' },
    optionDisabled: { backgroundColor: '#F3F4F6' },
  optionTextDisabled: { color: color.textMuted },
  checkmark: { color: color.primary, fontSize: 16, fontWeight: '700' },
});

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .trim();
}
