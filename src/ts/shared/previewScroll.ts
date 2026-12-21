export const previewResizeMs = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--inbox-reborn-preview-resize')) || 0;

export const scrollDelta = (
  { top, bottom }: { top: number; bottom: number },
  { visibleTop, visibleBottom }: { visibleTop: number; visibleBottom: number },
  headerTop: number
) => {
  let delta = 0;
  if (bottom - top > visibleBottom - visibleTop || top < visibleTop) {
    delta = top - visibleTop;
  } else if (bottom > visibleBottom) {
    delta = bottom - visibleBottom;
  }
  const headerRoom = headerTop - visibleTop;
  if (delta > 0 && headerRoom < delta) {
    delta = Math.max(0, headerRoom);
  }
  return delta;
};
