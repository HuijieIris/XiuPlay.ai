# 互动剧情游戏生成 · 二次开发方案

> 状态：已评审，Phase 0 实施中。
> 约束：本方案只做增量，不替换 Codex App Server、GameHarness 三角色结构、PreviewServer、素材证明链与现有通用游戏路径。

## 1. 目标

用户输入一句自然语言创意，产出一款**可玩、可验收**的互动剧情游戏，覆盖：

- 2D / 2.5D / 3D 三种形态，维度可自动判断也可由用户锁定；
- 悬疑推理、NPC 互动、线索收集、证据质询、剧情分支、多结局；
- Web 与 Godot 4 两条交付路线，默认 Web，Godot 作为第二引擎适配器；
- 复用现有图片/音频/3D 素材生成、GLB 与角色动画、自动试玩与宿主门禁。

非目标：关卡编辑器、运行时 LLM 生成台词、配音/口型、多人联网、替换现有 Agent 运行时。

## 2. 现状与依据

| 能力 | 现状 | 缺口 |
| --- | --- | --- |
| 项目创建 | `main.ts` 先调引擎顾问，再 `ProjectStore.create({engine})`；`CreateProjectInput` 无维度/画风/引擎字段 | 用户不能指定方向 |
| 引擎判断 | `gameEngineAdvisor.ts` 只输出 `web|godot` | 没有 2D/2.5D/3D、视角、运行时 |
| 工作区模板 | 中性 Web（Vite + canvas）、中性 Godot；另有已实现的 Monogatari 剧情模板 | 剧情模板不可从 UI 创建，打包缺 `@monogatari/core` |
| Agent 管线 | Planner 只读 → Implementer 耐久线程 → Reviewer 只读 → 宿主门禁 → 最多 3 轮修复 | 缺少剧情结构、线索依赖、结局可达性契约 |
| 素材 | `noobi_image_generate` / `noobi_audio_generate` / `noobi_model3d_generate`（API 优先，否则 Three.js 生成 GLB，含 idle/walk/run） | 缺场景装配、交互物、碰撞契约 |
| 自动试玩 | 1024×640 隐藏窗口，固定五动作、四种观测、线性 journey | 单路线，无法验证分支/线索/质询/多结局 |
| 宿主门禁 | 构建、素材工单、视觉覆盖、图片/音频证明、试玩评分 | 无剧情一致性门禁 |

两条实测结论直接影响设计：

1. **隐藏窗口可以跑真 3D**：Electron 43 + Apple M5 Pro 实测，`offscreen: true` 窗口获得 WebGL 2.0（ANGLE Metal），rAF 约 58fps，600ms 两帧差异 1.38%，截图可捕获。前提是**不能**调用 `app.disableHardwareAcceleration()`（软件模式无 WebGL）。
2. **`text-visible` 只认 DOM 文本**：3D 与 Godot 的对话框必须是 DOM 覆盖层，或由渲染层同步 DOM 状态，否则剧情断言只能依赖像素。

## 3. 架构

```mermaid
flowchart TD
    A["创意 + 方向<br/>类型/维度/画风/引擎（可 auto）"] --> B["GameDirectionAdvisor<br/>尊重锁定项"]
    B --> C["Planner（只读）<br/>产出 StorySpec + 实现计划"]
    C --> D["宿主 StoryPipeline<br/>校验 · 模拟 · 编译 · 生成路线"]
    D --> E["Implementer（写工作区）<br/>starter + 运行时 + 场景 + 素材 + 构建"]
    E --> F["Reviewer（只读）<br/>spec 一致性 · 叙事逻辑 · 表现 · 证据"]
    F --> G["宿主门禁<br/>构建/素材/剧情/试玩 v2"]
    G -- 修复 --> E
    G --> H["可玩工程"]
```

新增组件只有两个：**StoryPipeline**（确定性，宿主）与**验收扩展**（试玩 v2 + 剧情门禁）。三角色职责不变，只是 Planner/Reviewer 的契约里多了剧情维度。

## 4. StorySpec

