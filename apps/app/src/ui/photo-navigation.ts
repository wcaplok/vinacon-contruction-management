export function clampPhotoIndex(index: number, photoCount: number): number {
  if (photoCount <= 0 || !Number.isFinite(index)) return 0;
  return Math.max(0, Math.min(photoCount - 1, Math.round(index)));
}
