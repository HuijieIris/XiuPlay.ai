import {
  ArrowUp,
  ArrowRight,
  Bot,
  FileText,
  Gamepad2,
  ImagePlus,
  Menu,
  Moon,
  Paperclip,
  Settings,
  Sparkles,
  Square,
  Sun,
  X,
} from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from 'react';

import type {
  AppSettings,
  ModelOption,
  ProjectRecord,
  RuntimeStatus,
} from '../../shared/contracts';
import { formatRelative, PROJECT_STATUS_LABELS } from '../ui';
import { HomeSky } from './HomeSky';
import { HomePointerTrail } from './HomePointerTrail';
import { ModelPicker } from './ModelPicker';
import { ProjectIconImage } from './ProjectIcon';
import { RotatingIdeaInput } from './RotatingIdeaInput';

const IDEA_STARTERS = [
  {
    label: '悬疑推理',
    prompt: '制作一个雨夜旅馆的互动推理剧本。玩家扮演调查者，搜查多个场景、询问证人，对照证词与物证。证据解锁不同质询，最后根据推理和选择进入不同结局。',
  },
  {
    label: '女性向剧情',
    prompt: '制作一个女性向互动剧本。玩家扮演受邀重返故乡的女主，调查一封旧信，在不同人物之间作出信任选择。关系变化要影响可获得的线索、后续对话和结局。',
  },
  {
    label: '分支叙事',
    prompt: '制作一个由玩家选择推动的互动剧本。开场交代身份和目标，中段加入至少一次有代价的取舍，让早先的决定在后续场景和结局中产生可见后果。',
  },
  {
    label: '3D 剧本探索',
    prompt: '制作一个 3D 互动剧本游戏。玩家可以操控角色走动，在旧宅中调查物品、与人物对话、收集和出示证据，最终用自己的判断推动剧情并进入结局。',
  },
] as const;

const IMAGE_ACCEPT = '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp';
const FILE_ACCEPT = '.pdf,.md,.txt,.json,.csv,.wav,.mp3,.ogg,.glb';
const SUPPORTED_ATTACHMENT = /\.(?:png|jpe?g|webp|pdf|md|txt|json|csv|wav|mp3|ogg|glb)$/iu;
const MAX_HOME_ATTACHMENTS = 20;

export interface HomeLaunchInput {
  idea: string;
  model: string | null;
  effort: string | null;
  attachments: readonly File[];
}

interface HomeDashboardProps {
  runtime: RuntimeStatus;
  settings: AppSettings;
  projects: readonly ProjectRecord[];
  models: readonly ModelOption[];
  imageGenerationAvailable: boolean;
  busy: boolean;
  focusSignal: number;
  onLaunch: (input: HomeLaunchInput) => Promise<void>;
  onOpenProject: (project: ProjectRecord) => void;
  onOpenRail: () => void;
  onOpenSettings: (section?: 'account' | 'environment' | 'media') => void;
  onToggleTheme: () => void;
}

