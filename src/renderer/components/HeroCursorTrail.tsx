import { useEffect, useRef } from 'react';

/**
 * Digital cursor trail for the home hero.
 *
 * The spec asks for a restrained surprise, not a rain effect: a few translucent
 * `0 1 + > ·` glyphs drift a short distance and fade within about a second, and
 * only when the pointer actually moves. It sits above the sky artwork and below
 * the content, never intercepts input, and stays off for touch devices and
 * reduced-motion users.
 */

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  lifeMs: number;
  glyph: string;
  size: number;
  color: string;
}

const GLYPHS = ['0', '1', '+', '>', '·', '{', '}'] as const;
/** Signal violet and lavender mist — the only two colours allowed here. */
const COLORS = ['#af50ff', '#e1bdff'] as const;

/** Movement (px) required between spawns; keeps density low and deliberate. */
const SPAWN_DISTANCE = 26;
const MAX_PARTICLES = 26;
const MIN_LIFE_MS = 500;
const MAX_LIFE_MS = 1_000;

export function HeroCursorTrail({ active }: { active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Desktop pointers only: a touch tap must not stamp a trail.
    const finePointer = window.matchMedia('(pointer: fine)');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!finePointer.matches || reducedMotion.matches) return;

    const context = canvas.getContext('2d');
    if (!context) return;

    const particles: Particle[] = [];
    let frame = 0;
    let lastX: number | null = null;
    let lastY: number | null = null;
    let width = 0;
    let height = 0;

    const resize = (): void => {
      const ratio = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.floor(width * ratio));
      canvas.height = Math.max(1, Math.floor(height * ratio));
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const paint = (now: number): void => {
      context.clearRect(0, 0, width, height);
      for (let index = particles.length - 1; index >= 0; index -= 1) {
        const particle = particles[index]!;
        const progress = (now - particle.born) / particle.lifeMs;
        if (progress >= 1) {
          particles.splice(index, 1);
          continue;
        }
        // Slight drift keeps it reading as drifting code rather than a stamp.
        particle.x += particle.vx;
        particle.y += particle.vy;
        // Fade fast enough to read as a trail, not as debris.
        context.globalAlpha = Math.max(0, 0.5 * (1 - progress) ** 1.6);
        context.fillStyle = particle.color;
        context.font = `${particle.size}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        context.fillText(particle.glyph, particle.x, particle.y);
      }
      context.globalAlpha = 1;
    };

    const tick = (now: number): void => {
      frame = 0;
      if (document.hidden) return;
      paint(now);
      // Keep animating while anything is still fading out.
      if (particles.length > 0) frame = requestAnimationFrame(tick);
    };

    const schedule = (): void => {
      if (frame === 0) frame = requestAnimationFrame(tick);
    };

    const onMove = (event: PointerEvent): void => {
      if (event.pointerType !== 'mouse') return;
      const rect = canvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      if (x < 0 || y < 0 || x > rect.width || y > rect.height) {
        lastX = null;
        lastY = null;
        return;
      }
      if (lastX === null || lastY === null) {
        lastX = x;
        lastY = y;
        return;
      }
      // Distance-gated: tiny jitters emit nothing.
      if (Math.hypot(x - lastX, y - lastY) < SPAWN_DISTANCE) return;
      lastX = x;
      lastY = y;
      if (particles.length < MAX_PARTICLES) {
        particles.push({
          x: x + (Math.random() - 0.5) * 10,
          y: y + (Math.random() - 0.5) * 10,
          vx: (Math.random() - 0.5) * 0.18,
          vy: -0.10 - Math.random() * 0.14,
          born: performance.now(),
          lifeMs: MIN_LIFE_MS + Math.random() * (MAX_LIFE_MS - MIN_LIFE_MS),
          glyph: GLYPHS[Math.floor(Math.random() * GLYPHS.length)]!,
          size: 9 + Math.floor(Math.random() * 5),
          color: COLORS[Math.floor(Math.random() * COLORS.length)]!,
        });
      }
      schedule();
    };

    const onLeave = (): void => {
      lastX = null;
      lastY = null;
    };

    const onVisibility = (): void => {
      if (document.hidden) {
        if (frame !== 0) cancelAnimationFrame(frame);
        frame = 0;
      } else if (particles.length > 0) {
        schedule();
      }
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerleave', onLeave);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [active]);

  if (!active) return null;
  return <canvas ref={canvasRef} className="hero-cursor-trail" aria-hidden="true" />;
}
