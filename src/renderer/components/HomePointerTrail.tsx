import { useEffect, useRef } from 'react';

const TRAIL_LIFETIME = 648;
const FADE_TIME = 500;
const RIPPLE_LIFETIME = 420;
const COLORS = ['#b168ff', '#c491ff', '#a875ff', '#d7a3ff', '#ffc9ee', '#fff6ff', '#d0a0ff', '#ffe5aa'];
const STREAKS = [
  { offset: -6, width: 2, color: '#c18bff', dash: [36, 14] },
  { offset: 4, width: 2.5, color: '#fff1ff', dash: [55, 9] },
  { offset: 9, width: 1.5, color: '#ffc8f0', dash: [18, 23] },
];
const ARROW = [
  'X', 'XX', 'XXX', 'XXXX', 'XXXXX', 'XXXXXX', 'XXXXXXX',
  'XXXXXXXX', 'XXXXXXXXX', 'XXXXXXXXXX', 'XXXXXXXXXXX',
  'XXXXXXXXXXXX', 'XXXXXXX', 'XXX XXX', 'XX   XXX', 'X    XXX', '      XX',
];
const DIGITS = [
  '111101101101111', '010110010010111', '111001111100111', '111001111001111',
  '101101111001001', '111100111001111', '111100111101111', '111001010010010',
  '111101111101111', '111101111001111',
];

interface Point {
  x: number;
  y: number;
  time: number;
  speed: number;
}

interface Particle extends Point {
  dx: number;
  dy: number;
  size: number;
  color: string;
  lifetime: number;
  rotation: number;
  shape?: 'star' | 'dot' | 'cross';
  digit?: string;
}

