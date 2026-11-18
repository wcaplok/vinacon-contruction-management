import { useMemo, useRef, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { color, font } from './theme';

export interface DateFieldProps {
  label?: string;
  value: string;
  onChangeText(value: string): void;
  error?: string;
  placeholder?: string;
  required?: boolean;
  size?: 'default' | 'compact';
  disabled?: boolean;
  editable?: boolean;
  style?: StyleProp<ViewStyle>;
}

function parseToYMD(val: string): { year: number; month: number; day: number } | null {
  if (!val) return null;
  const trimmed = val.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) return { year: y, month: m, day: d };
  }
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(trimmed)) {
    const [d, m, y] = trimmed.split('/').map(Number);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) return { year: y, month: m, day: d };
  }
  return null;
}

function formatDMY(year: number, month: number, day: number): string {
  const d = String(day).padStart(2, '0');
  const m = String(month).padStart(2, '0');
  const y = String(year).padStart(4, '0');
  return `${d}/${m}/${y}`;
}

function formatYMD(year: number, month: number, day: number): string {
  const d = String(day).padStart(2, '0');
  const m = String(month).padStart(2, '0');
  const y = String(year).padStart(4, '0');
  return `${y}-${m}-${d}`;
}

function getTodayVN(): { year: number; month: number; day: number } {
  const now = new Date();
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.format(now).split('-').map(Number);
  return { year: parts[0], month: parts[1], day: parts[2] };
}

const WEEK_DAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

