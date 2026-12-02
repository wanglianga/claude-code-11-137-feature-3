import { useEffect, useRef } from 'react';
import { useStore } from '../editor/useStore';

/**
 * 把图集里的某个贴片索引绘制到小 canvas（用于地形 chip、映射槽、检查器）。
 * 直接从当前 AtlasSource（内置 canvas 或重开后的 Image）按源像素裁剪缩放，
 * 映射/图集变化导致 store version 变化时重绘。
 */
export function TileThumb({
  index,
  size = 40,
  className,
  crisp = true,
  fill = false,
}: {
  index: number;
  size?: number;
  className?: string;
  crisp?: boolean;
  /** 以 CSS 100% 填充父容器（ backing store 仍按 size 绘制，由 CSS 缩放）。 */
  fill?: boolean;
}) {
  const store = useStore();
  const ref = useRef<HTMLCanvasElement | null>(null);
  const atlas = store.atlas;
  const version = store.version;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !atlas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = !crisp;
    ctx.clearRect(0, 0, size, size);
    const { cols, tileSize } = atlas.info;
    const col = index % cols;
    const row = Math.floor(index / cols);
    ctx.drawImage(
      atlas.image,
      col * tileSize,
      row * tileSize,
      tileSize,
      tileSize,
      0,
      0,
      size,
      size,
    );
  }, [atlas, index, size, crisp, version]);

  return (
    <canvas
      ref={ref}
      className={className}
      style={
        fill
          ? { width: '100%', height: '100%', imageRendering: crisp ? 'pixelated' : 'auto' }
          : { width: size, height: size, imageRendering: crisp ? 'pixelated' : 'auto' }
      }
    />
  );
}
