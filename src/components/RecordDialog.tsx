import { useEffect, useRef, useState } from 'react';
import { useStore } from '../editor/useStore';
import { Modal } from './Modal';
import { Icon } from './Icon';
import { SceneModel } from '../core/model';
import type { RegionRect } from '../core/types';
import {
  renderRegion,
  blobToCanvas,
  compareCanvasesCellByCell,
  type CellCompareResult,
} from '../render/tileDraw';

/** 把 Blob 直接下载为文件。 */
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

/**
 * 有限区间录制：
 *  - 用户指定整数拍范围 [start, start+count)，逐拍按 renderRegion(…, tick) 渲染 PNG；
 *  - 每帧同时生成同拍预览，录制后把 PNG 解码回像素与同拍预览逐格核对；
 *  - 导出每帧 PNG 与一份「拍号清单」(manifest JSON，含帧定义与拍号)。
 */
export function RecordDialog() {
  const store = useStore();
  const bounds = store.model?.contentBounds();
  const initial: RegionRect = bounds
    ? { x: bounds.minX, y: bounds.minY, w: bounds.maxX - bounds.minX + 1, h: bounds.maxY - bounds.minY + 1 }
    : { x: 0, y: 0, w: 16, h: 16 };

  const [rect, setRect] = useState<RegionRect>(initial);
  const [scale, setScale] = useState(1);
  const [startTick, setStartTick] = useState(0);
  const [count, setCount] = useState(8);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [verify, setVerify] = useState<{ ok: boolean; compare: CellCompareResult; tick: number } | null>(null);
  const previewRef = useRef<HTMLCanvasElement | null>(null);

  const rectValid = SceneModel.normalizeRect(rect) !== null && rect.w <= 2048 && rect.h <= 2048;
  const countValid = Number.isInteger(count) && count > 0 && count <= 600;
  const tilePx = (store.atlas?.info.tileSize ?? 32) * scale;

  // 预览当前拍（与录制共用 renderRegion(…, tick)）。
  const previewAt = (tick: number) => {
    const canvas = previewRef.current;
    if (!canvas || !store.model || !store.atlas || !rectValid) return;
    renderRegion(canvas, store.model.data, store.atlas, rect, scale, true, tick);
  };
  useEffect(() => {
    previewAt(store.tick);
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

  const doRecord = async () => {
    if (!rectValid || !countValid) {
      store.showToast('录制参数无效：宽高需为正整数，拍数需为 1..600', 'error');
      return;
    }
    setBusy(true);
    setVerify(null);
    try {
      const { frames, manifest } = await store.recordSequence(rect, scale, startTick, count, (done, total) =>
        setProgress({ done, total }),
      );

      // 逐帧把导出的 PNG 解码回像素，与「同拍预览」逐格核对。
      const tile = Math.max(1, Math.round((store.atlas?.info.tileSize ?? 32) * scale));
      let totalCells = 0;
      let matched = 0;
      let firstBadTick: number | null = null;
      for (const f of frames) {
        const preview = document.createElement('canvas');
        renderRegion(preview, store.model!.data, store.atlas!, rect, scale, true, f.tick);
        const png = await blobToCanvas(f.blob);
        const cmp = compareCanvasesCellByCell(preview, png, rect, tile);
        totalCells += cmp.totalCells;
        matched += cmp.matched;
        if (!cmp.identical && firstBadTick === null) firstBadTick = f.tick;
      }
      const ok = firstBadTick === null;
      setVerify({
        ok,
        tick: startTick,
        compare: { totalCells, matched, mismatches: firstBadTick === null ? [] : [{ cellX: -1, cellY: firstBadTick, hashA: '', hashB: '' }], identical: ok },
      });

      // 导出所有帧 PNG + 拍号清单。
      for (const f of frames) downloadBlob(f.blob, `seq_${startTick}_${f.filename}`);
      const manifestText = JSON.stringify(
        {
          region: rect,
          scale,
          startTick,
          count,
          frames: frames.map((f) => ({ tick: f.tick, filename: `seq_${startTick}_${f.filename}` })),
          manifest,
        },
        null,
        2,
      );
      downloadBlob(new Blob([manifestText], { type: 'application/json' }), `seq_${startTick}_manifest.json`);

      if (ok) {
        store.showToast(`已录制 ${frames.length} 拍 PNG，逐帧与同拍预览核对通过：${matched}/${totalCells} 格一致`, 'ok');
      } else {
        store.showToast(`录制完成但核对发现差异，首个不一致拍 t=${firstBadTick}`, 'error');
      }
    } catch (e) {
      store.showToast(`录制失败: ${(e as Error).message}`, 'error');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <Modal
      title="有限区间录制 · 按整数拍导出 PNG 序列并逐帧核对"
      onClose={() => store.setModal(null)}
      wide
      footer={
        <>
          <span style={{ marginRight: 'auto', fontSize: 11.5, color: 'var(--text-faint)' }}>
            {busy && progress ? `渲染 ${progress.done}/${progress.total} 拍…` : `输出 ${rect.w * tilePx}×${rect.h * tilePx}px/帧`}
          </span>
          <button className="btn" onClick={() => store.setModal(null)}>关闭</button>
          <button className="btn primary" disabled={!rectValid || !countValid || busy} onClick={() => void doRecord()}>
            <Icon name="png" /> {busy ? '正在录制…' : '录制 PNG 序列并核对'}
          </button>
        </>
      }
    >
      <div className="export-layout">
        <div>
          <div className="export-preview">
            <canvas ref={previewRef} />
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-faint)', marginTop: 6 }}>
            预览为当前拍 t={store.tick}；录制时每帧用「同拍」参数渲染，二者应逐格一致。
          </div>
          {verify && (
            <div className={`verify-box ${verify.ok ? 'pass' : 'fail'}`}>
              <div className="v-title">
                <Icon name={verify.ok ? 'check' : 'close'} />
                {verify.ok
                  ? `逐帧核对通过：${verify.compare.matched}/${verify.compare.totalCells} 格一致`
                  : '存在不一致帧'}
              </div>
              <div style={{ color: 'var(--text-dim)' }}>
                连续 {count} 拍的 PNG 已逐帧解码并与同拍预览按 {tilePx}px/格哈希比对。
              </div>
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
            <label>起始拍</label>
            <input
              className="num-input"
              type="number"
              value={startTick}
              onChange={(e) => setStartTick(Number(e.target.value))}
            />
            <label>拍数</label>
            <input className="num-input" type="number" min={1} max={600} value={count} onChange={(e) => setCount(Number(e.target.value))} />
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
            <button className="btn" onClick={() => setStartTick(store.tick)}>起始=当前拍</button>
          </div>
          <div className="verify-box" style={{ background: 'rgba(0,0,0,.2)', marginTop: 12 }}>
            <div className="v-title" style={{ color: 'var(--text-dim)' }}>录制规则</div>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18, color: 'var(--text-dim)', fontSize: 11.5, lineHeight: 1.7 }}>
              <li>拍范围 [起始拍, 起始拍+拍数) 为整数序列，逐拍渲染。</li>
              <li>每帧与「同拍」预览共用同一求帧公式，逐格哈希核对。</li>
              <li>同时下载每帧 PNG 与拍号清单 manifest.json（含片段帧定义）。</li>
              <li>有限区间：拍数上限 600，避免一次导出过多文件。</li>
            </ul>
          </div>
          {!rectValid && (
            <div className="verify-box fail" style={{ marginTop: 10 }}>矩形无效：宽高必须是 1..2048 的整数。</div>
          )}
        </div>
      </div>
    </Modal>
  );
}