export function DateField({
  label,
  value,
  onChangeText,
  error,
  placeholder,
  required = false,
  size = 'default',
  disabled = false,
  editable = false,
  style,
}: DateFieldProps) {
  const [visible, setVisible] = useState(false);
  const [popup, setPopup] = useState({ left: 12, top: 12, width: 280, height: 340 });
  const [quickInput, setQuickInput] = useState('');
  const anchorRef = useRef<View>(null);

  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const isWeb = Platform.OS === 'web' || screenWidth >= 640;

  const parsedValue = useMemo(() => parseToYMD(value), [value]);
  const displayDate = parsedValue ? formatDMY(parsedValue.year, parsedValue.month, parsedValue.day) : '';

  const today = useMemo(() => getTodayVN(), []);
  const [viewYear, setViewYear] = useState<number>(() => parsedValue?.year ?? today.year);
  const [viewMonth, setViewMonth] = useState<number>(() => parsedValue?.month ?? today.month);

  function openPicker() {
    if (disabled) return;
    const current = parseToYMD(value) ?? getTodayVN();
    setViewYear(current.year);
    setViewMonth(current.month);
    setQuickInput(displayDate);

    if (isWeb) {
      anchorRef.current?.measureInWindow((x, y, _anchorWidth, anchorHeight) => {
        const popupWidth = 280;
        const popupHeight = 440;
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

  function handleSelectDate(year: number, month: number, day: number) {
    const formatted =
      placeholder?.toLowerCase() === 'dd/mm/yyyy'
        ? formatDMY(year, month, day)
        : formatYMD(year, month, day);
    onChangeText(formatted);
    setVisible(false);
  }

  function handleSelectToday() {
    handleSelectDate(today.year, today.month, today.day);
  }

  function handleClear() {
    onChangeText('');
    setVisible(false);
  }

  const calendarDays = useMemo(() => {
    const daysInCurrentMonth = new Date(viewYear, viewMonth, 0).getDate();
    const firstDayIndex = (new Date(viewYear, viewMonth - 1, 1).getDay() + 6) % 7;

    const prevMonth = viewMonth === 1 ? 12 : viewMonth - 1;
    const prevYear = viewMonth === 1 ? viewYear - 1 : viewYear;
    const daysInPrevMonth = new Date(prevYear, prevMonth, 0).getDate();

    const nextMonth = viewMonth === 12 ? 1 : viewMonth + 1;
    const nextYear = viewMonth === 12 ? viewYear + 1 : viewYear;

    const slots: Array<{
      year: number;
      month: number;
      day: number;
      isCurrentMonth: boolean;
      isToday: boolean;
      isSelected: boolean;
    }> = [];

    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const day = daysInPrevMonth - i;
      slots.push({
        year: prevYear,
        month: prevMonth,
        day,
        isCurrentMonth: false,
        isToday: prevYear === today.year && prevMonth === today.month && day === today.day,
        isSelected: Boolean(
          parsedValue &&
            prevYear === parsedValue.year &&
            prevMonth === parsedValue.month &&
            day === parsedValue.day,
        ),
      });
    }

    for (let day = 1; day <= daysInCurrentMonth; day++) {
      slots.push({
        year: viewYear,
        month: viewMonth,
        day,
        isCurrentMonth: true,
        isToday: viewYear === today.year && viewMonth === today.month && day === today.day,
        isSelected: Boolean(
          parsedValue &&
            viewYear === parsedValue.year &&
            viewMonth === parsedValue.month &&
            day === parsedValue.day,
        ),
      });
    }

    const remaining = 42 - slots.length;
    for (let day = 1; day <= remaining; day++) {
      slots.push({
        year: nextYear,
        month: nextMonth,
        day,
        isCurrentMonth: false,
        isToday: nextYear === today.year && nextMonth === today.month && day === today.day,
        isSelected: Boolean(
          parsedValue &&
            nextYear === parsedValue.year &&
            nextMonth === parsedValue.month &&
            day === parsedValue.day,
        ),
      });
    }

    return slots;
  }, [viewYear, viewMonth, parsedValue, today]);

  const isCompact = size === 'compact';

  return (
    <View style={[styles.group, style]}>
      {label ? (
        <Text style={styles.label}>
          {label}
          {required ? ' *' : ''}
        </Text>
      ) : null}

      {editable ? (
        <View
          ref={anchorRef}
          style={[
            styles.input,
            isCompact && styles.compactInput,
            disabled && styles.inputDisabled,
            visible && styles.inputFocused,
            Boolean(error) && styles.inputError,
          ]}
        >
          <TextInput
            accessibilityLabel={label || 'Ngày'}
            value={value}
            onChangeText={onChangeText}
            placeholder={placeholder || 'dd/mm/yyyy'}
            placeholderTextColor="#5C5C5C"
            editable={!disabled}
            maxLength={10}
            style={[styles.value, styles.editableValue, disabled && styles.valueDisabled]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Mở lịch${label ? `: ${label}` : ''}`}
            accessibilityState={{ expanded: visible, disabled }}
            disabled={disabled}
            onPress={openPicker}
            style={styles.calendarButton}
          >
            <Text style={[styles.arrow, visible && styles.arrowFocused]}>▦</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable
          ref={anchorRef}
          accessibilityRole="combobox"
          accessibilityLabel={label || 'Chọn ngày'}
          accessibilityState={{ expanded: visible, disabled }}
          disabled={disabled}
          onPress={openPicker}
          style={[
            styles.input,
            isCompact && styles.compactInput,
            disabled && styles.inputDisabled,
            visible && styles.inputFocused,
            Boolean(error) && styles.inputError,
          ]}
        >
          <Text
            numberOfLines={1}
            style={[
              styles.value,
              !displayDate && styles.placeholder,
              disabled && styles.valueDisabled,
            ]}
          >
            {displayDate || placeholder || 'dd/mm/yyyy'}
          </Text>
          <Text style={[styles.arrow, visible && styles.arrowFocused]}>▾</Text>
        </Pressable>
      )}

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
            accessibilityLabel="Đóng lịch"
            onPress={() => setVisible(false)}
            style={styles.overlayTap}
          />

          <View style={[isWeb ? [styles.webDropdown, popup] : styles.mobileDropdown]}>
            <View style={[styles.modalCard, !isWeb && styles.mobileModalCard]}>
              <View style={styles.header}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Năm trước"
                  onPress={() => setViewYear((y) => y - 1)}
                  style={[styles.navBtn, isWeb && styles.webNavBtn]}
                  hitSlop={6}
                >
                  <Text style={styles.navBtnText}>«</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Tháng trước"
                  onPress={() => {
                    if (viewMonth === 1) {
                      setViewMonth(12);
                      setViewYear((y) => y - 1);
                    } else {
                      setViewMonth((m) => m - 1);
                    }
                  }}
                  style={[styles.navBtn, isWeb && styles.webNavBtn]}
                  hitSlop={6}
                >
                  <Text style={styles.navBtnText}>‹</Text>
                </Pressable>

                <Text style={styles.headerTitle}>
                  Tháng {String(viewMonth).padStart(2, '0')}/{viewYear}
                </Text>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Tháng sau"
                  onPress={() => {
                    if (viewMonth === 12) {
                      setViewMonth(1);
                      setViewYear((y) => y + 1);
                    } else {
                      setViewMonth((m) => m + 1);
                    }
                  }}
                  style={[styles.navBtn, isWeb && styles.webNavBtn]}
                  hitSlop={6}
                >
                  <Text style={styles.navBtnText}>›</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Năm sau"
                  onPress={() => setViewYear((y) => y + 1)}
                  style={[styles.navBtn, isWeb && styles.webNavBtn]}
                  hitSlop={6}
                >
                  <Text style={styles.navBtnText}>»</Text>
                </Pressable>
              </View>

              <View style={styles.quickInputRow}>
                <TextInput
                  value={quickInput}
                  onChangeText={(text) => {
                    setQuickInput(text);
                    const parsed = parseToYMD(text);
                    if (parsed) {
                      setViewYear(parsed.year);
                      setViewMonth(parsed.month);
                    }
                  }}
                  placeholder="dd/mm/yyyy"
                  placeholderTextColor="#8A8A8A"
                  style={[styles.quickInput, isWeb && styles.webQuickInput]}
                  maxLength={10}
                />
                {parseToYMD(quickInput) ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      const parsed = parseToYMD(quickInput);
                      if (parsed) {
                        handleSelectDate(parsed.year, parsed.month, parsed.day);
                      }
                    }}
                    style={[styles.quickApplyBtn, isWeb && styles.webQuickApplyBtn]}
                  >
                    <Text style={styles.quickApplyText}>Chọn</Text>
                  </Pressable>
                ) : null}
              </View>

              <View style={styles.weekRow}>
                {WEEK_DAYS.map((wd) => (
                  <View key={wd} style={[styles.weekCell, isWeb && styles.webWeekCell]}>
                    <Text style={styles.weekText}>{wd}</Text>
                  </View>
                ))}
              </View>

              <View style={styles.grid}>
                {calendarDays.map((d, index) => (
                  <Pressable
                    key={index}
                    accessibilityRole="button"
                    accessibilityLabel={`${d.day}/${d.month}/${d.year}`}
                    onPress={() => handleSelectDate(d.year, d.month, d.day)}
                    style={[
                      styles.dayCell,
                      isWeb && styles.webDayCell,
                      d.isToday && !d.isSelected && styles.dayCellToday,
                      d.isSelected && styles.dayCellSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayText,
                        !d.isCurrentMonth && styles.dayTextOtherMonth,
                        d.isToday && !d.isSelected && styles.dayTextToday,
                        d.isSelected && styles.dayTextSelected,
                      ]}
                    >
                      {d.day}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <View style={styles.footer}>
                <Pressable
                  accessibilityRole="button"
                  onPress={handleSelectToday}
                  style={[styles.footerBtn, isWeb && styles.webFooterBtn]}
                >
                  <Text style={styles.footerBtnTextPrimary}>Hôm nay</Text>
                </Pressable>

                <View style={styles.footerRight}>
                  {Boolean(value) ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={handleClear}
                      style={[styles.footerBtn, isWeb && styles.webFooterBtn]}
                    >
                      <Text style={styles.footerBtnTextSecondary}>Xóa</Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setVisible(false)}
                    style={[styles.footerBtn, isWeb && styles.webFooterBtn]}
                  >
                    <Text style={styles.footerBtnTextSecondary}>Đóng</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 6 },
  label: {
    color: '#1A1A1A',
    fontFamily: font.family,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '600',
  },
  input: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderWidth: 1,
    borderColor: '#D4D4D4',
    borderRadius: 8,
    paddingHorizontal: 12,
    backgroundColor: '#FFFFFF',
    outlineWidth: 0,
  },
  compactInput: {
    minHeight: 48,
    height: 48,
    paddingVertical: 8,
  },
  inputDisabled: {
    backgroundColor: '#E5E7EB',
  },
  inputFocused: {
    borderColor: color.primary,
  },
  inputError: {
    borderWidth: 2,
    borderColor: '#991B1B',
  },
  value: {
    flex: 1,
    color: '#1A1A1A',
    fontFamily: font.family,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '400',
  },
  editableValue: {
    minWidth: 0,
    padding: 0,
    outlineWidth: 0,
  },
  calendarButton: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholder: {
    color: '#5C5C5C',
  },
  valueDisabled: {
    color: color.textMuted,
  },
  arrow: {
    color: '#5C5C5C',
    fontFamily: font.family,
    fontSize: 16,
    lineHeight: 24,
  },
  arrowFocused: {
    color: color.primary,
  },
  error: {
    color: '#991B1B',
    fontFamily: font.family,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '500',
  },
  webOverlay: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  mobileOverlay: {
    flex: 1,
    backgroundColor: color.overlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 8,
  },
  overlayTap: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  webDropdown: {
    position: 'absolute',
    zIndex: 9999,
  },
  mobileDropdown: {
    width: '100%',
    maxWidth: 380,
  },
  mobileModalCard: {
    width: '100%',
    maxWidth: 380,
    alignSelf: 'center',
    paddingHorizontal: 8,
  },
  modalCard: {
    width: 280,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D4D4D4',
    padding: 12,
    gap: 8,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 6,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F3F4F6',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  headerTitle: {
    fontFamily: font.family,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '600',
    color: '#1A1A1A',
  },
  navBtn: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 4,
  },
  webNavBtn: { minWidth: 32, minHeight: 36 },
  navBtnText: {
    fontFamily: font.family,
    fontSize: 16,
    fontWeight: '600',
    color: '#1A1A1A',
    lineHeight: 24,
  },
  quickInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  quickInput: {
    flex: 1,
    height: 48,
    borderWidth: 1,
    borderColor: '#D4D4D4',
    borderRadius: 8,
    paddingHorizontal: 10,
    fontFamily: font.family,
    fontSize: 16,
    color: '#1A1A1A',
    backgroundColor: '#FFFFFF',
    outlineWidth: 0,
  },
  webQuickInput: { height: 40 },
  quickApplyBtn: {
    minHeight: 48,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: color.primary,
  },
  webQuickApplyBtn: { minHeight: 40 },
  quickApplyText: {
    fontFamily: font.family,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  weekRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  weekCell: {
    width: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  webWeekCell: { width: '14.2857%' },
  weekText: {
    fontFamily: font.family,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '500',
    color: '#5C5C5C',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 2,
  },
  dayCell: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
  },
  webDayCell: { width: '14.2857%', height: 36 },
  dayCellToday: {
    backgroundColor: '#DBEAFE',
  },
  dayCellSelected: {
    backgroundColor: '#1D4ED8',
  },
  dayText: {
    fontFamily: font.family,
    fontSize: 16,
    lineHeight: 24,
    color: '#1A1A1A',
    fontWeight: '400',
  },
  dayTextOtherMonth: {
    color: '#8A8A8A',
  },
  dayTextToday: {
    color: '#1E40AF',
    fontWeight: '600',
  },
  dayTextSelected: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#D4D4D4',
  },
  footerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  footerBtn: {
    minHeight: 48,
    minWidth: 48,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: 4,
  },
  webFooterBtn: { minHeight: 40, paddingVertical: 8 },
  footerBtnTextPrimary: {
    fontFamily: font.family,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '600',
    color: '#1D4ED8',
  },
  footerBtnTextSecondary: {
    fontFamily: font.family,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '500',
    color: '#5C5C5C',
  },
});