export function HomeDashboard({
  runtime,
  settings,
  projects,
  models,
  imageGenerationAvailable,
  busy,
  focusSignal,
  onLaunch,
  onOpenProject,
  onOpenRail,
  onOpenSettings,
  onToggleTheme,
}: HomeDashboardProps) {
  const [idea, setIdea] = useState('');
  const [attachments, setAttachments] = useState<File[]>([]);
  const [attachmentNotice, setAttachmentNotice] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const ideaInputRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [model, setModel] = useState(
    settings.defaultModel ?? models.find((item) => item.isDefault)?.model ?? models[0]?.model ?? '',
  );
  const [effort, setEffort] = useState(settings.defaultEffort);
  const activeModel = useMemo(
    () => models.find((item) => item.model === model) ?? models[0] ?? null,
    [model, models],
  );
  const accountName = accountDisplayName(runtime);
  const runtimeReady = runtime.state === 'ready' && (settings.agentProvider === 'qwen' || Boolean(runtime.account));
  const launchReady = runtimeReady && imageGenerationAvailable && idea.trim().length > 0 && !busy;

  useEffect(() => {
    if (models.length === 0) {
      setModel('');
      return;
    }
    if (!models.some((item) => item.model === model)) {
      setModel(settings.defaultModel ?? models.find((item) => item.isDefault)?.model ?? models[0]?.model ?? '');
    }
  }, [model, models, settings.defaultModel]);

  useEffect(() => {
    if (focusSignal === 0) return;
    ideaInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    ideaInputRef.current?.focus({ preventScroll: true });
  }, [focusSignal]);

  useEffect(() => {
    if (!activeModel) return;
    if (!activeModel.efforts.includes(effort)) {
      setEffort(
        activeModel.efforts.includes(settings.defaultEffort)
          ? settings.defaultEffort
          : activeModel.defaultEffort,
      );
    }
  }, [activeModel, effort, settings.defaultEffort]);

  async function submit() {
    if (!launchReady) return;
    await onLaunch({
      idea: idea.trim(),
      model: activeModel?.model ?? null,
      effort: effort || null,
      attachments,
    });
  }

  function addAttachments(files: readonly File[]) {
    if (busy || files.length === 0) return;
    const supported = files.filter((file) => SUPPORTED_ATTACHMENT.test(file.name));
    const unsupportedCount = files.length - supported.length;
    const known = new Set(attachments.map(attachmentKey));
    const added: File[] = [];
    for (const file of supported) {
      if (attachments.length + added.length >= MAX_HOME_ATTACHMENTS) break;
      const key = attachmentKey(file);
      if (known.has(key)) continue;
      known.add(key);
      added.push(file);
    }
    if (added.length > 0) setAttachments((current) => [...current, ...added]);
    const messages = [
      added.length > 0 ? `已添加 ${added.length} 个附件` : '',
      unsupportedCount > 0 ? `忽略 ${unsupportedCount} 个不支持的文件` : '',
      attachments.length + supported.length > MAX_HOME_ATTACHMENTS ? `最多 ${MAX_HOME_ATTACHMENTS} 个` : '',
    ].filter(Boolean);
    setAttachmentNotice(messages.join('；'));
  }

  function removeAttachment(file: File) {
    const key = attachmentKey(file);
    setAttachments((current) => current.filter((item) => attachmentKey(item) !== key));
    setAttachmentNotice('');
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    dragDepth.current += 1;
    setDragActive(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragActive(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    addAttachments(Array.from(event.dataTransfer.files));
  }

  function handlePromptKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && launchReady) {
      event.preventDefault();
      void submit();
    }
  }

  return (
    <section className="home-dashboard">
      <HomeSky />
      <HomePointerTrail />
      <header className="home-toolbar">
        <button
          className="home-mobile-menu"
          type="button"
          aria-label="打开导航"
          onClick={onOpenRail}
        >
          <Menu size={18} />
        </button>
        <div className="home-toolbar-actions">
          <button type="button" aria-label="切换主题" title="切换主题" onClick={onToggleTheme}>
            {settings.theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <button type="button" aria-label="设置" title="设置" onClick={() => onOpenSettings()}>
            <Settings size={17} />
          </button>
        </div>
      </header>

      <div className="home-scroll">
        <section className="home-hero" aria-labelledby="home-title">
          <div className="home-sky-streak" aria-hidden="true" />
          <div className="home-hero-content">
            <span className={`home-loop-status ${runtimeReady ? 'is-ready' : 'is-attention'}`}>
              <i /> {runtimeReady ? 'LOOP MODE 已就绪' : '完成运行时设置后开始'} <ArrowRight size={13} />
            </span>
            <h1 id="home-title">今天想做什么游戏，{accountName}？</h1>
            <p>写下故事的开场、玩家扮演的角色，以及想让玩家做出的选择。</p>

            <div
              className={`home-prompt-card${dragActive ? ' is-dragging' : ''}`}
              onDragEnter={handleDragEnter}
              onDragOver={(event) => {
                if (!event.dataTransfer.types.includes('Files')) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'copy';
              }}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
            >
              <input
                ref={imageInputRef}
                className="sr-only"
                type="file"
                accept={IMAGE_ACCEPT}
                multiple
                tabIndex={-1}
                onChange={(event) => {
                  addAttachments(Array.from(event.target.files ?? []));
                  event.target.value = '';
                }}
              />
              <input
                ref={fileInputRef}
                className="sr-only"
                type="file"
                accept={FILE_ACCEPT}
                multiple
                tabIndex={-1}
                onChange={(event) => {
                  addAttachments(Array.from(event.target.files ?? []));
                  event.target.value = '';
                }}
              />
              <RotatingIdeaInput
                ref={ideaInputRef}
                value={idea}
                busy={busy}
                onChange={(event) => setIdea(event.target.value)}
                onKeyDown={handlePromptKeyDown}
              />
              {attachments.length > 0 ? (
                <div className="home-attachment-list" aria-label="已添加的参考附件">
                  {attachments.map((file) => (
                    <div className="home-attachment" key={attachmentKey(file)}>
                      <AttachmentPreview file={file} />
                      <span>
                        <strong title={file.name}>{file.name}</strong>
                        <small>{formatFileSize(file.size)}</small>
                      </span>
                      <button
                        type="button"
                        aria-label={`移除 ${file.name}`}
                        disabled={busy}
                        onClick={() => removeAttachment(file)}
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
              {attachmentNotice ? <div className="home-attachment-notice" role="status">{attachmentNotice}</div> : null}
              <div className="home-prompt-controls">
                <div className="home-attachment-actions">
                  <button type="button" disabled={busy} onClick={() => imageInputRef.current?.click()}>
                    <ImagePlus size={15} /> 图片
                  </button>
                  <button type="button" disabled={busy} onClick={() => fileInputRef.current?.click()}>
                    <Paperclip size={15} /> 文件
                  </button>
                </div>
                <ModelPicker
                  models={models}
                  value={activeModel?.model ?? ''}
                  effort={effort}
                  defaultModel={settings.defaultModel}
                  defaultEffort={settings.defaultEffort}
                  disabled={busy}
                  onChange={setModel}
                  onEffortChange={setEffort}
                />
                <span className="home-prompt-spacer" aria-hidden="true" />
                <span className="home-engine-advisor" title="Agent 会根据玩法、维度、动画和物理需求自动选择 Web 或 Godot">
                  <Bot size={15} /> 引擎由 Agent 判断
                </span>
                <button
                  className="home-create-button"
                  type="button"
                  aria-label={busy ? '正在创建游戏' : '发送游戏创意'}
                  disabled={!launchReady}
                  title={!runtimeReady
                    ? '请先在运行时与账户中完成配置'
                    : !imageGenerationAvailable
                      ? '请先配置图像服务或修复 Codex ImageGen'
                      : idea.trim() ? '创建项目并启动 Agent' : '先描述游戏创意'}
                  onClick={() => void submit()}
                >
                  {busy
                    ? <Square size={12} fill="currentColor" />
                    : <ArrowUp size={20} strokeWidth={2.2} />}
                </button>
              </div>
              {dragActive ? (
                <div className="home-attachment-drop" role="status">
                  <Paperclip size={22} />
                  <strong>松开即可添加到游戏需求</strong>
                  <span>支持图片、PDF、文本、音频和 GLB</span>
                </div>
              ) : null}
            </div>

            <div className="home-idea-starters" aria-label="游戏创意快捷选项">
              {IDEA_STARTERS.map((starter) => (
                <button key={starter.label} type="button" onClick={() => setIdea(starter.prompt)}>
                  {starter.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="home-projects" aria-labelledby="recent-projects-title">
          <header>
            <div>
              <span>YOUR GAMES</span>
              <h2 id="recent-projects-title">继续最近的制作</h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setIdea('');
                ideaInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                ideaInputRef.current?.focus({ preventScroll: true });
              }}
            >
              写一个新创意 <ArrowRight size={14} />
            </button>
          </header>
          {projects.length > 0 ? (
            <div className="home-project-grid">
              {projects.slice(0, 6).map((project, index) => (
                <button key={project.id} type="button" onClick={() => onOpenProject(project)}>
                  <span className={`home-project-art art-${index % 4}`}>
                    {project.icon ? (
                      <ProjectIconImage project={project} className="project-icon-img" />
                    ) : (
                      <Gamepad2 size={22} />
                    )}
                    <i className={`status-dot status-${project.status}`} />
                  </span>
                  <span className="home-project-copy">
                    <strong>{project.name}</strong>
                    <small>{project.engine === 'godot' ? 'GODOT 4' : 'WEB'} · {PROJECT_STATUS_LABELS[project.status]}</small>
                    <time dateTime={project.updatedAt}>{formatRelative(project.updatedAt)}</time>
                  </span>
                  <ArrowRight size={15} />
                </button>
              ))}
            </div>
          ) : (
            <div className="home-project-empty">
              <Sparkles size={20} />
              <strong>第一个游戏会出现在这里</strong>
              <span>从上面的一句话开始，XiuPlay.ai 会建立完整工程。</span>
            </div>
          )}
        </section>
      </div>
    </section>
  );
}

function AttachmentPreview({ file }: { file: File }) {
  const [url, setUrl] = useState('');
  const image = /^image\//iu.test(file.type) || /\.(?:png|jpe?g|webp)$/iu.test(file.name);

  useEffect(() => {
    if (!image) {
      setUrl('');
      return undefined;
    }
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file, image]);

  return url ? <img src={url} alt="" /> : <span><FileText size={15} /></span>;
}

function attachmentKey(file: File): string {
  return `${file.name}\u0000${file.size}\u0000${file.lastModified}`;
}

function formatFileSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.ceil(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function accountDisplayName(runtime: RuntimeStatus): string {
  const email = runtime.account?.email?.trim();
  if (!email) return '创作者';
  const local = email.split('@')[0]?.trim();
  return local || '创作者';
}
