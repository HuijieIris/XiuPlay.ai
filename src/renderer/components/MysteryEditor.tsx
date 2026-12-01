import { useState } from 'react';
import { toMessage } from '../ui';

export function MysteryEditor({ projectId, onSaved }: { projectId: string; onSaved: () => void }) {
  const [source, setSource] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  async function open() {
    setBusy(true);
    setNotice('');
    try {
      setSource(await window.noobi.readMystery(projectId));
    } catch (error) {
      setNotice(toMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (source === null) return;
    setBusy(true);
    setNotice('');
    try {
      await window.noobi.saveMystery(projectId, source);
      setSource(null);
      onSaved();
    } catch (error) {
      setNotice(toMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return <div>
    {source === null ? (
      <button type="button" className="secondary-button" disabled={busy} onClick={() => void open()}>编辑剧情</button>
    ) : (
      <div>
        <textarea aria-label="剧情规格 JSON" spellCheck={false} value={source} disabled={busy}
          rows={12} style={{ width: '100%' }} onChange={event => setSource(event.target.value)} />
        <button type="button" className="secondary-button" disabled={busy} onClick={() => void save()}>校验并应用</button>{' '}
        <button type="button" className="secondary-button" disabled={busy} onClick={() => { setSource(null); setNotice(''); }}>取消</button>
      </div>
    )}
    {notice && <p role="alert">{notice}</p>}
  </div>;
}