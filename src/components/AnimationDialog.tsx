import { useState } from 'react';
import { useStore } from '../editor/useStore';
import { Modal } from './Modal';
import { Icon } from './Icon';
import { clipDuration, clipFrameList } from '../core/anim';
import { terrainAnimatedEntries } from '../core/anim';

/**
 * 动画面板：
 *  - 时钟控制：播放/暂停、单拍前后、拖跳到任意整数拍、每拍时长；
 *  - 列出所有地形的动画映射片段（含周期与帧拍数），可在此改帧拍数/删除片段；
 *  - 展示当前拍的分组调度指标（检查实例、实际换帧、保留调度项）。
 */
export function AnimationDialog() {
  const store = useStore();
  const [jump, setJump] = useState(String(store.tick));
  const terrains = store.model?.data.terrains ?? [];
  const animatedTerrains = terrains
    .map((t) => ({ t, entries: terrainAnimatedEntries(t) }))
    .filter((x) => x.entries.length > 0);

  return (
    <Modal
      title="动画时钟与片段（全局整数拍 · 分相位调度）"
      onClose={() => store.setModal(null)}
      wide
      footer={
        <>
          <span style={{ marginRight: 'auto', fontSize: 11.5, color: 'var(--text-faint)' }}>
            拍 t={store.tick} · {store.playing ? '播放中' : '已暂停'} · 每拍 {store.msPerBeat}ms
          </span>
          <button className="btn" onClick={() => store.setModal('record')}>
            <Icon name="png" /> 录制 PNG 序列
          </button>
          <button className="btn primary" onClick={() => store.setModal(null)}>关闭</button>
        </>
      }
    >
      <div className="anim-clock">
        <button className="btn" onClick={() => store.togglePlaying()}>
          {store.playing ? '⏸ 暂停' : '▶ 播放'}
        </button>
        <button className="btn" onClick={() => store.stepTicks(-1)}>◀| 上一拍</button>
        <button className="btn" onClick={() => store.stepTicks(1)}>下一拍 |▶</button>
        <span className="divider" />
        <label style={{ color: 'var(--text-dim)' }}>跳到拍</label>
        <input
          className="num-input"
          style={{ width: 96 }}
          type="number"
          value={jump}
          onChange={(e) => setJump(e.target.value)}
        />
        <button
          className="btn"
          onClick={() => {
            const v = Number(jump);
            if (Number.isInteger(v)) store.setTick(v, { pause: true });
          }}
        >
          拖跳到该拍（暂停）
        </button>
        <span className="divider" />
        <label style={{ color: 'var(--text-dim)' }}>每拍时长</label>
        <input
          className="num-input"
          style={{ width: 80 }}
          type="number"
          min={16}
          max={4000}
          value={store.msPerBeat}
          onChange={(e) => store.setMsPerBeat(Number(e.target.value))}
        />
        <span style={{ color: 'var(--text-faint)' }}>ms</span>
      </div>

      <div className="anim-stats">
        <span className="proj-tag">检查实例 {store.stats.animInstancesChecked}</span>
        <span className="proj-tag">实际换帧 {store.stats.animFramesChanged}</span>
        <span className="proj-tag">保留调度项(组) {store.stats.animGroupsRetained}</span>
        <span className="proj-tag">本帧到期组 {store.stats.animGroupsDue}</span>
        <span className="proj-tag">换帧重建块 {store.stats.animChunksRebuilt}</span>
      </div>

      {animatedTerrains.length === 0 && (
        <div className="inspect-empty" style={{ marginTop: 12 }}>
          当前工程没有任何动画映射片段。可在「地形与 16 项映射」中把某掩码槽指向动画图集帧。
        </div>
      )}

      {animatedTerrains.map(({ t, entries }) => (
        <div className="anim-terrain" key={t.id}>
          <div className="anim-terrain-head">
            <span className="t-name">{t.name}</span>
            <span className="t-id">{t.id}</span>
            <span style={{ color: 'var(--text-faint)', fontSize: 11 }}>
              {entries.length} 个动画掩码槽
            </span>
          </div>
          {entries.map(({ mask, entry }) => {
            const frames = clipFrameList(entry);
            return (
              <div className="anim-clip" key={mask}>
                <div className="anim-clip-head">
                  <span>掩码 {mask}</span>
                  <span className="mono">片段 «{entry.id}»</span>
                  <span className="mono">周期 {clipDuration(entry)} 拍</span>
                  <span className="mono">帧数 {frames.length}</span>
                </div>
                <div className="anim-frames">
                  {frames.map((f, i) => (
                    <div className="anim-frame" key={i}>
                      <span className="af-idx">帧{i}</span>
                      <span className="mono">#{f.frame}</span>
                      <input
                        type="number"
                        className="num-input beats-input"
                        min={1}
                        value={f.beats}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isInteger(v) && v >= 1) store.setClipFrameBeats(t.id, mask, i, v);
                        }}
                      />
                      <span style={{ color: 'var(--text-faint)', fontSize: 10.5 }}>拍</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ))}

      <p className="atlas-hint" style={{ marginTop: 12 }}>
        求帧公式：p = 非负余数(t+φ, 总时长)；按左闭右开累计区间 [0,b0)、[b0,b0+b1)… 选帧。
        相位 φ 保存在每个格上，换片段（邻接变化）后仍然不变，按新片段周期重新求值。
        暂停、拖跳、重开都按同一公式求值；不按绘制次数推进。
      </p>
    </Modal>
  );
}
