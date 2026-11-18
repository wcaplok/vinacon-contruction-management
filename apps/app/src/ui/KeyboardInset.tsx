import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Platform, View, type StyleProp, type ViewStyle } from 'react-native';

/**
 * Chừa chỗ cho bàn phím trên Android để ô nhập ở cuối màn hình không bị che.
 * Chỉ cộng phần bàn phím thực sự đè lên ứng dụng (đo theo toạ độ cửa sổ), nên không bị
 * cộng đôi khi hệ thống đã tự co cửa sổ lại. iOS và Web không dùng.
 */
export function KeyboardInset({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const ref = useRef<View>(null);
  const [inset, setInset] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', (event) => {
      const keyboardTop = event.endCoordinates.screenY;
      ref.current?.measureInWindow((_x, y, _width, height) => {
        // Padding nằm bên trong khung nên không đổi đáy khung: phần chồng lên = đáy khung - đỉnh bàn phím.
        setInset(Math.max(0, Math.round(y + height - keyboardTop)));
      });
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setInset(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  return <View ref={ref} style={[{ flex: 1 }, style, inset > 0 && { paddingBottom: inset }]}>{children}</View>;
}