存放于项目内 `.noobi/story.json`，是唯一事实源；**只含数据，不可执行**。渲染层、编译器、模拟器都从它派生。

### 4.1 完整示例

```jsonc
{
  "schemaVersion": 1,
  "start": "scene-archive",
  "meta": {
    "title": "灯塔关灯之前",
    "logline": "深夜档案室里，三个人对同一盏灯给出三种说法。",
    "genre": "mystery",
    "tone": "冷峻、潮湿、压抑",
    "language": "zh-CN",
    "targetMinutes": 15
  },
  "presentation": {
    "dimension": "3d",
    "perspective": "third-person",
    "artStyle": "low-poly-noir",
    "camera": "follow"
  },
  "cast": [
    {
      "id": "lin",
      "name": "林晚晴",
      "role": "witness",
      "portrait": {
        "base": "public/assets/images/lin.png",
        "expressions": { "normal": "public/assets/images/lin.png" }
      },
      "model3d": { "glb": "public/assets/models/lin.glb", "clips": { "idle": "idle", "walk": "walk" } },
      "persona": { "goal": "把记录写完", "secret": "她划掉了值班表上的名字" },
      "relationships": [
        { "to": "shen", "kind": "distrust", "value": 2 },
        { "to": "zhou", "kind": "protect", "value": 1 }
      ]
    }
  ],
  "scenes": [
    {
      "id": "archive",
      "name": "档案室",
      "background": "public/assets/images/archive.png",
      "layout": { "kind": "room", "bounds": [12, 3, 10], "spawn": [0, 0, 3] },
      "props": [
        { "id": "desk", "shape": "box", "size": [1.6, 0.8, 0.8], "at": [2, 0.4, -1] }
      ],
      "interactables": [
        { "id": "inspect-desk", "target": "desk", "node": "inspect-ledger", "label": "检查值班桌" }
      ]
    }
  ],
  "variables": [
    { "id": "trust_shen", "type": "int", "initial": 0 }
  ],
  "clues": [
    {
      "id": "ledger",
      "name": "被涂改的值班记录",
      "description": "十九点十二分那一栏被划掉后重写。",
      "requires": [],
      "proves": ["shen-lied"],
      "asset": "public/assets/images/ledger.png"
    }
  ],
  "nodes": [
    { "id": "scene-archive", "type": "scene", "scene": "archive", "next": "open-1" },
    { "id": "open-1", "type": "dialogue", "speaker": "lin", "text": "灯灭了四十分钟，没有人报警。", "next": "ask-choice" },
    {
      "id": "ask-choice",
      "type": "choice",
      "prompt": "你怎么问？",
      "options": [
        { "id": "press", "text": "直接质问", "effects": [{ "add": "trust_shen", "value": -1 }], "next": "press-1" },
        { "id": "empathize", "text": "先安抚", "next": "empathize-1" }
      ]
    },
    { "id": "press-1", "type": "dialogue", "speaker": "lin", "text": "你在怀疑我。", "next": "inspect-ledger" },
    { "id": "empathize-1", "type": "dialogue", "speaker": "lin", "text": "……谢谢。", "next": "inspect-ledger" },
    {
      "id": "inspect-ledger",
      "type": "inspect",
      "target": "desk",
      "effects": [{ "clue": "ledger" }],
      "next": "present-1"
    },
    {
      "id": "present-1",
      "type": "present",
      "clue": "ledger",
      "target": "shen",
      "onMatch": "shen-caught",
      "onMismatch": "shen-deflect"
    },
    { "id": "shen-caught", "type": "dialogue", "speaker": "shen", "text": "……你查得比我快。", "next": "end-true" },
    { "id": "shen-deflect", "type": "dialogue", "speaker": "shen", "text": "这不能说明什么。", "next": "end-cold" },
    { "id": "end-true", "type": "ending", "ending": "true-end" },
    { "id": "end-cold", "type": "ending", "ending": "cold-end" }
  ],
  "endings": [
    { "id": "true-end", "name": "灯重新亮起", "summary": "证据链闭合。" },
    { "id": "cold-end", "name": "沉默的海", "summary": "记录没有写完。" }
  ],
  "playtest": {
    "routeHints": [
      { "id": "route-trust", "preferEnding": "true-end" },
      { "id": "route-cold", "preferEnding": "cold-end" }
    ]
  }
}
```

