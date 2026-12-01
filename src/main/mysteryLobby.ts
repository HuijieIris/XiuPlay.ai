export const lobbyScript = `
export function makeLobby() {
  const room = document.getElementById('lobby-map');
  const hint = document.getElementById('lobby-hint');
  const targets = {
    desk: { x: 50, y: 37, label: '调查登记簿' },
    yan: { x: 23, y: 56, label: '和程砚私聊' },
    qiao: { x: 78, y: 34, label: '质询乔宁' },
  };
  const keys = new Set();
  const movement = {
    ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0],
    ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1],
  };
  const player = { x: 50, y: 86 };
  const elements = Object.fromEntries(
    [...room.querySelectorAll('[data-actor]')].map(element => [element.dataset.actor, element]),
  );
  let actions = {};
  let destination;
  let pending;
  let evidence = false;
  let time = 0;
  let lastFrame;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  function draw(element, point, moving, direction) {
    element.style.left = point.x + '%';
    element.style.top = point.y + '%';
    element.style.zIndex = String(Math.round(point.y));
    element.classList.toggle('walking', moving);
    if (direction) element.dataset.facing = direction;
  }
  function walk(point, target, maxStep) {
    const length = distance(point, target);
    const amount = length ? Math.min(1, maxStep / length) : 0;
    point.x += (target.x - point.x) * amount;
    point.y += (target.y - point.y) * amount;
  }
  function nearby() {
    return Object.keys(actions).sort((a, b) => distance(player, targets[a]) - distance(player, targets[b]))
      .find(id => distance(player, targets[id]) <= 11);
  }
  function interact(id) {
    const action = actions[id];
    if (!action) return;
    pending = destination = undefined;
    action();
  }
  function frame(now) {
    const elapsed = lastFrame === undefined ? 0 : Math.min((now - lastFrame) / 1000, 0.05);
    lastFrame = now;
    if (!room.hidden) {
      time += elapsed;
      let dx = 0;
      let dy = 0;
      for (const key of keys) {
        dx += movement[key][0];
        dy += movement[key][1];
      }
      const before = { ...player };
      if (dx || dy) {
        const length = Math.hypot(dx, dy);
        player.x += dx / length * elapsed * 45;
        player.y += dy / length * elapsed * 45;
      } else if (destination) {
        walk(player, pending ? targets[pending] : destination, elapsed * 47);
      }
      player.x = clamp(player.x, 8, 92);
      player.y = clamp(player.y, 24, 91);
      draw(elements.player, player, distance(before, player) > 0.01, Math.sign(player.x - before.x));
      const oldYan = targets.yan.x;
      const idleX = evidence ? 25 : 24 + 8 * Math.sin(time * 1.25);
      targets.yan.x = idleX;
      const oldQiao = { ...targets.qiao };
      if (evidence) walk(targets.qiao, { x: 58, y: 49 }, elapsed * 23);
      draw(elements.yan, targets.yan, !evidence, Math.sign(targets.yan.x - oldYan));
      draw(elements.qiao, targets.qiao, distance(oldQiao, targets.qiao) > 0.01, Math.sign(targets.qiao.x - oldQiao.x));
      draw(elements.desk, targets.desk, false, 0);
      const near = nearby();
      if (pending && distance(player, targets[pending]) <= 9) interact(pending);
      else {
        const instruction = near
          ? '按 E · ' + targets[near].label
          : evidence ? '带着登记簿去找程砚，或等乔宁走过来。' : '靠近前台调查登记簿。';
        if (hint.textContent !== instruction) hint.textContent = instruction;
      }
    }
    requestAnimationFrame(frame);
  }

  room.addEventListener('pointerdown', event => {
    if (event.target.closest('button')) return;
    const bounds = room.getBoundingClientRect();
    pending = undefined;
    destination = {
      x: clamp((event.clientX - bounds.left) / bounds.width * 100, 8, 92),
      y: clamp((event.clientY - bounds.top) / bounds.height * 100, 24, 91),
    };
  });
  for (const id of Object.keys(targets)) {
    elements[id].addEventListener('click', () => {
      if (!actions[id]) return;
      keys.clear();
      pending = id;
      destination = targets[id];
    });
  }
  window.addEventListener('keydown', event => {
    if (room.hidden || event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.code in movement) {
      event.preventDefault();
      pending = destination = undefined;
      keys.add(event.code);
    } else if (event.code === 'KeyE' && !event.repeat) {
      const id = nearby();
      if (id) interact(id);
    }
  });
  window.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', () => keys.clear());
  requestAnimationFrame(frame);
  return {
    show(nextActions, hasEvidence) {
      actions = nextActions;
      evidence = hasEvidence;
      room.hidden = false;
      for (const id of Object.keys(targets)) elements[id].disabled = !actions[id];
    },
    hide() {
      room.hidden = true;
      actions = {};
      pending = destination = undefined;
      keys.clear();
    },
    reset() {
      Object.assign(player, { x: 50, y: 86 });
      Object.assign(targets.qiao, { x: 78, y: 34 });
      time = 0;
    },
  };
}
`;

