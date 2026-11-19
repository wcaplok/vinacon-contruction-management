import { useEffect, useState } from 'react';
import { Image, Platform, type ImageStyle, type StyleProp } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { getApiUrl } from '../api/client';

interface AuthImageProps {
  /** Đường dẫn ảnh do API trả về, ví dụ `/photos/inspections/2026/11/abc.jpg`. */
  path: string;
  token: string | null;
  style: StyleProp<ImageStyle>;
  channel?: 'WEB' | 'MOBILE';
  resizeMode?: 'cover' | 'contain';
  accessibilityLabel?: string;
  onError?(): void;
}

/**
 * Hiển thị ảnh cần xác thực. Thẻ ảnh không gửi được header Authorization (Web) và Image của
 * React Native không ổn định với header trên Android, nên tải trước rồi hiển thị bản cục bộ:
 * Web dùng fetch + blob; điện thoại dùng expo-file-system lưu vào thư mục cache.
 */
export function AuthImage({
  path, token, style, channel = 'MOBILE', resizeMode = 'cover', accessibilityLabel, onError,
}: AuthImageProps) {
  const [uri, setUri] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    const controller = new AbortController();
    const headers = { Authorization: token ? `Bearer ${token}` : '', 'X-Channel': channel };
    setUri(null);

    async function load(): Promise<void> {
      try {
        if (Platform.OS === 'web') {
          const response = await fetch(getApiUrl(path), { headers, signal: controller.signal });
          if (!response.ok) throw new Error('Không tải được ảnh');
          objectUrl = URL.createObjectURL(await response.blob());
          if (!cancelled) setUri(objectUrl);
          return;
        }
        // Tên tệp cache phải giữ cả đường dẫn: hai ảnh khác thư mục có thể trùng tên tệp, lấy
        // basename là ảnh này ghi đè ảnh kia và hộp xem ảnh hiện sai ảnh.
        const name = path.split('/').filter(Boolean).map((segment) => segment.replace(/[^A-Za-z0-9._-]/g, '_')).join('-');
        const target = new File(Paths.cache, `photo-${name}`);
        if (!target.exists) {
          await File.downloadFileAsync(getApiUrl(path), target, { headers, idempotent: true });
        }
        if (!cancelled) setUri(target.uri);
      } catch {
        if (!cancelled) onError?.();
      }
    }
    void load();
    return () => {
      cancelled = true;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // onError là hàm tạo mới mỗi lần vẽ; chỉ tải lại khi đường dẫn, token hoặc kênh đổi.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, token, channel]);

  if (!uri) return <Image accessibilityLabel={accessibilityLabel} style={style} />;
  return <Image accessibilityLabel={accessibilityLabel} source={{ uri }} resizeMode={resizeMode} style={style} onError={onError} />;
}