### 4.2 字段与约束

| 字段 | 说明 | 约束 |
| --- | --- | --- |
| `start` | 起始节点 | 必须存在 |
| `meta` | 标题、一句话简介、题材、语气、语言、目标时长 | 标题/简介必填 |
| `presentation` | 维度、视角、画风、镜头 | 维度 ∈ 2d / 2.5d / 3d |
| `cast` | 角色、立绘、GLB、动机与关系 | ≤ 6；id 唯一 |
| `scenes` | 场景、背景、房间尺寸、道具、可交互物 | ≤ 6 |
| `variables` | 布尔/整数/字符串状态 | id 唯一、初值类型匹配 |
| `clues` | 线索、依赖、能证明的命题、素材 | ≤ 12；依赖必须可满足 |
| `nodes` | 8 类节点：scene / dialogue / choice / inspect / present / branch / ending | ≤ 120 |
| `endings` | 结局 | 2–4 个，每个都被 ending 节点引用 |
| `playtest.routeHints` | 期望覆盖的结局 | 可选，宿主据此生成路线 |

节点类型：

- `scene`：切换场景，`next`；
- `dialogue`：`speaker` + `text` + `next`；
- `choice`：2–6 个选项，选项可带 `requires` / `effects` / `next`；
- `inspect`：检查某个 target，进入即应用 `effects`（常用于给线索）；
- `present`：出示线索给 NPC，命中走 `onMatch`，否则 `onMismatch`；
- `branch`：`cases[]` 按序求值 + `otherwise`；
- `ending`：终止，引用 `endings[].id`。

条件 AST（禁止字符串表达式与 `eval`）：

```jsonc
{ "all": [ { "clue": "ledger" }, { "var": "trust_shen", "op": "gte", "value": 1 } ] }
```

支持 `all` / `any` / `not` / `var`(eq,ne,gt,gte,lt,lte) / `clue` / `visited`。

效果：`{ "set": id, "value": v }`、`{ "add": id, "value": n }`、`{ "clue": id }`、`{ "scene": id }`。

### 4.3 预算

节点 ≤ 120、角色 ≤ 6、场景 ≤ 6、线索 ≤ 12、结局 2–4、单节点选项 ≤ 6、spec ≤ 128KB、台词总字数 ≤ 12000。超限直接判 Planner 失败并要求收敛。

## 5. 编译与运行时

### 5.1 宿主 StoryPipeline

1. **校验**：结构、引用、图可达性、死端、结局覆盖、线索可取得、条件自洽、预算。
2. **模拟**：纯状态机按路线推进，产出「节点 → 线索 → 结局」；同时作为验收基准与路线生成器。
3. **编译**：
   - Web：StorySpec → ink 源码 → `inkjs.Compiler` → `story.ink.json`；
   - Godot（Phase 3）：StorySpec → `story.runtime.json`，由宿主提供的 GDScript 运行时解释。
4. **生成试玩基线**：每条 routeHint 生成一条 `.noobi/playtest.json` v2 路线。

编译失败或校验失败一律视为 spec 问题，回同一 Planner 线程修复（≤2 次），不进入 Implementer。

### 5.2 运行时胶水层（宿主所有）

```ts
interface StoryRuntime {
  advance(): Snapshot;
  choose(optionId: string): Snapshot;
  inspect(targetId: string): Snapshot;
  present(clueId: string, targetId: string): Snapshot;
  snapshot(): Snapshot;
  save(): string;
  load(json: string): Snapshot;
}
```

`Snapshot` 暴露：`specHash`、`nodeId`、`sceneId`、`endingId`、`vars`、`clues`、`choices`、`visited`、`tick`。