export const lobbyStyles = `
.lobby-map{position:absolute;inset:0;z-index:100;overflow:hidden;touch-action:manipulation;background:
radial-gradient(ellipse at 23% 31%,#ef9c5960,transparent 26%),
radial-gradient(ellipse at 80% 23%,#426bb760,transparent 29%),
repeating-linear-gradient(90deg,#211c27 0 39px,#322938 40px 42px);
box-shadow:inset 0 0 90px #080713;cursor:crosshair}
.lobby-map::before{content:"";position:absolute;inset:22% 13% 6%;border:4px double #975d67;border-radius:34px;background:radial-gradient(ellipse,#63304c85,#34172a62);pointer-events:none}
.lobby-window{position:absolute;top:4%;height:24%;width:18%;border:4px solid #817caa;border-radius:40% 40% 4px 4px;background:repeating-linear-gradient(125deg,#788cbd36 1px 2px,transparent 3px 9px),linear-gradient(#21254e,#394274);box-shadow:0 0 28px #896ddc78;pointer-events:none}
.lobby-window:first-of-type{left:13%}.lobby-window:nth-of-type(2){right:13%}
.lobby-map [data-actor]{position:absolute;transform:translate(-50%,-80%);display:grid;justify-items:center;gap:3px;padding:0;border:0;color:#fff5ef;background:none;text-align:center;line-height:1.1;white-space:nowrap}
.lobby-map button[data-actor]:not(:disabled){cursor:pointer}.lobby-map button[data-actor]:disabled{cursor:default;opacity:1}
.lobby-map .name{font-size:12px;padding:3px 5px;border-radius:4px;background:#170f21dd}
.lobby-map button:not(:disabled) .name{outline:1px solid #ffc37e;color:#fff0cd}
.actor-body{position:relative;display:block;width:22px;height:34px;border-radius:10px 10px 6px 6px;background:linear-gradient(100deg,#fff3,transparent),var(--coat);border:1px solid #0009;box-shadow:0 11px 12px #07050bcc}
.actor-body::before{content:"";position:absolute;left:3px;top:-12px;width:14px;height:16px;border-radius:55% 50% 45% 45%;background:linear-gradient(#35283a 0 43%,#e0a98d 44%);border:1px solid #141222}
.actor-body::after{content:"";position:absolute;bottom:-8px;left:4px;width:5px;height:10px;background:#261e34;border-radius:2px;box-shadow:9px 0 #261e34}
[data-facing="-1"] .actor-body{transform:scaleX(-1)}.walking .actor-body{animation:lobby-walk .22s ease-in-out infinite alternate}
@keyframes lobby-walk{to{translate:0 -4px;rotate:4deg}}
[data-actor="player"]{--coat:#83c5b0;pointer-events:none}[data-actor="yan"]{--coat:#7d93b7}[data-actor="qiao"]{--coat:#b35874}
[data-actor="desk"] .counter{display:block;width:76px;height:25px;border:2px solid #a56858;border-radius:6px;background:linear-gradient(#946157,#482933);box-shadow:0 6px 0 #2d1920,0 11px 14px #050409}
[data-actor="desk"] .counter::after{content:"";display:block;width:17px;height:12px;margin:4px auto;background:#e8c298;border:1px solid #492b39;transform:rotate(-8deg)}
.lobby-instructions{position:absolute;left:8px;bottom:8px;z-index:120;margin:0;padding:5px 8px;border-radius:6px;background:#140e21eb;pointer-events:none;font-size:12px;color:#fff4eb}
@media(prefers-reduced-motion:reduce){.walking .actor-body{animation:none}}
`;