import { useEffect, useRef, useState } from 'react';
import { useStore } from '../editor/useStore';
import { Modal } from './Modal';
import { Icon } from './Icon';
import { SceneModel } from '../core/model';
import type { RegionRect } from '../core/types';
import {
  renderRegion,
  canvasToPngBlob,
  blobToCanvas,
  compareCanvasesCellByCell,
  type CellCompareResult,
} from '../render/tileDraw';

interface VerifyState {
  ok: boolean;
  result: CellCompareResult;
  pngBytes: number;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function ExportDialog() {
  const store = useStore();
  const bounds = store.model?.contentBounds();
  const initial: RegionRect = bounds
    ? { x: bounds.minX, y: bounds.minY, w: bounds.maxX - bounds.minX + 1, h: bounds.maxY - bounds.minY + 1 }
    : { x: 0, y: 0, w: 16, h: 16 };

  const [rect, setRect] = useState<RegionRect>(initial);
  const [scale, setScale] = useState(1);
  const [busy, setBusy] = useState(false);
  const [verify, setVerify] = useState<VerifyState | null>(null);
  const previewRef = useRef<HTMLCanvasElement | null>(null);

  const rectValid = SceneModel.normalizeRect(rect) !== null && rect.w <= 4096 && rect.h <= 4096;
  const tilePx = (store.atlas?.info.tileSize ?? 32) * scale;

  // 区域预览：与导出走同一个 renderRegion（同源同参数），隐藏图层不绘制。
  // 动画按当前全局拍 t 求帧；暂停时可拖跳到指定拍预览。
  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas || !store.model || !store.atlas || !rectValid) return;
    try {
      renderRegion(canvas, store.model.data, store.atlas, rect, scale, true, store.tick);
    } catch (e) {
      // 预览失败时保留旧画面并提示。
      console.error(e);
    }
    setVerify(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rect.x, rect.y, rect.w, rect.h, scale, store.tick]);

  const setField = (k: keyof RegionRect, raw: string) => {
    const v = Number(raw);
    setRect((r) => ({ ...r, [k]: v }));
  };

  const useBounds = () => {
    const b = store.model?.contentBounds();
    if (b) setRect({ x: b.minX, y: b.minY, w: b.maxX - b.minX + 1, h: b.maxY - b.minY + 1 });
  };

  const useSelection = () => {
    const sel = store.selected;
    if (sel) setRect({ x: sel.x, y: sel.y, w: 1, h: 1 });
    else store.showToast('尚未在检查器中选择格', 'error');
  };

  /** 生成 PNG、下载，并把 PNG 解码回像素与预览逐格核对。 */
  const doExport = async () => {
    if (!rectValid || !store.model || !store.atlas) {
      store.showToast('导出矩形无效（宽高需为正整数，且 ≤4096）', 'error');
      return;
    }
    setBusy(true);
    try {
      const off = document.createElement('canvas');
      const result = renderRegion(off, store.model.data, store.atlas, rect, scale, true, store.tick);
      const blob = await canvasToPngBlob(off);
      const filename = `scene_t${store.tick}_x${rect.x}_y${rect.y}_${rect.w}x${rect.h}_${scale}x.png`;
      downloadBlob(blob, filename);

      // 回读实际导出的 PNG 文件，与对话框预览逐格比对。
      const pngCanvas = await blobToCanvas(blob);
      const preview = previewRef.current;
      let compare: CellCompareResult;
      if (preview && preview.width === pngCanvas.width && preview.height === pngCanvas.height) {
        compare = compareCanvasesCellByCell(preview, pngCanvas, rect, result.tilePx);
      } else {
        // 尺寸不一致时（理论上不会），用导出画布自身再渲染一次对照。
        const re = document.createElement('canvas');
        renderRegion(re, store.model.data, store.atlas, rect, scale, true, store.tick);
        compare = compareCanvasesCellByCell(re, pngCanvas, rect, result.tilePx);
      }
      setVerify({ ok: compare.identical, result: compare, pngBytes: blob.size });
      if (compare.identical) {
        store.showToast(`PNG 已导出并逐格核对通过：${compare.matched}/${compare.totalCells} 格一致`, 'ok');
      } else {
        store.showToast(`PNG 核对发现 ${compare.mismatches.length} 个格不一致`, 'error');
      }
    } catch (e) {
      store.showToast(`导出失败: ${(e as Error).message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="导出 PNG（指定格矩形 · 与预览逐格核对）"
      onClose={() => store.setModal(null)}
      wide
      footer={
        <>
          <span style={{ marginRight: 'auto', fontSize: 11.5, color: 'var(--text-faint)' }}>
            输出尺寸 {rectValid ? `${rect.w * tilePx}×${rect.h * tilePx}px` : '—'} · 仅导出可见图层
          </span>
          <button className="btn" onClick={() => store.setModal(null)}>关闭</button>
          <button className="btn primary" disabled={!rectValid || busy} onClick={() => void doExport()}>
            <Icon name="png" /> {busy ? '正在导出…' : '导出 PNG 并核对'}
          </button>
        </>
      }
    >
      <div className="export-layout">
        <div>
          <div className="export-preview">
            <canvas ref={previewRef} />
          </div>
          {verify && (
            <div className={`verify-box ${verify.ok ? 'pass' : 'fail'}`}>
              <div className="v-title">
                <Icon name={verify.ok ? 'check' : 'close'} />
                {verify.ok
                  ? `逐格核对通过：${verify.result.matched}/${verify.result.totalCells} 格像素完全一致`
                  : `核对失败：${verify.result.matched}/${verify.result.totalCells} 格一致，${verify.result.mismatches.length} 格不同`}
              </div>
              <div style={{ color: 'var(--text-dim)' }}>
                已回读导出的 PNG 文件（{fmtBytes(verify.pngBytes)}）与预览画布按 {tilePx}px/格分块哈希比对；
                隐藏图层「{store.model?.data.layers.filter((l) => !l.visible).map((l) => l.name).join('、') || '无'}」未参与渲染。
              </div>
              {!verify.ok && (
                <div className="verify-list">
                  {verify.result.mismatches.slice(0, 20).map((m, i) => (
                    <div key={i}>格 ({m.cellX},{m.cellY}): 预览 {m.hashA} vs PNG {m.hashB}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div>
          <div className="form-row">
            <label>起点 X</label>
            <input className="num-input" type="number" value={rect.x} onChange={(e) => setField('x', e.target.value)} />
            <label>起点 Y</label>
            <input className="num-input" type="number" value={rect.y} onChange={(e) => setField('y', e.target.value)} />
          </div>
          <div className="form-row">
            <label>宽度(格)</label>
            <input className="num-input" type="number" min={1} value={rect.w} onChange={(e) => setField('w', e.target.value)} />
            <label>高度(格)</label>
            <input className="num-input" type="number" min={1} value={rect.h} onChange={(e) => setField('h', e.target.value)} />
          </div>
          <div className="form-row">
            <label>导出倍率</label>
            <div className="seg">
              {[1, 2, 4].map((k) => (
                <button key={k} className={scale === k ? 'active' : ''} onClick={() => setScale(k)}>
                  {k}×
                </button>
              ))}
            </div>
          </div>
          <div className="form-row" style={{ gap: 6 }}>
            <button className="btn" onClick={useBounds}>取全部内容范围</button>
            <button className="btn" onClick={useSelection}>取选中格</button>
          </div>

          <div className="verify-box" style={{ background: 'rgba(0,0,0,.2)', marginTop: 12 }}>
            <div className="v-title" style={{ color: 'var(--text-dim)' }}>导出规则</div>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18, color: 'var(--text-dim)', fontSize: 11.5, lineHeight: 1.7 }}>
              <li>矩形含起点格，宽高为正整数，坐标可为负数。</li>
              <li>按图层数组顺序自底向上合成，应用显隐与不透明度。</li>
              <li>每格按当前映射与同层同类四邻掩码取真实图集索引。</li>
              <li>PNG 为无损编码；核对按格块像素哈希逐格比较。</li>
            </ul>
          </div>
          {!rectValid && (
            <div className="verify-box fail" style={{ marginTop: 10 }}>
              矩形无效：宽高必须是 1..4096 的整数。
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

function fmtBytes(n: number): string {
  if (n > 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB`;
  if (n > 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}