- Web 侧用 inkjs 承载状态机与存读档，胶水层只暴露上面 7 个方法；
- Godot 侧用同一接口的 GDScript 实现（解释 `story.runtime.json`）；
- 探针：`window.__XIUPLAY_STORY__ = snapshot`，只读，不提供任何修改入口。

## 6. 表现适配器

| 适配器 | 技术 | 形态 | 复用 |
| --- | --- | --- | --- |
| `web-2d-vn` | DOM/CSS + 图片 | 视觉小说 + 可点热区 | 图片生成、素材工单、现有 VN 资产 |
| `web-2.5d` | Three.js 正交相机 + 分层贴片 | 固定机位、视差、热区射线 | 3D 渲染、GLB 加载 |
| `web-3d` | Three.js + GLB + DOM 覆盖层 | 第三人称/第一人称探索、接近或射线交互 | `noobi_model3d_generate`、AnimationMixer |
| `godot-3d` | Godot 4 + GDScript 运行时 | 同 spec 的第二引擎出口 | Godot 导入/导出/验收 |

2.5D 定义为「正交/固定机位 + 2–3 层深度贴片 + 视差/横移 + 射线热区」，无自由物理；房间由 spec 程序化装配（盒体/柱体 + 关键道具 GLB + 灯光），角色走 GLB。对话框统一为 DOM 覆盖层（Godot 用 Web export + DOM 外壳）。

## 7. Agent 职责

| 角色 | 改造 |
| --- | --- |
| Planner | 额外产出 `<story_spec>` JSON 与资产清单；声明维度/视角/画风（锁定项不可改）；只读 |
| 宿主 | 校验→模拟→编译→生成路线；失败回 Planner 修复；把 spec 摘要注入 Implementer |
| Implementer | 从宿主 starter 出发接运行时与探针；按 spec id 装配场景/角色/线索 UI；生成素材并登记 |
| Reviewer | 四张清单：spec 一致性、叙事逻辑、表现层、路线证据 |
| Repair | 传入校验错误、模拟差异、路线失败断言；禁止「文字承诺」式修复 |

提示词注入点仍是 `buildAgentProductionContracts`，按 `mode=story` 条件追加剧情契约。

## 8. 自动验收

### 8.1 试玩清单 v2（向后兼容 v1）

```jsonc
{
  "schemaVersion": 2,
  "engine": "web",
  "entrypoint": { "path": "dist/index.html", "readyTimeoutMs": 20000 },
  "routes": [
    {
      "id": "route-trust",
      "steps": [
        { "action": "start" },
        { "action": "inspect", "target": "desk", "expectClue": "ledger" },
        { "action": "choice", "optionId": "press" },
        { "action": "present", "clue": "ledger", "target": "shen" },
        { "action": "advance", "untilNode": "end-true" },
        { "assert": { "kind": "ending-reached", "endingId": "true-end" } }
      ]
    }
  ],
  "success": []
}
```

新增观测：`story-state`、`choice-available`、`clue-acquired`、`ending-reached`、`scene-visible`。

### 8.2 宿主门禁

| 门禁 | 判据 |
| --- | --- |
| `STORY_SPEC` | 结构/引用/图/线索/预算通过 |
| `STORY_SIMULATION` | 声明路线终点与线索集合与模拟器一致 |
| `STORY_PROBE` | 构建产物暴露探针，`specHash` 与 `.noobi/story.json` 一致 |
| `STORY_ROUTES` | ≥2 条路线通过；覆盖 ≥2 结局或 1 个关键分歧 + 1 结局 |
| `STORY_COVERAGE` | 有台词角色有立绘/模型、场景有背景/房间、线索有资产或文本化 |
| `STORY_PERF`（3D） | 三角面 ≤150k、draw call ≤250、首屏 ≤10–20MB、加载 ≤8s |

`mode=generic` 时剧情项标记 `skipped`，不影响现有项目与评分。

## 9. 技术选型

