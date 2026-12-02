import { useEffect, useRef } from 'react';
import { useStore } from '../editor/useStore';
import { visibleCellRange, chunkCoord, CHUNK_SIZE, cellScreenRect } from '../core/coords';
import { brushFootprint } from '../core/ops';

/**
 * 画布舞台：
 *  - 单个 <canvas> + ResizeObserver + 常驻 rAF；
 *  - 每帧先画背景网格/分块线，再由 EditorStore 驱动 ChunkRenderer/直绘，最后画交互叠加；
 *  - 指针事件全部走 store（坐标已在 store 内做逆变换 + floor）；
 *  - wheel 以非被动监听注册，以便 Ctrl/普通滚轮都能缩放且阻止页面滚动。
 */
export function CanvasStage() {
  const store = useStore();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = { w: 0, h: 0, dpr: 1 };
    let raf = 0;
    let frames = 0;
    let fpsWindowStart = performance.now();
    let fps = 60;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      size.w = Math.max(1, rect.width);
      size.h = Math.max(1, rect.height);
      size.dpr = dpr;
      canvas.width = Math.round(size.w * dpr);
      canvas.height = Math.round(size.h * dpr);
      canvas.style.width = `${size.w}px`;
      canvas.style.height = `${size.h}px`;
      store.setViewSize(size.w, size.h);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();
    // 初次挂载后若 store 已有视图，按真实尺寸再 fit 一次（初始化时尺寸可能是兜底值）。
    if (store.ready && store.model) store.fitView();

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      store.onWheel(e);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });

    const drawBackdrop = () => {
      const { w, h } = size;
      const view = store.view;
      ctx.fillStyle = '#171a23';
      ctx.fillRect(0, 0, w, h);

      const range = visibleCellRange(w, h, view);
      // 普通格线。
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx.beginPath();
      for (let x = range.minX; x <= range.maxX + 1; x++) {
        const sx = x * view.scale + view.offsetX;
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, h);
      }
      for (let y = range.minY; y <= range.maxY + 1; y++) {
        const sy = y * view.scale + view.offsetY;
        ctx.moveTo(0, sy);
        ctx.lineTo(w, sy);
      }
      ctx.stroke();

      // 16 格分块边界（淡蓝），直观显示块组织。
      ctx.strokeStyle = 'rgba(110,165,255,0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const cx0 = chunkCoord(range.minX);
      const cx1 = chunkCoord(range.maxX);
      const cy0 = chunkCoord(range.minY);
      const cy1 = chunkCoord(range.maxY);
      for (let cx = cx0; cx <= cx1 + 1; cx++) {
        const sx = cx * CHUNK_SIZE * view.scale + view.offsetX;
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, h);
      }
      for (let cy = cy0; cy <= cy1 + 1; cy++) {
        const sy = cy * CHUNK_SIZE * view.scale + view.offsetY;
        ctx.moveTo(0, sy);
        ctx.lineTo(w, sy);
      }
      ctx.stroke();
    };

    const drawOverlays = () => {
      const view = store.view;
      const terrainColor = (id: string | null): string =>
        store.model?.data.terrains.find((t) => t.id === id)?.color ?? '#888';

      // 悬停 / 笔刷足迹。
      if (store.hover && !store.modal) {
        const h = store.hover;
        if (store.tool === 'brush' || store.tool === 'erase') {
          const radius = store.brushRadius;
          const color = store.tool === 'erase' ? '#ef6a6a' : terrainColor(store.activeTerrainId);
          for (const p of brushFootprint(h.x, h.y, radius)) {
            const r = cellScreenRect(p.x, p.y, view);
            ctx.fillStyle = hexAlpha(color, store.tool === 'erase' ? 0.22 : 0.28);
            ctx.fillRect(r.left, r.top, r.size, r.size);
            ctx.strokeStyle = store.tool === 'erase' ? 'rgba(239,106,106,0.9)' : 'rgba(255,255,255,0.75)';
            ctx.lineWidth = 1;
            ctx.strokeRect(r.left + 0.5, r.top + 0.5, r.size - 1, r.size - 1);
          }
        } else if (store.tool === 'rect' && !store.rectDraft) {
          const r = cellScreenRect(h.x, h.y, view);
          ctx.strokeStyle = 'rgba(255,255,255,0.55)';
          ctx.lineWidth = 1;
          ctx.strokeRect(r.left + 0.5, r.top + 0.5, r.size - 1, r.size - 1);
        } else if (store.tool === 'inspect' || store.tool === 'pick') {
          const r = cellScreenRect(h.x, h.y, view);
          ctx.strokeStyle = store.tool === 'pick' ? 'rgba(245,166,35,0.9)' : 'rgba(255,255,255,0.6)';
          ctx.lineWidth = 1.2;
          ctx.strokeRect(r.left + 0.5, r.top + 0.5, r.size - 1, r.size - 1);
        }
      }

      // 矩形拖拽草稿。
      if (store.rectDraft) {
        const d = store.rectDraft;
        const x0 = Math.min(d.x0, d.x1);
        const x1 = Math.max(d.x0, d.x1);
        const y0 = Math.min(d.y0, d.y1);
        const y1 = Math.max(d.y0, d.y1);
        const a = cellScreenRect(x0, y0, view);
        const b = cellScreenRect(x1, y1, view);
        const left = a.left;
        const top = a.top;
        const right = b.left + b.size;
        const bottom = b.top + b.size;
        const erasing = store.tool === 'erase';
        ctx.fillStyle = erasing ? 'rgba(239,106,106,0.18)' : hexAlpha(terrainColor(store.activeTerrainId), 0.22);
        ctx.fillRect(left, top, right - left, bottom - top);
        ctx.strokeStyle = erasing ? '#ef6a6a' : '#ffd98a';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(left + 0.5, top + 0.5, right - left - 1, bottom - top - 1);
        ctx.setLineDash([]);
      }

      // 选中格 + 四邻掩码提示。
      const sel = store.selected;
      if (sel) {
        const r = cellScreenRect(sel.x, sel.y, view);
        ctx.strokeStyle = '#f5a623';
        ctx.lineWidth = 2;
        ctx.strokeRect(r.left + 1, r.top + 1, r.size - 2, r.size - 2);

        const info = store.inspectSelected();
        if (info && info.mask !== null) {
          const dirs = [
            { bit: 1, dx: 0, dy: -1 },
            { bit: 2, dx: 1, dy: 0 },
            { bit: 4, dx: 0, dy: 1 },
            { bit: 8, dx: -1, dy: 0 },
          ];
          for (const d of dirs) {
            const nr = cellScreenRect(sel.x + d.dx, sel.y + d.dy, view);
            const on = (info.mask & d.bit) !== 0;
            ctx.fillStyle = on ? 'rgba(76,195,138,0.28)' : 'rgba(239,106,106,0.14)';
            ctx.fillRect(nr.left + 2, nr.top + 2, nr.size - 4, nr.size - 4);
            ctx.strokeStyle = on ? 'rgba(76,195,138,0.9)' : 'rgba(239,106,106,0.55)';
            ctx.lineWidth = 1;
            ctx.strokeRect(nr.left + 2.5, nr.top + 2.5, nr.size - 5, nr.size - 5);
          }
        }
      }
    };

    const loop = (t: number) => {
      const { w, h, dpr } = size;
      if (w > 0 && h > 0) {
        // 由墙钟推进全局整数拍（暂停时不推进）；渲染始终按 tick 求帧，不按绘制次数推进。
        store.advanceClock(t);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.imageSmoothingEnabled = false;
        drawBackdrop();
        store.renderFrame(ctx, w, h);
        drawOverlays();
      }
      frames += 1;
      if (t - fpsWindowStart >= 500) {
        fps = Math.round((frames * 1000) / (t - fpsWindowStart));
        frames = 0;
        fpsWindowStart = t;
        store.frameTick(t, fps);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [store]);

  const cursorClass = store.panning ? 'panning' : '';
  return (
    <div className="stage-wrap" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        className={`stage-canvas tool-${store.tool} ${cursorClass}`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          store.pointerDown(e.nativeEvent, e.currentTarget.getBoundingClientRect());
        }}
        onPointerMove={(e) => store.pointerMove(e.nativeEvent, e.currentTarget.getBoundingClientRect())}
        onPointerUp={(e) => store.pointerUp(e.nativeEvent)}
        onPointerCancel={(e) => store.pointerCancel(e.nativeEvent)}
        onContextMenu={(e) => e.preventDefault()}
      />
      <div className="hint-bar">
        左键绘制 · 右键/中键/空格+拖拽平移 · 滚轮以光标为锚缩放 ·
        负坐标格正常落格；切换「检查」点击任意格查看掩码与真实图集索引
      </div>
      <div className="stage-hud">
        <span className="hud-chip">
          坐标 {store.hover ? `${store.hover.x}, ${store.hover.y}` : '—'}
        </span>
        <span className="hud-chip">缩放 {Math.round(store.view.scale)}px/格</span>
        <span className="hud-chip">{store.renderMode === 'chunks' ? '分块缓存' : '逐格直绘'}</span>
        <span className="hud-chip anim" title="全局整数拍 t（动画按 t+相位 求帧）">
          拍 t={store.tick}{store.playing ? '' : ' · 已暂停'}
        </span>
        <button className="hud-btn" title={store.playing ? '暂停 (P)' : '播放 (P)'} onClick={() => store.togglePlaying()}>
          {store.playing ? '⏸' : '▶'}
        </button>
        <button className="hud-btn" title="后退一拍 (,) " onClick={() => store.stepTicks(-1)}>◀|</button>
        <button className="hud-btn" title="前进一拍 (.)" onClick={() => store.stepTicks(1)}>|▶</button>
        <button className="hud-btn" title="打开动画面板" onClick={() => store.setModal('animation')}>动画</button>
      </div>
      <div className="stage-badge">正交瓦片 · 16 掩码自动接头</div>
    </div>
  );
}

/** #rrggbb + alpha -> rgba()。 */
function hexAlpha(hex: string, alpha: number): string {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = Number.parseInt(h, 16);
  if (!Number.isFinite(n)) return `rgba(255,255,255,${alpha})`;
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}