export function HomePointerTrail() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const dashboard = canvas?.parentElement;
    const brush = canvas?.getContext('2d');
    if (!canvas || !dashboard || !brush) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const stars = [...dashboard.querySelectorAll('.home-sky-star')];
    const path: Point[] = [];
    const particles: Particle[] = [];
    const ripples: Point[] = [];
    let lastMovement = 0;
    let frame: number | undefined;
    let cursor: Point | undefined;
    let showArrow = false;
    let strength = 1;
    let targetStrength = 1;
    let lastEmission = 0;
    let lastDigit = 0;
    let width = 0;
    let height = 0;

    const resize = () => {
      ({ width, height } = canvas.getBoundingClientRect());
      const scale = Math.min(devicePixelRatio, 2);
      canvas.width = Math.ceil(width * scale);
      canvas.height = Math.ceil(height * scale);
      brush.setTransform(scale, 0, 0, scale, 0, 0);
    };

    const draw = (now: number) => {
      frame = undefined;
      strength += (targetStrength - strength) * 0.25;
      brush.clearRect(0, 0, width, height);
      const idle = Math.max(0, now - lastMovement);
      if (idle >= FADE_TIME) path.length = 0;
      while (path[0] && now - path[0].time >= TRAIL_LIFETIME) path.shift();
      while (particles[0] && now - particles[0].time >= FADE_TIME) particles.shift();
      while (ripples[0] && now - ripples[0].time >= RIPPLE_LIFETIME) ripples.shift();

      let travelled = 0;
      brush.lineCap = 'butt';
      for (let index = 1; index < path.length; index++) {
        const previous = path[index - 1];
        const point = path[index];
        const age = Math.max(0, now - point.time);
        const duration = 99 + point.speed * 549;
        const fade = Math.max(0, 1 - age / duration) ** 1.4 * Math.max(0, 1 - idle / FADE_TIME);
        if (point.time - previous.time > 95 || fade < 0.01) continue;
        const dx = point.x - previous.x;
        const dy = point.y - previous.y;
        const length = Math.hypot(dx, dy);
        if (!length) continue;
        brush.beginPath();
        brush.moveTo(previous.x, previous.y);
        brush.lineTo(point.x, point.y);
        brush.lineWidth = 1.5 + fade * 4.2;
        brush.globalAlpha = strength * fade * 0.43;
        brush.strokeStyle = '#a968fa';
        brush.stroke();
        brush.lineWidth = 0.675 + fade * 1.8;
        brush.globalAlpha = strength * fade * 0.74;
        const pink = 1 - Math.min(1, age / TRAIL_LIFETIME);
        brush.strokeStyle = `rgb(${Math.round(187 + 68 * pink)} ${Math.round(126 + 97 * pink)} ${Math.round(255 - 5 * pink)})`;
        brush.stroke();
        for (const streak of STREAKS) {
          const offset = streak.offset * (0.3 + point.speed * 0.7);
          const ox = -dy * offset / length;
          const oy = dx * offset / length;
          brush.beginPath();
          brush.moveTo(previous.x + ox, previous.y + oy);
          brush.lineTo(point.x + ox, point.y + oy);
          brush.setLineDash(streak.dash);
          brush.lineDashOffset = -travelled;
          brush.lineWidth = streak.width * (0.4 + fade * 0.6);
          brush.globalAlpha = strength * fade * (0.24 + point.speed * 0.64);
          brush.strokeStyle = streak.color;
          brush.stroke();
        }
        brush.setLineDash([]);
        travelled += length;
      }

      for (const particle of particles) {
        const age = Math.max(0, now - particle.time) / particle.lifetime;
        if (age >= 1) continue;
        const x = Math.round(particle.x + particle.dx * age);
        const y = Math.round(particle.y + particle.dy * age);
        brush.globalAlpha = strength * (1 - age) ** 1.5 * 0.86;
        brush.fillStyle = particle.color;
        if (particle.digit) {
          brush.save();
          brush.translate(x, y);
          brush.rotate(particle.rotation * (0.3 + age));
          const pixel = particle.size * (1 - age * 0.6) / 5;
          brush.shadowColor = '#b66aff';
          brush.shadowBlur = 4;
          for (let index = 0; index < particle.digit.length; index++) {
            if (particle.digit[index] === '1') brush.fillRect((index % 3 - 1) * pixel, (Math.floor(index / 3) - 2) * pixel, pixel, pixel);
          }
          brush.restore();
        } else if (particle.shape === 'star') {
          const r = particle.size * (1 - age * 0.6);
          brush.beginPath();
          for (let i = 0; i < 8; i++) {
            const angle = i * Math.PI / 4;
            const radius = i % 2 ? r * 0.26 : r;
            brush.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
          }
          brush.closePath();
          brush.fill();
        } else if (particle.shape === 'cross') {
          brush.fillRect(x - particle.size, y - 1, particle.size * 2, 2);
          brush.fillRect(x - 1, y - particle.size, 2, particle.size * 2);
        } else if (particle.shape === 'dot') {
          brush.globalAlpha *= 0.35;
          brush.beginPath();
          brush.arc(x, y, 3, 0, Math.PI * 2);
          brush.fill();
          brush.globalAlpha = strength * (1 - age);
          brush.fillRect(x - 1, y - 1, 2, 2);
        } else {
          brush.fillRect(x, y, particle.size, particle.size);
        }
      }

      for (const ripple of ripples) {
        const age = Math.max(0, now - ripple.time) / RIPPLE_LIFETIME;
        brush.beginPath();
        brush.arc(ripple.x, ripple.y, 5 + age * 40, 0, Math.PI * 2);
        brush.lineWidth = 2.5 - age * 1.7;
        brush.globalAlpha = (1 - age) ** 1.6 * 0.85 * strength;
        brush.strokeStyle = '#c18aff';
        brush.shadowColor = '#c18aff';
        brush.shadowBlur = 6;
        brush.stroke();
        brush.shadowBlur = 0;
      }

      brush.globalAlpha = 1;
      if (cursor && showArrow) {
        brush.save();
        brush.translate(cursor.x, cursor.y);
        brush.scale(1.65, 1.65);
        brush.shadowColor = '#ac65ff';
        brush.shadowBlur = 8;
        brush.fillStyle = '#9956df';
        for (let row = 0; row < ARROW.length; row++) {
          // Merge contiguous pixels so the halo follows the silhouette.
          for (const run of ARROW[row].matchAll(/X+/g)) {
            brush.fillRect(run.index! - 0.85, row - 0.85, run[0].length + 1.7, 2.7);
          }
        }
        brush.shadowBlur = 0;
        brush.fillStyle = '#fffaff';
        ARROW.forEach((row, y) => {
          for (const run of row.matchAll(/X+/g)) brush.fillRect(run.index!, y, run[0].length, 1);
        });
        brush.restore();
      }

      if (path.length || particles.length || ripples.length) frame = requestAnimationFrame(draw);
    };

    const follow = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || reducedMotion.matches || !width || !height) return;
      const bounds = canvas.getBoundingClientRect();
      const time = performance.now();
      const x = event.clientX - bounds.left;
      const y = event.clientY - bounds.top;
      const target = event.target instanceof Element ? event.target : null;
      targetStrength = target?.closest('input, textarea, [contenteditable="true"], .home-prompt-card') ? 0.28 : 1;
      showArrow = target !== null && ['auto', 'default', 'none'].includes(getComputedStyle(target).cursor)
        && !target.closest('button, a, input, textarea, select, [contenteditable="true"]');
      dashboard.classList.toggle('has-pixel-cursor', showArrow);

      const previous = cursor;
      const distance = previous ? Math.hypot(x - previous.x, y - previous.y) : 0;
      const speed = previous ? Math.min(1, distance / Math.max(8, time - previous.time) / 1.45) : 0;
      cursor = { x, y, time, speed };
      if (distance >= 1 || !path.length) {
        lastMovement = time;
        path.push(cursor);
        let remaining = Math.min(150, width * 0.18);
        for (let i = path.length - 1; i > 0; i--) {
          const head = path[i];
          const tail = path[i - 1];
          const length = Math.hypot(tail.x - head.x, tail.y - head.y);
          if (length > remaining) {
            const fraction = remaining / length;
            path[i - 1] = { ...tail, x: head.x + (tail.x - head.x) * fraction, y: head.y + (tail.y - head.y) * fraction };
            path.splice(0, i - 1);
            break;
          }
          remaining -= length;
        }
      }

      if (previous && distance > 2 && time - lastEmission >= 45 - speed * 28) {
        lastEmission = time;
        for (let index = 0; index < 3 * (2 + Math.floor(speed * 4)); index++) {
          const spread = 16 + speed * 32;
          const digit = targetStrength === 1 && time - lastDigit > 75 && Math.random() < 0.27
            ? DIGITS[Math.floor(Math.random() * DIGITS.length)] : undefined;
          if (digit) lastDigit = time;
          const ux = (x - previous.x) / distance;
          const uy = (y - previous.y) / distance;
          const back = 6 + Math.random() * 28;
          const side = (Math.random() - 0.5) * 44;
          const roll = Math.random();
          particles.push({
            lifetime: 300 + Math.random() * 200, rotation: (Math.random() - 0.5) * 1.4,
            shape: roll < 0.09 ? 'star' : roll < 0.17 ? 'cross' : roll < 0.33 ? 'dot' : undefined,
            ...cursor, x: x + (Math.random() - 0.5) * spread, y: y + (Math.random() - 0.5) * spread,
            dx: -ux * back - uy * side, dy: -uy * back + ux * side - 5,
            size: digit ? 12 + Math.floor(Math.random() * 7) : 3 + Math.floor(Math.random() * 6), color: digit ? '#fff1ff' : COLORS[Math.floor(Math.random() * COLORS.length)], digit,
          });
        }
        if (particles.length > 480) particles.splice(0, particles.length - 480);
      }

      const nearby = stars.map((star) => {
        const rect = star.getBoundingClientRect();
        return Math.hypot(rect.x + rect.width / 2 - event.clientX, rect.y + rect.height / 2 - event.clientY) < 90;
      });
      stars.forEach((star, index) => star.classList.toggle('is-near-pointer', nearby[index]));
      if (frame === undefined) frame = requestAnimationFrame(draw);
    };

    const click = (event: MouseEvent) => {
      if (event.detail === 0 || reducedMotion.matches || !width || !height) return;
      const bounds = canvas.getBoundingClientRect();
      const point = { x: event.clientX - bounds.left, y: event.clientY - bounds.top, time: performance.now(), speed: 0 };
      ripples.push(point);
      if (ripples.length > 6) ripples.shift();
      for (let index = 0; index < 16; index++) {
        const angle = (index + Math.random() * 0.5) / 16 * Math.PI * 2;
        const distance = 20 + Math.random() * 35;
        particles.push({
          ...point, lifetime: 300 + Math.random() * 200, rotation: 0, dx: Math.cos(angle) * distance, dy: Math.sin(angle) * distance,
          size: 3 + Math.floor(Math.random() * 6), color: COLORS[index % COLORS.length],
        });
      }
      if (particles.length > 480) particles.splice(0, particles.length - 480);
      if (frame === undefined) frame = requestAnimationFrame(draw);
    };

    const clear = () => {
      cursor = undefined;
      showArrow = false;
      path.length = 0;
      particles.length = 0;
      ripples.length = 0;
      dashboard.classList.remove('has-pixel-cursor');
      stars.forEach((star) => star.classList.remove('is-near-pointer'));
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      brush.clearRect(0, 0, width, height);
    };

    const observer = new ResizeObserver(resize);
    resize();
    observer.observe(dashboard);
    dashboard.addEventListener('pointermove', follow, { passive: true });
    dashboard.addEventListener('click', click, { capture: true, passive: true });
    dashboard.addEventListener('pointerleave', clear);
    window.addEventListener('blur', clear);
    reducedMotion.addEventListener('change', clear);
    return () => {
      observer.disconnect();
      dashboard.removeEventListener('pointermove', follow);
      dashboard.removeEventListener('click', click, true);
      dashboard.removeEventListener('pointerleave', clear);
      window.removeEventListener('blur', clear);
      reducedMotion.removeEventListener('change', clear);
      clear();
    };
  }, []);

  return <canvas ref={canvasRef} className="home-pointer-trail" aria-hidden="true" />;
}