| 方案 | 许可/体量 | 结论 |
| --- | --- | --- |
| ink + inkjs 2.4.0 | MIT，运行时约 127KB（gzip 31KB），零依赖，TS 类型 | **Web 剧情运行时首选**（[npm](https://www.npmjs.com/package/inkjs)、[README](https://github.com/y-lohse/inkjs/blob/master/README.md)） |
| Monogatari 2.8.1 | MIT，2.63MB（gzip 836KB） | 仅作可选 2D VN 皮肤，不做核心（无 3D、无自由移动、状态内省弱） |
| Three.js 0.185 | MIT，已内置 | **Web 2.5D/3D 渲染层** |
| Godot 4 | MIT | **第二引擎适配器**（Phase 3） |
| Dialogic 2.0-alpha-20 | MIT，Alpha | 暂不作为依赖 |
| Dialogue Manager 4.2.0 | MIT，活跃 | Godot 可选导出目标 |
| Yarn Spinner | MIT | 排除（无官方 JS runtime） |

关键取舍：Monogatari 会把产品锁死在 VN 形态；inkjs + Three.js 组合最贴合「叙事状态机 + 空间交互」；Godot 侧因 inkgd 维护停滞，改用宿主自带 JSON 运行时，保证与模拟器同语义。Three.js 无内置胶囊碰撞器，3D 探索用 AABB/`Box3` 足够，确需时再引入 three-mesh-bvh 或 Rapier。

## 10. 阶段计划

| 阶段 | 周期 | 交付 | 验收 |
| --- | --- | --- | --- |
| P0 规格与工具链 | 1 周 | StorySpec schema、校验器、模拟器、ink 编译器、manifest v2 解析器 | `npm run verify` 绿；样例 spec 可编译；模拟器与 inkjs 在 golden 路线一致 |
| P1 2D 端到端 | 1.5–2 周 | `web-2d-vn` starter、方向 UI、Pipeline、剧情门禁、试玩 v2 | 一句创意 → ≥3 角色/≥2 场景/≥6 线索/≥2 结局；2 条路线 pass；通用路径零回归 |
| P2 3D 探索 | 2 周 | `web-3d` starter、房间装配、第三人称、射线交互、3D 断言 | 可探索房间、≥2 NPC、≥3 交互物、2 结局；预算达标 |
| P3 2.5D + Godot | 1.5–2 周 | `web-2.5d`、`godot-3d` + GDScript 运行时 | 同一 spec 在两引擎跑通同样路线 |
| P4 质量收尾 | 1 周 | Reviewer 清单、黄金样例、文档、CI 夹具、打包修正 | 3 个黄金样例全绿；新增用例 ≥80 |

工作量合计 36–42 人日；2 人约 6–7 周，3 人约 4–5 周。

## 11. 风险

| 风险 | 对策 |
| --- | --- |
| LLM 产出的 spec 不自洽 | schema + 静态校验 + 模拟器 + 2 次修复上限 + 模板兜底 |
| ink 与模拟器语义漂移 | golden 路线对照；超阈值切 JSON 运行时（胶水层不变） |
| 3D 隐藏窗口性能 | 已实测 WebGL2 可用；固定低分辨率、关阴影/后处理、`backgroundThrottling:false` |
| 3D 素材观感偏低模 | 明确定位；配置 3D API 时走 API；模板内置灯光/色调补偿 |
| 试玩脆弱 | 状态断言优先、确定性等待、路线级重试 1 次 |
| 范围膨胀 | 明确非目标；预算硬上限 |

## 12. 目录与文件

| 文件 | 作用 |
| --- | --- |
| `src/shared/storySpec.ts` | StorySpec 类型、预算、结构校验、条件求值、效果应用 |
| `src/main/storySimulator.ts` | 图分析、路线模拟、路线规划 |
| `src/main/storyCompiler.ts`（P0 后续） | StorySpec → ink / runtime.json |
| `src/main/storySpecStore.ts`（P0 后续） | `.noobi/story.json` 原子读写与哈希 |
| `src/main/templates/story-web-2d|3d`（P1/P2） | starter、胶水层、探针 |
| `docs/STORY_GAME_PLAN.md` | 本文件 |
