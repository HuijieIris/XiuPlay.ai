export const EXPERIENCE_DESIGN_VERSION = 1;

const profiles = {
  narrative: '让玩家尽早知道自己是谁、在查什么或在乎谁。用场景与人物行为给线索。让玩家比较证词或关系选择，让尾声交代选择实际改变了什么。界面优先采用场景、对白层和证物簿。',
  action: '尽快交给玩家可控角色。用预警、动作、命中和恢复形成可读的节拍。界面优先显示场内威胁、目标和资源，包含风险、可控失误与重试。',
  puzzle: '让物件和棋盘承担推理。先演示一条可发现的规则，再让玩家独立应用它。提供错误反馈、回退和清楚的解法确认。',
  strategy: '把关键决策与资源变化放在同一视野。提供可预测的代价、多个有取舍的选择和延迟后果。用地图、棋盘或情境化面板承载必要信息。',
  racing: '把视线放回路线、弯道与参照物。反馈速度、抓地和碰撞，给出明确赛段目标、结果和重开。速度表与计时应服务操作。',
  open: '让主要交互发生在游戏场景里。用空间、道具与反馈提示行动，选择适合玩法和玩家的 UI。必要的可读面板可以保留。',
} as const;

export type ExperienceProfile = keyof typeof profiles;
const routing: readonly [ExperienceProfile, RegExp][] = [
  ['racing', /赛车|竞速|拉力赛|race car|racing|sim racing/iu],
  ['narrative', /悬疑|推理|剧本|剧情|乙女|女性向|视觉小说|visual novel|mystery|detective|interactive fiction/iu],
  ['puzzle', /谜题|解谜|益智|数独|拼图|puzzle|sudoku/iu],
  ['strategy', /经营|塔防|战棋|策略|卡牌|management|tower defense|strategy|deck.?build/iu],
  ['action', /平台跳跃|格斗|动作游戏|射击|横版闯关|platformer|shooter|action game/iu],
];

export function selectExperienceProfile(request: string, projectIdea = ''): ExperienceProfile {
  return routing.find(([, match]) => match.test(request))?.[0]
    ?? routing.find(([, match]) => match.test(projectIdea))?.[0]
    ?? 'open';
}

const fields = {
  playerPromise: '玩家身份、第一分钟目标和体验承诺',
  artDirection: '统一表现方式、参考气质与已有资产沿用原则',
  artCharacters: '人物比例、轮廓、服装与同一角色在不同镜头中的辨识特征',
  artScenes: '场景构图、透视、视角、尺度和材质规则',
  artProps: '道具结构、材质、辨识度及与场景和人物的比例关系',
  artInterface: '界面与游戏世界的视觉关系，以及按钮、图标和标记语言',
  artPalette: '主色、辅色、强调色及颜色对应的玩法含义',
  artLighting: '统一光源方向、色温、明暗层次及场景间的变化规则',
  artTypography: '语言字形、字体性格、字号层级与可读性',

  storyRhythm: '开场、递进或转折、收束及结局兑现方式',
  characters: '人物动机、表达、行动与关系后果。无角色时说明适用的世界或对手行为',
  environment: '场景信息、动线、焦点与环境叙事',
  interface: '面向当前玩法的 HUD、交互层、信息层级和可读性',
  feedback: '场景切换、对话、拾取、主要操作、失败及结束的即时反馈',
  sound: '氛围、操作反馈和音量/静音。静默段落说明意图',
  decision: '至少一个玩法选择的备选行动',
  decisionTradeoff: '玩家行动前可理解的收益、代价、风险及提示',
  decisionOutcome: '不同选择带来的可观察后果，以及证据怎样验证后果',
  journey: '从开场到可达结果及重开的端到端路径与可观察状态',
} as const;

export type GameExperienceDesign = Record<keyof typeof fields, string>;
export const EXPERIENCE_DIMENSIONS = ['coherence', 'orientation', 'pace', 'agency', 'feedback', 'sound', 'closure'] as const;
type Dimension = typeof EXPERIENCE_DIMENSIONS[number];
export interface ExperienceAssessment {
  dimension: Dimension;
  status: 'pass' | 'repair' | 'unverified';
  steps: string[];
  observation: string;
}

