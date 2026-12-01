import { compileMystery } from './mysteryStory.js';

export type MysteryGame = ReturnType<typeof compileMystery>;

export function mysteryWebFiles(game: MysteryGame, inkRuntime: string, license: string): Record<string, string> {
  return {
    'README.md': '# 女性向悬疑剧情\n\n在 XiuPlay.ai 的项目界面打开「编辑剧情」。构建好的独立网页在 dist/，可以把整个目录部署到静态站点。剧情运行使用 inkjs，许可证在 dist/LICENSE-inkjs.txt。\n',
    'GAME_DESIGN.md': '# 女性向悬疑\n\n调查物件获得线索，选择向谁披露证据，并进入不同结局。\n',
    'dist/index.html': html,
    'dist/game.js': player,
    'dist/game.css': styles,
    'dist/story.json': JSON.stringify(game),
    'dist/ink.js': inkRuntime,
    'dist/LICENSE-inkjs.txt': license,
  };
}

const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>互动悬疑</title><link rel="stylesheet" href="./game.css"></head>
<body><main><header><p id="scene"></p><h1 id="title">载入剧情</h1><p id="logline"></p></header>
<div class="layout"><section aria-label="剧情"><p id="speaker"></p><p id="dialogue" aria-live="polite"></p><div id="options"></div></section>
<aside><h2>线索板</h2><ul id="clues"></ul><p id="relationship"></p></aside></div>
<footer><button id="restart">重新开始</button></footer></main>
<script src="./ink.js"></script><script type="module" src="./game.js"></script></body></html>`;

const player = `
const byId = id => document.getElementById(id);
const write = (id, text) => { byId(id).textContent = text; };
const button = (label, action) => {
  const element = document.createElement('button');
  element.textContent = label;
  element.addEventListener('click', action);
  byId('options').append(element);
};
try {
  const response = await fetch('./story.json', { cache: 'no-store' });
  if (!response.ok) throw new Error('无法打开剧情数据');
  const { spec, ink: compiled, binding } = await response.json();
  let story;
  const start = () => {
    story = new window.inkjs.Story(compiled);
    render(true);
  };
  function render(advance) {
    byId('options').replaceChildren();
    let dialogue;
    let speaker;
    if (advance && story.canContinue) {
      dialogue = story.Continue().trim();
      const tag = story.currentTags?.find(value => value.startsWith('speaker='));
      speaker = spec.cast.find(member => member.id === tag?.slice('speaker='.length))?.name;
    }
    const state = story.variablesState;
    const scene = spec.scenes.find(item => item.id === state.$(binding.system.scene));
    write('scene', scene?.name ?? '');
    if (dialogue !== undefined) {
      write('speaker', speaker ?? '');
      write('dialogue', dialogue);
    }
    const clues = spec.clues.filter(clue => state.$(binding.clueVariables[clue.id]));
    byId('clues').replaceChildren(...(clues.length ? clues : [{name:'尚无线索'}]).map(clue => {
      const row = document.createElement('li');
      const name = document.createElement('strong');
      name.textContent = clue.name;
      row.append(name);
      if (clue.description) {
        const detail = document.createElement('p');
        detail.textContent = clue.description;
        row.append(detail);
      }
      return row;
    }));
    const trust = binding.variables.trust;
    write('relationship', trust ? '信任变化 ' + (state.$(trust) > 0 ? '+' : '') + state.$(trust) : '');
    if (story.canContinue) {
      button('继续', () => render(true));
    } else if (story.currentChoices.length && dialogue) {
      button('查看选择', () => render(false));
    } else if (story.currentChoices.length) {
      for (const choice of story.currentChoices) {
        button(choice.text, () => {
          story.ChooseChoiceIndex(choice.index);
          render(true);
        });
      }
    } else {
      const ending = spec.endings.find(item => item.id === state.$(binding.system.ending));
      if (ending) {
        write('speaker', '结局 · ' + ending.name);
        write('dialogue', ending.summary ?? '');
      }
    }
  }
  document.title = spec.meta.title;
  write('title', spec.meta.title);
  write('logline', spec.meta.logline);
  byId('restart').addEventListener('click', start);
  start();
} catch (error) {
  write('dialogue', error.message);
}
`;

const styles = `
*{box-sizing:border-box}body{margin:0;min-height:100vh;background:radial-gradient(ellipse at 70% 5%,#543344,#201a28 50%,#13131c);color:#f7efef;font:16px/1.7 system-ui,sans-serif}main{max-width:960px;margin:auto;padding:clamp(22px,6vw,76px) 22px}header{border-bottom:1px solid #ad82965c;padding-bottom:24px}h1{font-family:Georgia,"Songti SC",serif;letter-spacing:.08em;font-size:clamp(34px,7vw,70px);margin:0;line-height:1.2}h2{font-size:16px;margin-top:0}#scene,#speaker,#relationship{color:#f5b9c7}#logline{margin-bottom:0;color:#dfc5d0}.layout{display:grid;grid-template-columns:2fr 1fr;gap:20px;margin:22px 0}.layout>section,aside{background:#15131edb;border:1px solid #ad82965c;border-radius:14px;padding:clamp(16px,4vw,30px)}#dialogue{font-size:1.12rem;min-height:4em}#options{display:grid;gap:10px}button{padding:11px 17px;border:1px solid #aa748d;border-radius:8px;background:#482a3f;color:#fff0f5;font:inherit;cursor:pointer;text-align:left}button:hover,button:focus-visible{background:#70405f;outline-offset:3px}ul{padding-left:20px}li p{margin-top:4px;color:#decbd5}@media(max-width:640px){.layout{grid-template-columns:1fr}}
`;