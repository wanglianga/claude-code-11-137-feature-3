import { useEffect, useState } from 'react';
import { useStore } from '../editor/useStore';
import { Modal } from './Modal';
import { Icon } from './Icon';
import { runCoreSelfTests, type SelfTestResult } from '../core/selftest';
import { runBrowserSelfChecks, bindBrowserSelfTestStore } from '../core/browserSelfTest';

type Phase = 'running' | 'done';

export function SelfTestDialog() {
  const store = useStore();
  const [core, setCore] = useState<SelfTestResult[] | null>(null);
  const [browser, setBrowser] = useState<SelfTestResult[] | null>(null);
  const [phase, setPhase] = useState<Phase>('running');

  const run = async () => {
    setPhase('running');
    setCore(null);
    setBrowser(null);
    bindBrowserSelfTestStore(store);
    const coreResults = await runCoreSelfTests();
    setCore(coreResults);
    const browserResults = await runBrowserSelfChecks();
    setBrowser(browserResults);
    setPhase('done');
  };

  useEffect(() => {
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const all = [...(core ?? []), ...(browser ?? [])];
  const passed = all.filter((r) => r.ok).length;
  const failed = all.length - passed;

  return (
    <Modal
      title="内置验证自检（与 npm test 同一套核心场景 + 浏览器像素/IndexedDB 检查）"
      onClose={() => store.setModal(null)}
      wide
      footer={
        <>
          <span style={{ marginRight: 'auto', fontSize: 12, color: failed ? 'var(--error)' : 'var(--ok)' }}>
            {phase === 'running' ? '正在执行…' : `通过 ${passed}/${all.length}${failed ? `，失败 ${failed}` : '，全部通过'}`}
          </span>
          <button className="btn" onClick={() => void run()} disabled={phase === 'running'}>
            <Icon name="reset" /> 重新运行
          </button>
          <button className="btn primary" onClick={() => store.setModal(null)}>关闭</button>
        </>
      }
    >
      <div className="selftest-summary">
        <span className="proj-tag">核心规则 {core ? `${core.filter((r) => r.ok).length}/${core.length}` : '…'}</span>
        <span className="proj-tag">浏览器检查 {browser ? `${browser.filter((r) => r.ok).length}/${browser.length}` : '…'}</span>
        <span className="selftest-progress">
          覆盖：负坐标落格 · 位权掩码 · 跨层不接 · 批量集合 · 整笔划撤销 · 跨块脏失效 · 换映射 · JSON 往返 · 导出逐格核对 · 旧块陈旧性 · 动画公式/调度 · 动画旧像素清除 · IDB
        </span>
      </div>

      {all.map((r) => (
        <div key={r.id} className={`test-row ${r.ok ? '' : 'fail'}`}>
          <div className={`test-icon ${phase === 'running' && !r.ok && !core && !browser ? 'run' : r.ok ? 'pass' : 'fail'}`}>
            {r.ok ? '✓' : '✕'}
          </div>
          <div>
            <div className="test-name">{r.name}</div>
            <div className="test-detail">{r.detail}</div>
          </div>
        </div>
      ))}
      {phase === 'running' && all.length === 0 && (
        <div className="inspect-empty" style={{ textAlign: 'center', padding: '30px 0' }}>
          <div className="spinner" style={{ margin: '0 auto 12px' }} />
          正在执行验证场景…
        </div>
      )}
    </Modal>
  );
}
