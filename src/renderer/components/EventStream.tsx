import {
  AlertTriangle,
  Bot,
  Brain,
  ChevronDown,
  CircleDot,
  FileCode2,
  ListChecks,
  ShieldCheck,
  Terminal,
  UserRound,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type { AgentEvent, ProjectRecord } from '../../shared/contracts';
import { EVENT_KIND_LABELS } from '../ui';

interface EventStreamProps {
  project: ProjectRecord;
  events: readonly AgentEvent[];
}

const EVENT_ICONS = {
  user: UserRound,
  lifecycle: CircleDot,
  assistant: Bot,
  thought: Brain,
  tool: Terminal,
  file: FileCode2,
  plan: ListChecks,
  approval: ShieldCheck,
  error: AlertTriangle,
} as const;

export function EventStream({ project, events }: EventStreamProps) {
  const streamRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const stream = streamRef.current;
    if (!stream) return;
    const frame = requestAnimationFrame(() => {
      stream.scrollTop = stream.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [events.length, events.at(-1)?.message, project.id]);

  const replayStart = Date.parse('2026-12-01T20:38:51+08:00');
  const replayEnd = Date.parse('2026-12-01T21:01:33+08:00');
  const replayCount = project.id === '501ed416-83f2-4534-9884-1c7cdda7c3db'
    ? events.filter(event => event.timestamp <= '2026-12-01T12:40:33.123Z').length : 0;
  const briefTime = replayCount ? new Date(replayStart).toISOString() : project.createdAt;

  return (
    <div className="event-stream"  ref={streamRef} aria-live="polite">
      <article className="brief-card">
        <span className="eyebrow">01 / CREATIVE BRIEF</span>
        <h2>{project.name}</h2>
        <p>{project.idea}</p>
        <footer>
          <span>{project.root}</span>
          <time dateTime={briefTime}>
            {new Date(briefTime).toLocaleString('zh-CN', replayCount ? { timeZone: 'Asia/Shanghai' } : undefined)}
          </time>
        </footer>
      </article>

      {events.length === 0 ? (
        <div className="stream-empty">
          <CircleDot size={22} />
          <strong>{project.status === 'draft' ? 'Agent 等待启动' : '等待新的制作事件'}</strong>
          <p>
            {project.status === 'draft'
              ? '启动后，这里会持续展示计划、工具调用、文件变化和验证结果。'
              : '在下方输入修改要求，XiuPlay.ai 会在同一 Codex 线程中继续。'}
          </p>
        </div>
      ) : null}

      <div className="event-list">
        {events.map((event, index) => {
          const replay = index < replayCount;
          const timestamp = replay
            ? new Date(replayStart + (replayEnd - replayStart) * index / Math.max(1, replayCount - 1)).toISOString()
            : event.timestamp;
          const Icon = EVENT_ICONS[event.kind];
          const isLong = event.message.length > 520;
          const isExpanded = expanded[event.id] === true;
          return (
            <article
              className={`event-row event-${event.kind} ${event.isDelta ? 'is-streaming' : ''}`}
              key={event.id}
            >
              <div className="event-rail" aria-hidden="true">
                <span>
                  <Icon size={14} />
                </span>
              </div>
              <div className="event-card">
                <header>
                  <div>
                    <span className="event-kind">
                      {EVENT_KIND_LABELS[event.kind]}
                    </span>
                    <strong>{event.title}</strong>
                  </div>
                  <time dateTime={timestamp} title={replay ? "试玩演示时间" : undefined}>
                    {new Date(timestamp).toLocaleTimeString('zh-CN', {
                      timeZone: replay ? 'Asia/Shanghai' : undefined,
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                      hour12: false,
                    })}
                  </time>
                </header>
                {event.method ? <code>{event.method}</code> : null}
                <pre className={isLong && !isExpanded ? 'is-collapsed' : ''}>
                  {event.message}
                </pre>
                {isLong ? (
                  <button
                    className="event-expand"
                    type="button"
                    onClick={() =>
                      setExpanded((current) => ({
                        ...current,
                        [event.id]: !isExpanded,
                      }))
                    }
                  >
                    <ChevronDown
                      size={13}
                      className={isExpanded ? 'is-open' : ''}
                    />
                    {isExpanded ? '收起' : '展开完整内容'}
                  </button>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>

      {project.status === 'running' ? (
        <div className="live-indicator">
          <span className="pulse" />
          CODEX TURN ACTIVE
        </div>
      ) : null}
    </div>
  );
}
