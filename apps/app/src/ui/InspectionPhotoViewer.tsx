import { useEffect, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { fmtDateTime } from '../format';
import { AuthImage } from './AuthImage';
import { Button } from './Button';
import { clampPhotoIndex } from './photo-navigation';
import { color, font } from './theme';

/** Một ảnh kiểm kèm nội dung tiêu chí và mô tả lỗi để hiện trong hộp xem ảnh. */
export interface InspectionPhotoEntry {
  fileKey: string;
  url: string;
  takenAt: string;
  /** Nội dung tiêu chí gắn với ảnh; null là ảnh kiểm chung. */
  criterion: string | null;
  /** Mô tả lỗi của tiêu chí gắn với ảnh; null khi tiêu chí Đạt hoặc ảnh chung không có nhận xét. */
  defect: string | null;
}

interface InspectionPhotoViewerProps {
  visible: boolean;
  /** Tiêu đề hộp, ví dụ `Ảnh kiểm · CV-001`. */
  title: string;
  photos: readonly InspectionPhotoEntry[];
  /** Ảnh mở đầu tiên khi bấm từ một ảnh nhỏ. */
  initialIndex?: number;
  /** Người chụp: QC của lần kiểm. */
  inspectorName: string;
  token: string | null;
  channel?: 'WEB' | 'MOBILE';
  /** Đang tải dữ liệu ảnh của lần kiểm. */
  loading?: boolean;
  /** Lỗi khi đọc dữ liệu ảnh của lần kiểm. */
  errorMessage?: string | null;
  onClose(): void;
}

/**
 * Hộp xem ảnh kiểm cỡ lớn: ảnh, nội dung tiêu chí, mô tả lỗi, người chụp, ngày chụp.
 * Có thể chuyển ảnh bằng mũi tên hoặc vuốt ngang.
 */
export function InspectionPhotoViewer({
  visible, title, photos, initialIndex = 0, inspectorName, token, channel = 'MOBILE', loading = false, errorMessage = null, onClose,
}: InspectionPhotoViewerProps) {
  const { width } = useWindowDimensions();
  const scrollRef = useRef<ScrollView>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [failed, setFailed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!visible) return;
    const next = clampPhotoIndex(initialIndex, photos.length);
    setActiveIndex(next);
    setFailed({});
    const frame = requestAnimationFrame(() => scrollRef.current?.scrollTo({ x: next * width, animated: false }));
    return () => cancelAnimationFrame(frame);
  }, [visible, initialIndex, photos.length, width]);

  const active = photos[activeIndex] ?? null;

  function handleScroll(event: NativeSyntheticEvent<NativeScrollEvent>): void {
    if (width <= 0) return;
    const next = Math.round(event.nativeEvent.contentOffset.x / width);
    setActiveIndex(clampPhotoIndex(next, photos.length));
  }

  function navigateToPhoto(index: number): void {
    const next = clampPhotoIndex(index, photos.length);
    setActiveIndex(next);
    scrollRef.current?.scrollTo({ x: next * width, animated: true });
  }

  return <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
    <View style={styles.page}>
      <View style={styles.header}>
        <Text numberOfLines={1} style={styles.headerTitle}>{title}</Text>
      </View>
      {photos.length === 0 ? <Text accessibilityRole="alert" style={styles.state}>
        {loading ? 'Đang tải ảnh kiểm…' : errorMessage ?? 'Lần kiểm này không có ảnh kiểm.'}
      </Text> : <>
        <View style={styles.imageStage}>
          <ScrollView
            ref={scrollRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            // Web (react-native-web) không phát onMomentumScrollEnd nên phải nghe cả onScroll;
            // handleScroll tự làm tròn theo bề rộng nên gọi nhiều lần vẫn cho cùng kết quả.
            onScroll={handleScroll}
            scrollEventThrottle={16}
            onMomentumScrollEnd={handleScroll}
            style={styles.scroller}
          >
            {photos.map((photo, index) => <View key={`${photo.fileKey}-${index}`} style={[styles.slot, { width }]}>
              {failed[photo.fileKey] ? <Text style={styles.fallback}>Không tải được ảnh kiểm.</Text> : <AuthImage
                accessibilityLabel={`Ảnh kiểm ${index + 1} trên ${photos.length}`}
                path={photo.url}
                token={token}
                channel={channel}
                resizeMode="contain"
                onError={() => setFailed((current) => ({ ...current, [photo.fileKey]: true }))}
                style={styles.image}
              />}
            </View>)}
          </ScrollView>
          {photos.length > 1 ? <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Ảnh trước"
              accessibilityState={{ disabled: activeIndex === 0 }}
              disabled={activeIndex === 0}
              onPress={() => navigateToPhoto(activeIndex - 1)}
              style={[styles.arrowButton, styles.previousButton, activeIndex === 0 && styles.arrowDisabled]}
            >
              <Text style={styles.arrowText}>‹</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Ảnh sau"
              accessibilityState={{ disabled: activeIndex >= photos.length - 1 }}
              disabled={activeIndex >= photos.length - 1}
              onPress={() => navigateToPhoto(activeIndex + 1)}
              style={[styles.arrowButton, styles.nextButton, activeIndex >= photos.length - 1 && styles.arrowDisabled]}
            >
              <Text style={styles.arrowText}>›</Text>
            </Pressable>
          </> : null}
        </View>
        <View style={styles.info}>
          <Text style={styles.criterion}>{active?.criterion ?? 'Ảnh kiểm chung'}</Text>
          <Text style={styles.defectLabel}>Mô tả lỗi</Text>
          <Text style={styles.defect}>{active?.defect ?? 'Chưa có mô tả lỗi.'}</Text>
          <Text style={styles.meta}>{`Người chụp: ${inspectorName} · QC`}</Text>
          <Text style={styles.meta}>{`Ngày chụp: ${active ? fmtDateTime(active.takenAt) : 'Chưa có'}`}</Text>
          {photos.length > 1 ? <Text style={styles.meta}>{`Ảnh ${activeIndex + 1}/${photos.length} · dùng mũi tên hoặc vuốt ngang để chuyển ảnh`}</Text> : null}
        </View>
      </>}
      <View style={styles.footer}>
        <Button kind="secondary" label="Đóng" onPress={onClose} />
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.bgMuted },
  header: { minHeight: 56, justifyContent: 'center', paddingHorizontal: 16, backgroundColor: color.bg, borderBottomWidth: 1, borderColor: color.border },
  headerTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  imageStage: { position: 'relative', alignSelf: 'stretch', maxHeight: '55%' },
  scroller: { flexGrow: 0, maxHeight: '100%' },
  slot: { alignItems: 'center', justifyContent: 'center', padding: 12 },
  image: { width: '100%', aspectRatio: 4 / 3, borderRadius: 8, backgroundColor: '#111827' },
  fallback: { width: '100%', aspectRatio: 4 / 3, borderRadius: 8, color: color.textMuted, backgroundColor: color.bg, textAlign: 'center', textAlignVertical: 'center', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  arrowButton: { position: 'absolute', top: '50%', width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: 'rgba(17, 24, 39, 0.76)', zIndex: 2, transform: [{ translateY: -24 }] },
  previousButton: { left: 20 },
  nextButton: { right: 20 },
  arrowDisabled: { opacity: 0.4 },
  arrowText: { color: '#FFFFFF', fontFamily: font.family, fontSize: 34, lineHeight: 40, fontWeight: '700' },
  info: { flex: 1, gap: 6, padding: 16 },
  criterion: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  defectLabel: { color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  defect: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  meta: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  footer: { padding: 16, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  state: { padding: 24, color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
});
