import { useEffect, useState } from 'react';
import type { CreativeExperienceReview } from '../../shared/contracts';
import { toMessage } from '../ui';

const labels: Record<string, string> = {
  coherence: '美术与环境一致性', orientation: '开场与行动目标', pace: '叙事与演出节奏',
  agency: '决策价值', feedback: '交互反馈', sound: '声音反馈', closure: '完整路线与收束',
};

export function CreativeExperiencePanel({ projectId }: { projectId: string }) {
  const [review, setReview] = useState<CreativeExperienceReview | null>(null);
  const [notice, setNotice] = useState('');
  const [note, setNote] = useState('');
  const [verdict, setVerdict] = useState<'pass' | 'needs-work'>('pass');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let current = true;
    void window.noobi.readCreativeExperience(projectId).then(value => {
      if (!current || !value) return;
      setReview(value);
      if (value.human) {
        setVerdict(value.human.verdict);
        setNote(value.human.note);
      }
    }).catch(error => { if (current) setNotice(toMessage(error)); });
    return () => { current = false; };
  }, [projectId]);

  async function save() {
    setSaving(true);
    setNotice('');
    try {
      setReview(await window.noobi.saveCreativeExperienceFeedback(projectId, verdict, note));
      setNotice('已记录当前版本的人工评价。');
    } catch (error) {
      setNotice(toMessage(error));
    } finally {
      setSaving(false);
    }
  }

  if (!review) return notice ? <p role="status">{notice}</p> : null;
  return (
    <details>
      <summary>游戏体验评审 · {review.human ? '已有人工评价' : '待人工试玩评价'}</summary>
      <ul>{review.assessment.map(row => (
        <li key={row.dimension}>
          <strong>{labels[row.dimension] ?? row.dimension}</strong>{' '}
          {row.status === 'pass' ? '通过' : row.status === 'repair' ? '需改进' : '待核实'}
          <p>{row.observation}</p>
        </li>
      ))}</ul>
      <form onSubmit={event => { event.preventDefault(); void save(); }}>
        <label>人工试玩结论{' '}
          <select value={verdict} onChange={event => setVerdict(event.target.value === 'needs-work' ? 'needs-work' : 'pass')}>
            <option value="pass">体验通过</option>
            <option value="needs-work">需要改进</option>
          </select>
        </label>
        <label>试玩记录
          <textarea required maxLength={2000} rows={3} value={note} onChange={event => setNote(event.target.value)}
            placeholder="哪些行动、声音或结局让你进入或脱离了游戏？" />
        </label>
        <button type="submit" className="secondary-button" disabled={saving || !note.trim()}>保存人工评价</button>
      </form>
      {notice && <p role="status">{notice}</p>}
    </details>
  );
}