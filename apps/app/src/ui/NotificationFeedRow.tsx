import { useMemo, useRef, useState, type ComponentProps, type ComponentType, type ReactNode } from 'react';
import {
  Alert,
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { color, font } from './theme';

const ACTION_WIDTH = 92;
const SWIPE_THRESHOLD = ACTION_WIDTH / 2;
const TooltipPressable = Pressable as ComponentType<ComponentProps<typeof Pressable> & { title?: string }>;

interface NotificationFeedRowProps {
  accessibilityLabel: string;
  children: ReactNode;
  mobile: boolean;
  busy: boolean;
  opening: boolean;
  selected: boolean;
  unread: boolean;
  tooltipText: string;
  rowStyle: StyleProp<ViewStyle>;
  openingStyle: StyleProp<ViewStyle>;
  onOpen: () => void;
  onMarkRead: () => Promise<boolean>;
}

export function NotificationFeedRow({
  accessibilityLabel,
  children,
  mobile,
  busy,
  opening,
  selected,
  unread,
  tooltipText,
  rowStyle,
  openingStyle,
  onOpen,
  onMarkRead,
}: NotificationFeedRowProps) {
  const [hovered, setHovered] = useState(false);
  const [marking, setMarking] = useState(false);
  const [swipedOpen, setSwipedOpen] = useState(false);
  const offset = useRef(new Animated.Value(0)).current;
  const offsetValue = useRef(0);
  const gestureStart = useRef(0);
  const longPressed = useRef(false);

  const animateTo = (value: number) => {
    offsetValue.current = value;
    setSwipedOpen(value < 0);
    Animated.spring(offset, { toValue: value, useNativeDriver: true, speed: 24, bounciness: 0 }).start();
  };

  const handleMarkRead = async () => {
    if (!unread || marking) return;
    setMarking(true);
    try {
      if (await onMarkRead()) animateTo(0);
    } finally {
      setMarking(false);
    }
  };

  const handleOpen = () => {
    if (longPressed.current) {
      longPressed.current = false;
      return;
    }
    onOpen();
  };

  const panResponder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) => mobile && unread
      && Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.2,
    onPanResponderGrant: () => {
      gestureStart.current = offsetValue.current;
      offset.stopAnimation();
    },
    onPanResponderMove: (_event, gesture) => {
      const next = Math.min(0, Math.max(-ACTION_WIDTH, gestureStart.current + gesture.dx));
      offset.setValue(next);
    },
    onPanResponderRelease: (_event, gesture) => {
      const next = gestureStart.current + gesture.dx;
      animateTo(next <= -SWIPE_THRESHOLD ? -ACTION_WIDTH : 0);
    },
    onPanResponderTerminate: () => animateTo(offsetValue.current <= -SWIPE_THRESHOLD ? -ACTION_WIDTH : 0),
  }), [mobile, unread, offset]);

  const showWebAction = unread && !mobile && hovered;
  const markAction = unread ? (
    <TooltipPressable
      accessibilityRole="button"
      accessibilityLabel="Đánh dấu đã đọc"
      accessibilityHint="Chỉ đánh dấu thông báo đã đọc, không mở nội dung"
      accessibilityState={{ disabled: marking || busy, busy: marking }}
      disabled={marking || busy}
      onPress={() => void handleMarkRead()}
      pointerEvents={mobile ? (swipedOpen ? 'auto' : 'none') : (showWebAction ? 'auto' : 'none')}
      style={[styles.markAction, mobile ? styles.mobileAction : styles.webAction, showWebAction && styles.webActionVisible]}
      // React Native Web uses title as the hover tooltip for this action.
      title="Đánh dấu đã đọc"
    >
      <Text style={[styles.actionText, mobile && styles.mobileActionText]}>{mobile ? 'Đã đọc' : '✓'}</Text>
    </TooltipPressable>
  ) : null;

  return (
    <View
      style={styles.frame}
      onPointerEnter={!mobile ? () => setHovered(true) : undefined}
      onPointerLeave={!mobile ? () => setHovered(false) : undefined}
      {...(mobile && unread ? panResponder.panHandlers : {})}
    >
      {mobile ? markAction : null}
      <Animated.View
        style={[rowStyle, opening && openingStyle, mobile && styles.mobileForeground, { transform: [{ translateX: offset }] }]}
      >
        <TooltipPressable
          accessibilityRole="button"
          accessibilityState={{ disabled: busy || marking, selected }}
          accessibilityLabel={accessibilityLabel}
          title={mobile ? undefined : tooltipText}
          disabled={busy || marking}
          onLongPress={mobile ? () => {
            longPressed.current = true;
            Alert.alert(
              'Thời điểm thông báo',
              unread ? `${tooltipText}\n\nBạn muốn đánh dấu thông báo này đã đọc?` : tooltipText,
              unread
                ? [
                  { text: 'Đánh dấu đã đọc', onPress: () => void handleMarkRead() },
                  { text: 'Đóng', style: 'cancel' },
                ]
                : [{ text: 'Đóng', style: 'cancel' }],
            );
          } : undefined}
          onPress={handleOpen}
          style={[styles.openButton, mobile && unread && styles.mobileUnreadOpenButton]}
        >
          {children}
        </TooltipPressable>
      </Animated.View>
      {!mobile ? markAction : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { position: 'relative', overflow: 'hidden' },
  openButton: { minWidth: 0 },
  mobileUnreadOpenButton: { backgroundColor: color.bg },
  markAction: { position: 'absolute', top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  mobileForeground: { zIndex: 1 },
  mobileAction: { right: 0, width: ACTION_WIDTH, borderTopRightRadius: 12, borderBottomRightRadius: 12, backgroundColor: color.primary },
  webAction: { right: 2, width: 32, opacity: 0, backgroundColor: color.primaryLight },
  webActionVisible: { opacity: 1 },
  actionText: { color: color.primary, fontFamily: font.family, fontSize: 20, lineHeight: 24, fontWeight: '700' },
  mobileActionText: { color: color.bg, fontSize: 14, lineHeight: 20 },
});
