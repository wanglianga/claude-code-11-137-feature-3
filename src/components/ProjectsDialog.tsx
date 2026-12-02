import { useState } from 'react';
import { useStore } from '../editor/useStore';
import { Modal } from './Modal';
import { Icon } from './Icon';
import { AUTOSAVE_ID } from '../core/storage';

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ProjectsDialog() {
  const store = useStore();
  const [name, setName] = useState(store.model?.data.name ?? '');
  const list = store.projectList;
  const auto = store.autosaveMeta;

  return (
    <Modal
      title="工程库（IndexedDB，图集随工程保存）"
      onClose={() => store.setModal(null)}
      narrow
      footer={
        <>
          <button className="btn" onClick={() => store.newBlankProject()}>
            <Icon name="plus" /> 新建空白工程
          </button>
          <button className="btn" onClick={() => store.loadDemoProject()}>
            <Icon name="spark" /> 载入跨块演示工程
          </button>
          <button
            className="btn primary"
            onClick={() => void store.saveNamed(name)}
          >
            <Icon name="save" /> 保存当前工程
          </button>
        </>
      }
    >
      <div className="form-row">
        <label>工程名</label>
        <input className="text-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="输入工程名称" />
      </div>

      {auto && (
        <div className="proj-item">
          <Icon name="save" />
          <div>
            <div className="proj-name">
              自动保存：{auto.name} <span className="proj-tag">重开恢复</span>
            </div>
            <div className="proj-meta">最近自动保存 {formatTime(auto.savedAt)}（关闭页面后重开将自动恢复）</div>
          </div>
          <div className="proj-actions">
            <button className="btn" onClick={() => void store.openRecord(AUTOSAVE_ID)}>打开</button>
          </div>
        </div>
      )}

      {list.length === 0 && (
        <div className="inspect-empty" style={{ margin: '10px 0' }}>
          还没有命名保存的工程。点击「保存当前工程」写入 IndexedDB；
          编辑过程中也会每 0.9 秒自动保存到「自动保存」记录。
        </div>
      )}

      {list.map((p) => (
        <div className="proj-item" key={p.id}>
          <Icon name="doc" />
          <div>
            <div className="proj-name">{p.name}</div>
            <div className="proj-meta">保存于 {formatTime(p.savedAt)}</div>
          </div>
          <div className="proj-actions">
            <button className="btn" onClick={() => void store.openRecord(p.id)}>
              <Icon name="folder" /> 打开
            </button>
            <button
              className="btn danger"
              title="删除该工程记录"
              onClick={() => {
                if (window.confirm(`确定删除工程「${p.name}」？此操作只删除 IndexedDB 记录。`)) {
                  void store.deleteRecord(p.id);
                }
              }}
            >
              <Icon name="trash" />
            </button>
          </div>
        </div>
      ))}
    </Modal>
  );
}