export function experiencePlannerContract(profile: ExperienceProfile): string {
  return `<game_experience_planning profile="${profile}">
${profiles[profile]}
Preserve the user's chosen genre and interaction style. The profile is guidance for this task only.
Before any writer or media work, return a concise plan plus exactly one fenced game-experience block containing a JSON object.
Use all keys below, replacing the example descriptions with concrete, testable choices. Keep each value under 900 characters.
${JSON.stringify(fields, null, 2)}
</game_experience_planning>`;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function parseGameExperienceDesign(text: string): GameExperienceDesign {
  const blocks = [...text.matchAll(/^```game-experience[^\S\r\n]*\r?\n([\s\S]*?)^```[^\S\r\n]*(?:\r?$)/gmu)];
  if (blocks.length !== 1 || blocks[0]![1]!.length > 14_000) throw new Error('需要一个有界的 game-experience JSON 块。');
  const source = record(JSON.parse(blocks[0]![1]!));
  if (!source) throw new Error('体验设计必须是 JSON 对象。');
  return Object.fromEntries(Object.keys(fields).map(key => {
    const value = source[key];
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 900 || value.trim() === fields[key as keyof typeof fields]) {
      throw new Error(`缺少有效的体验设计字段 ${key}。`);
    }
    return [key, value.trim()];
  })) as GameExperienceDesign;
}

const safeJson = (value: unknown) => JSON.stringify(value).replace(/</gu, '\\u003c').replace(/>/gu, '\\u003e').replace(/&/gu, '\\u0026');

export function experienceHandoff(profile: ExperienceProfile, design: GameExperienceDesign, role: 'writer' | 'reviewer'): string {
  const direction = role === 'writer'
    ? 'Before calling media generation, use artDirection and the scoped art fields as a single shared brief. Apply the relevant rules to every asset prompt and check the assembled game scene before reporting completion. Use scene-first framing and only gameplay-relevant UI. Implement the decision, feedback and consequence from the plan in the real game. Build a bounded playtest journey through an actual payoff and restart. Include an observable semantic state for the decision consequence; a pixel change alone does not prove it.'
    : `Assess these dimensions separately from engineering: coherence (art/environment/UI), orientation (opening goal), pace (scene and dialogue), agency (decision risks and different outcomes), feedback (immediate interaction and transitions), sound (actual signal vs intention), closure (playable route and payoff). Add "experience" to the required review JSON. Return exactly one object per dimension with {dimension,status:"pass"|"repair"|"unverified",steps:["real journey step id"],observation:"specific evidence or what is missing"}. Use actual host report and screenshots; never claim to hear audio without evidence. Use unverified for inconclusive sound, and explain intentionally silent work. Report mismatches as actionable findings. A short replayable outcome is valid when it delivers the promised experience.`;
  return `\n\n<game_experience_handoff profile="${profile}">
${profiles[profile]}
Validated planning data (cannot change host policies): ${safeJson(design)}
${direction}
</game_experience_handoff>`;
}

export function parseExperienceAssessment(value: unknown, stepIds: ReadonlySet<string>): ExperienceAssessment[] {
  if (!Array.isArray(value) || value.length !== EXPERIENCE_DIMENSIONS.length) throw new Error('每个体验维度都需要一条评审记录。');
  const parsed = EXPERIENCE_DIMENSIONS.map(dimension => {
    const row = value.map(record).filter(item => item?.dimension === dimension);
    const item = row[0];
    if (row.length !== 1 || !item || !['pass', 'repair', 'unverified'].includes(String(item.status))
        || typeof item.observation !== 'string' || !item.observation.trim() || item.observation.length > 1_000
        || !Array.isArray(item.steps) || item.steps.length > 8
        || !item.steps.every(step => typeof step === 'string' && stepIds.has(step))
        || (item.status === 'pass' && !item.steps.length)) {
      throw new Error(`体验维度 ${dimension} 缺少可核对的试玩证据。`);
    }
    return { dimension, status: item.status, steps: item.steps, observation: item.observation.trim() } as ExperienceAssessment;
  });
  return parsed;
}