import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, Volume2, VolumeX, Zap } from 'lucide-react';

const SOUND_STORAGE_KEY = 'al_study_tracker_sound_enabled';
const VFX_STORAGE_KEY = 'al_study_tracker_vfx_enabled';

export type SakugaVfxVariant = 'tick' | 'milestone';

export interface TriggerCompletionVfxOptions {
  targetEl?: HTMLElement | null;
  x?: number;
  y?: number;
  color?: string;
  variant?: SakugaVfxVariant;
  title?: string;
  subtitle?: string;
}

interface CelebrationBanner {
  id: string;
  variant: SakugaVfxVariant;
  title: string;
  subtitle?: string;
  color: string;
  comboCount: number;
}

interface SakugaFeedbackContextValue {
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  toggleSound: () => void;
  vfxEnabled: boolean;
  setVfxEnabled: (enabled: boolean) => void;
  toggleVfx: () => void;
  effectiveVfxEnabled: boolean;
  triggerCompletionVfx: (options?: TriggerCompletionVfxOptions) => void;
  emitTabLandingVfx: (
    targetEl?: HTMLElement | null,
    direction?: -1 | 0 | 1,
    color?: string
  ) => void;
  emitButtonBurstVfx: (targetEl?: HTMLElement | null, color?: string) => void;
  emitProgressSparkVfx: (
    x: number,
    y: number,
    color?: string,
    isComplete?: boolean
  ) => void;
  emitToggleSplashVfx: (
    targetEl?: HTMLElement | null,
    checked?: boolean,
    color?: string
  ) => void;
}

const SakugaFeedbackContext = createContext<SakugaFeedbackContextValue | undefined>(undefined);

type CanvasParticle =
  | {
      kind: 'crescent';
      x: number;
      y: number;
      radius: number;
      startAngle: number;
      sweep: number;
      spinSpeed: number;
      thickness: number;
      color: string;
      age: number;
      life: number;
    }
  | {
      kind: 'shard';
      x: number;
      y: number;
      vx: number;
      vy: number;
      size: number;
      rot: number;
      rotSpeed: number;
      color: string;
      age: number;
      life: number;
      drag: number;
    }
  | {
      kind: 'dust';
      x: number;
      y: number;
      vx: number;
      vy: number;
      rStart: number;
      rEnd: number;
      color: string;
      alpha: number;
      age: number;
      life: number;
    }
  | {
      kind: 'wedge';
      x: number;
      y: number;
      angle: number;
      speed: number;
      length: number;
      width: number;
      color: string;
      age: number;
      life: number;
    }
  | {
      kind: 'ring';
      x: number;
      y: number;
      rStart: number;
      rEnd: number;
      lineWidth: number;
      color: string;
      age: number;
      life: number;
      delay: number;
    }
  | {
      kind: 'smear';
      x: number;
      y: number;
      vx: number;
      vy: number;
      length: number;
      thickness: number;
      angle: number;
      color: string;
      age: number;
      life: number;
    };

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
}

function easeOutQuart(t: number): number {
  return 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 4);
}

function getSharedAudioContext(ref: React.MutableRefObject<AudioContext | null>): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!ref.current) {
    try {
      ref.current = new AudioCtx();
    } catch {
      return null;
    }
  }
  if (ref.current.state === 'suspended') {
    ref.current.resume().catch(() => {});
  }
  return ref.current;
}

function playSakugaChime(
  audioCtxRef: React.MutableRefObject<AudioContext | null>,
  variant: SakugaVfxVariant,
  comboCount: number
) {
  const ctx = getSharedAudioContext(audioCtxRef);
  if (!ctx) return;

  try {
    const now = ctx.currentTime;

    if (variant === 'tick') {
      const pentatonicSemitones = [0, 2, 4, 7, 9, 12];
      const step =
        pentatonicSemitones[
          Math.min(Math.max(0, comboCount - 1), pentatonicSemitones.length - 1)
        ];
      const baseFreq = 523.25 * Math.pow(2, step / 12);

      const osc = ctx.createOscillator();
      const harmonic = ctx.createOscillator();
      const gain = ctx.createGain();
      const harmGain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(baseFreq * 0.92, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.12, now + 0.045);

      harmonic.type = 'sine';
      harmonic.frequency.setValueAtTime(baseFreq * 2, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.085, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.13);

      harmGain.gain.setValueAtTime(0.001, now);
      harmGain.gain.linearRampToValueAtTime(0.03, now + 0.01);
      harmGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.09);

      osc.connect(gain);
      harmonic.connect(harmGain);
      gain.connect(ctx.destination);
      harmGain.connect(ctx.destination);

      osc.start(now);
      harmonic.start(now);
      osc.stop(now + 0.14);
      harmonic.stop(now + 0.1);
      return;
    }

    const notes = [523.25, 659.25, 783.99, 1174.66];
    notes.forEach((freq, index) => {
      const start = now + index * 0.068;
      const dur = index === notes.length - 1 ? 0.34 : 0.18;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = index === notes.length - 1 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(index === notes.length - 1 ? 0.09 : 0.07, start + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0008, start + dur);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      osc.stop(start + dur + 0.02);
    });
  } catch {
    // Ignore Web Audio errors on restricted devices
  }
}

export const SakugaFeedbackProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const raw = localStorage.getItem(SOUND_STORAGE_KEY);
      return raw === null ? true : raw === 'true';
    } catch {
      return true;
    }
  });

  const [vfxEnabled, setVfxEnabledState] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const raw = localStorage.getItem(VFX_STORAGE_KEY);
      return raw === null ? true : raw === 'true';
    } catch {
      return true;
    }
  });

  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  const [banner, setBanner] = useState<CelebrationBanner | null>(null);

  const effectiveVfxEnabled = vfxEnabled && !prefersReducedMotion;
  const effectiveVfxRef = useRef(effectiveVfxEnabled);
  effectiveVfxRef.current = effectiveVfxEnabled;

  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  const audioCtxRef = useRef<AudioContext | null>(null);
  const comboRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });
  const bannerTimerRef = useRef<number | null>(null);

  // Shared viewport HiDPI canvas engine
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<CanvasParticle[]>([]);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = () => setPrefersReducedMotion(mq.matches);
    handleChange();
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SOUND_STORAGE_KEY, String(soundEnabled));
    } catch {
      // ignore storage quota errors
    }
  }, [soundEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem(VFX_STORAGE_KEY, String(vfxEnabled));
    } catch {
      // ignore storage quota errors
    }
  }, [vfxEnabled]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.sakugaVfx = effectiveVfxEnabled ? 'on' : 'off';
    if (!effectiveVfxEnabled) {
      particlesRef.current = [];
    }
  }, [effectiveVfxEnabled]);

  const resizeCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas, { passive: true });
    return () => {
      window.removeEventListener('resize', resizeCanvas);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
      if (bannerTimerRef.current !== null) {
        window.clearTimeout(bannerTimerRef.current);
      }
    };
  }, [resizeCanvas]);

  const startCanvasLoop = useCallback(() => {
    if (rafRef.current !== null || typeof window === 'undefined') return;
    lastFrameRef.current = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastFrameRef.current) / 1000));
      lastFrameRef.current = now;

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      const list = particlesRef.current;

      if (!canvas || !ctx || !effectiveVfxRef.current || list.length === 0) {
        if (canvas && ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
        rafRef.current = null;
        return;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (
        canvas.width !== Math.floor(window.innerWidth * dpr) ||
        canvas.height !== Math.floor(window.innerHeight * dpr)
      ) {
        resizeCanvas();
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      const nextList: CanvasParticle[] = [];

      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        p.age += dt;
        if (p.age >= p.life) continue;

        if (p.kind === 'ring') {
          if (p.age < p.delay) {
            nextList.push(p);
            continue;
          }
          const t = (p.age - p.delay) / (p.life - p.delay);
          const eased = easeOutCubic(t);
          const radius = p.rStart + (p.rEnd - p.rStart) * eased;
          const alpha = (1 - t) * 0.72;
          ctx.save();
          ctx.globalAlpha = Math.max(0, alpha);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(0.8, p.lineWidth * (1 - t * 0.5));
          ctx.beginPath();
          ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          nextList.push(p);
          continue;
        }

        if (p.kind === 'crescent') {
          const t = p.age / p.life;
          const eased = easeOutQuart(t);
          const curAngle = p.startAngle + p.spinSpeed * eased;
          const sweepNow = p.sweep * (t < 0.35 ? easeOutCubic(t / 0.35) : 1 - (t - 0.35) / 0.65);
          const alpha = t < 0.2 ? 0.92 : (1 - t) * 0.95;

          if (sweepNow > 0.04) {
            const segments = 12;
            const radius = p.radius + eased * 7;
            ctx.save();
            ctx.globalAlpha = Math.max(0, alpha);
            ctx.fillStyle = p.color;
            ctx.beginPath();

            // Outer edge of tapered crescent
            for (let s = 0; s <= segments; s++) {
              const frac = s / segments;
              const a = curAngle + sweepNow * frac;
              const taper = Math.sin(Math.PI * frac);
              const rOuter = radius + p.thickness * 0.55 * taper;
              const px = p.x + Math.cos(a) * rOuter;
              const py = p.y + Math.sin(a) * rOuter;
              if (s === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            // Inner edge back
            for (let s = segments; s >= 0; s--) {
              const frac = s / segments;
              const a = curAngle + sweepNow * frac;
              const taper = Math.sin(Math.PI * frac);
              const rInner = radius - p.thickness * 0.45 * taper;
              const px = p.x + Math.cos(a) * rInner;
              const py = p.y + Math.sin(a) * rInner;
              ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }

          nextList.push(p);
          continue;
        }

        if (p.kind === 'shard') {
          const dragFactor = Math.pow(p.drag, dt * 60);
          p.vx *= dragFactor;
          p.vy = p.vy * dragFactor + 14 * dt; // subtle paper settle
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.rot += p.rotSpeed * dt;

          const t = p.age / p.life;
          const scale = t < 0.18 ? 0.6 + (t / 0.18) * 0.5 : 1.1 * (1 - (t - 0.18) / 0.82);
          const alpha = t < 0.7 ? 0.95 : (1 - t) / 0.3;

          ctx.save();
          ctx.globalAlpha = Math.max(0, alpha);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.scale(Math.max(0.1, scale), Math.max(0.1, scale));
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.moveTo(0, -p.size);
          ctx.lineTo(p.size * 0.65, 0);
          ctx.lineTo(0, p.size * 0.9);
          ctx.lineTo(-p.size * 0.65, 0);
          ctx.closePath();
          ctx.fill();
          ctx.restore();

          nextList.push(p);
          continue;
        }

        if (p.kind === 'dust') {
          p.vx *= Math.pow(0.92, dt * 60);
          p.vy = p.vy * Math.pow(0.92, dt * 60) - 10 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;

          const t = p.age / p.life;
          const eased = easeOutCubic(t);
          const r = p.rStart + (p.rEnd - p.rStart) * eased;
          const alpha = p.alpha * (t < 0.2 ? t / 0.2 : 1 - (t - 0.2) / 0.8);

          ctx.save();
          ctx.globalAlpha = Math.max(0, alpha);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(24, 23, 21, 0.12)';
          ctx.lineWidth = 0.8;
          ctx.stroke();
          ctx.restore();

          nextList.push(p);
          continue;
        }

        if (p.kind === 'wedge') {
          const t = p.age / p.life;
          const eased = easeOutCubic(t);
          const dist = p.speed * eased * p.life;
          const cx = p.x + Math.cos(p.angle) * dist;
          const cy = p.y + Math.sin(p.angle) * dist;
          const curLen = p.length * (1 - t * 0.45);
          const alpha = t < 0.25 ? 0.95 : (1 - t) / 0.75;

          ctx.save();
          ctx.globalAlpha = Math.max(0, alpha);
          ctx.translate(cx, cy);
          ctx.rotate(p.angle);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.moveTo(curLen, 0);
          ctx.lineTo(-curLen * 0.35, -p.width);
          ctx.lineTo(-curLen * 0.15, 0);
          ctx.lineTo(-curLen * 0.35, p.width);
          ctx.closePath();
          ctx.fill();
          ctx.restore();

          nextList.push(p);
          continue;
        }

        if (p.kind === 'smear') {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          const t = p.age / p.life;
          const len = p.length * (1 - easeOutCubic(t) * 0.7);
          const alpha = (1 - t) * 0.42;

          ctx.save();
          ctx.globalAlpha = Math.max(0, alpha);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.moveTo(len * 0.5, 0);
          ctx.quadraticCurveTo(0, -p.thickness, -len * 0.5, 0);
          ctx.quadraticCurveTo(0, p.thickness, len * 0.5, 0);
          ctx.closePath();
          ctx.fill();
          ctx.restore();

          nextList.push(p);
        }
      }

      ctx.restore();
      particlesRef.current = nextList;

      if (nextList.length > 0 && effectiveVfxRef.current) {
        rafRef.current = window.requestAnimationFrame(step);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        rafRef.current = null;
      }
    };

    rafRef.current = window.requestAnimationFrame(step);
  }, [resizeCanvas]);

  const enqueueParticles = useCallback(
    (items: CanvasParticle[]) => {
      if (!effectiveVfxRef.current || items.length === 0) return;
      particlesRef.current = [...particlesRef.current.slice(-140), ...items];
      startCanvasLoop();
    },
    [startCanvasLoop]
  );

  const setSoundEnabled = useCallback((enabled: boolean) => {
    setSoundEnabledState(enabled);
  }, []);

  const toggleSound = useCallback(() => {
    setSoundEnabledState((prev) => !prev);
  }, []);

  const setVfxEnabled = useCallback((enabled: boolean) => {
    setVfxEnabledState(enabled);
  }, []);

  const toggleVfx = useCallback(() => {
    setVfxEnabledState((prev) => !prev);
  }, []);

  const emitCheckboxBurst = useCallback(
    (x: number, y: number, accentColor: string, isMilestone: boolean) => {
      const items: CanvasParticle[] = [];
      const inkColors = [accentColor, '#181715', '#D97706', '#16A34A'];
      const dustColors = ['#EDEAE2', '#D6D1C7', '#E4E0D8'];

      // Shockwave rings
      items.push({
        kind: 'ring',
        x,
        y,
        rStart: isMilestone ? 12 : 9,
        rEnd: isMilestone ? 48 : 29,
        lineWidth: isMilestone ? 2.4 : 1.8,
        color: accentColor,
        age: 0,
        life: isMilestone ? 0.5 : 0.36,
        delay: 0,
      });

      if (isMilestone) {
        items.push({
          kind: 'ring',
          x,
          y,
          rStart: 10,
          rEnd: 60,
          lineWidth: 1.5,
          color: '#D97706',
          age: 0,
          life: 0.58,
          delay: 0.06,
        });
      }

      // Twin sweeping crescent slashes around the checkbox
      const baseRot = Math.random() * Math.PI * 2;
      const crescentCount = isMilestone ? 3 : 2;
      for (let c = 0; c < crescentCount; c++) {
        items.push({
          kind: 'crescent',
          x,
          y,
          radius: isMilestone ? 17 + c * 6 : 13 + c * 3,
          startAngle: baseRot + (c * Math.PI * 2) / crescentCount,
          sweep: isMilestone ? 2.15 : 1.85,
          spinSpeed: (c % 2 === 0 ? 1 : -1) * (isMilestone ? 2.4 : 2.1),
          thickness: isMilestone ? 4.2 : 3.2,
          color: c === 0 ? accentColor : '#181715',
          age: 0,
          life: isMilestone ? 0.42 : 0.3,
        });
      }

      // Tumbling crystal shards
      const shardCount = isMilestone ? 14 : 7;
      for (let i = 0; i < shardCount; i++) {
        const angle = (i / shardCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        const speed = (isMilestone ? 115 : 75) + Math.random() * (isMilestone ? 105 : 65);
        items.push({
          kind: 'shard',
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: isMilestone ? 3.5 + (i % 3) * 1.4 : 2.8 + (i % 2) * 1.2,
          rot: angle,
          rotSpeed: (i % 2 === 0 ? 1 : -1) * (6 + Math.random() * 6),
          color: i % 3 === 0 ? '#181715' : inkColors[i % inkColors.length],
          age: 0,
          life: isMilestone ? 0.58 : 0.42,
          drag: 0.91,
        });
      }

      // Ink wedges along cardinal burst axes
      const wedgeCount = isMilestone ? 8 : 4;
      for (let w = 0; w < wedgeCount; w++) {
        const angle = (w / wedgeCount) * Math.PI * 2 + 0.35;
        items.push({
          kind: 'wedge',
          x,
          y,
          angle,
          speed: isMilestone ? 155 : 115,
          length: isMilestone ? 13 : 9,
          width: isMilestone ? 2.6 : 1.9,
          color: w % 2 === 0 ? accentColor : '#181715',
          age: 0,
          life: isMilestone ? 0.34 : 0.25,
        });
      }

      // Warm paper-dust cumulus puffs
      const dustCount = isMilestone ? 8 : 4;
      for (let d = 0; d < dustCount; d++) {
        const angle = (d / dustCount) * Math.PI * 2 + Math.random() * 0.5;
        const speed = (isMilestone ? 52 : 34) + Math.random() * 28;
        items.push({
          kind: 'dust',
          x: x + Math.cos(angle) * 4,
          y: y + Math.sin(angle) * 4,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          rStart: isMilestone ? 3.5 : 2.5,
          rEnd: isMilestone ? 9.5 : 6.5,
          color: dustColors[d % dustColors.length],
          alpha: 0.72,
          age: 0,
          life: isMilestone ? 0.52 : 0.38,
        });
      }

      enqueueParticles(items);
    },
    [enqueueParticles]
  );

  const emitToastLandingVfx = useCallback(
    (accentColor: string) => {
      if (!effectiveVfxRef.current || typeof window === 'undefined') return;
      const cx = window.innerWidth / 2;
      const topY = window.innerWidth >= 768 ? 38 : 30;
      const items: CanvasParticle[] = [
        {
          kind: 'smear',
          x: cx,
          y: topY,
          vx: 0,
          vy: 14,
          length: 140,
          thickness: 5,
          angle: 0,
          color: accentColor,
          age: 0,
          life: 0.26,
        },
      ];
      // Landing paper-dust puffs at left & right edges of toast
      [-86, 86].forEach((dx) => {
        for (let i = 0; i < 2; i++) {
          items.push({
            kind: 'dust',
            x: cx + dx,
            y: topY + 6,
            vx: dx > 0 ? 28 + i * 14 : -(28 + i * 14),
            vy: -10 + i * 12,
            rStart: 3,
            rEnd: 8.5,
            color: i === 0 ? '#EDEAE2' : '#D6D1C7',
            alpha: 0.7,
            age: 0,
            life: 0.42,
          });
        }
      });
      enqueueParticles(items);
    },
    [enqueueParticles]
  );

  const emitTabLandingVfx = useCallback(
    (targetEl?: HTMLElement | null, direction: -1 | 0 | 1 = 0, color = '#181715') => {
      if (!effectiveVfxRef.current || !targetEl) return;
      const rect = targetEl.getBoundingClientRect();
      if (rect.width <= 0 && rect.height <= 0) return;

      const cx = rect.left + rect.width / 2;
      const bottomY = rect.bottom - 3;
      const items: CanvasParticle[] = [];

      // Subtle smear trail along slide direction
      if (direction !== 0) {
        items.push({
          kind: 'smear',
          x: cx - direction * 14,
          y: rect.top + rect.height / 2,
          vx: direction * 90,
          vy: 0,
          length: Math.min(48, rect.width * 0.75),
          thickness: 3.5,
          angle: 0,
          color: '#78716C',
          age: 0,
          life: 0.22,
        });
      }

      // Small paper-dust puffs & micro-wedges on landing
      [-1, 1].forEach((side) => {
        items.push({
          kind: 'dust',
          x: cx + side * Math.min(18, rect.width * 0.25),
          y: bottomY,
          vx: side * 26,
          vy: -14,
          rStart: 2.2,
          rEnd: 5.8,
          color: '#D6D1C7',
          alpha: 0.72,
          age: 0,
          life: 0.34,
        });
        items.push({
          kind: 'wedge',
          x: cx + side * 6,
          y: bottomY,
          angle: side > 0 ? -0.35 : Math.PI + 0.35,
          speed: 78,
          length: 7,
          width: 1.5,
          color,
          age: 0,
          life: 0.22,
        });
      });

      enqueueParticles(items);
    },
    [enqueueParticles]
  );

  const emitButtonBurstVfx = useCallback(
    (targetEl?: HTMLElement | null, color = '#181715') => {
      if (!effectiveVfxRef.current || !targetEl) return;
      const rect = targetEl.getBoundingClientRect();
      if (rect.width <= 0 && rect.height <= 0) return;

      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const items: CanvasParticle[] = [];

      // Crisp corner ink wedges & small paper dust puffs
      const angles = [-2.45, -0.69, 0.69, 2.45];
      angles.forEach((angle, idx) => {
        const edgeX = cx + Math.cos(angle) * (rect.width * 0.36);
        const edgeY = cy + Math.sin(angle) * (rect.height * 0.36);

        items.push({
          kind: 'wedge',
          x: edgeX,
          y: edgeY,
          angle,
          speed: 86,
          length: 8,
          width: 1.6,
          color: idx % 2 === 0 ? color : '#78716C',
          age: 0,
          life: 0.24,
        });

        items.push({
          kind: 'dust',
          x: edgeX,
          y: edgeY,
          vx: Math.cos(angle) * 28,
          vy: Math.sin(angle) * 24,
          rStart: 2.2,
          rEnd: 5.5,
          color: '#E4E0D8',
          alpha: 0.68,
          age: 0,
          life: 0.32,
        });
      });

      enqueueParticles(items);
    },
    [enqueueParticles]
  );

  const emitProgressSparkVfx = useCallback(
    (x: number, y: number, color = '#16A34A', isComplete = false) => {
      if (!effectiveVfxRef.current) return;
      const items: CanvasParticle[] = [];

      if (isComplete) {
        // 100% end-of-bar crescent + crystal shard burst!
        items.push({
          kind: 'ring',
          x,
          y,
          rStart: 4,
          rEnd: 24,
          lineWidth: 2,
          color,
          age: 0,
          life: 0.38,
          delay: 0,
        });
        items.push({
          kind: 'crescent',
          x,
          y,
          radius: 11,
          startAngle: -1.1,
          sweep: 2.2,
          spinSpeed: 2.3,
          thickness: 3.2,
          color,
          age: 0,
          life: 0.32,
        });
        for (let i = 0; i < 6; i++) {
          const angle = -Math.PI * 0.75 + (i / 5) * Math.PI * 1.5;
          items.push({
            kind: 'shard',
            x,
            y,
            vx: Math.cos(angle) * (65 + Math.random() * 45),
            vy: Math.sin(angle) * (65 + Math.random() * 45),
            size: 3.2,
            rot: angle,
            rotSpeed: (i % 2 === 0 ? 1 : -1) * 8,
            color: i % 2 === 0 ? color : '#181715',
            age: 0,
            life: 0.44,
            drag: 0.91,
          });
        }
      } else {
        // Leading-edge climb dust & micro-wedges
        for (let i = 0; i < 2; i++) {
          items.push({
            kind: 'dust',
            x,
            y,
            vx: -18 - i * 14,
            vy: (i === 0 ? -1 : 1) * 14,
            rStart: 1.8,
            rEnd: 4.8,
            color: '#D6D1C7',
            alpha: 0.65,
            age: 0,
            life: 0.3,
          });
          items.push({
            kind: 'wedge',
            x,
            y,
            angle: (i === 0 ? -0.55 : 0.55),
            speed: 75,
            length: 6.5,
            width: 1.4,
            color,
            age: 0,
            life: 0.22,
          });
        }
      }

      enqueueParticles(items);
    },
    [enqueueParticles]
  );

  const emitToggleSplashVfx = useCallback(
    (targetEl?: HTMLElement | null, checked = true, color = '#181715') => {
      if (!effectiveVfxRef.current || !targetEl) return;
      const rect = targetEl.getBoundingClientRect();
      if (rect.width <= 0 && rect.height <= 0) return;

      const landX = checked ? rect.right - 10 : rect.left + 10;
      const cy = rect.top + rect.height / 2;
      const dir = checked ? 1 : -1;

      const items: CanvasParticle[] = [
        {
          kind: 'smear',
          x: rect.left + rect.width / 2,
          y: cy,
          vx: dir * 65,
          vy: 0,
          length: rect.width * 0.75,
          thickness: 4,
          angle: 0,
          color: checked ? color : '#78716C',
          age: 0,
          life: 0.2,
        },
        {
          kind: 'dust',
          x: landX,
          y: cy,
          vx: dir * 28,
          vy: -16,
          rStart: 2.2,
          rEnd: 5.5,
          color: '#E4E0D8',
          alpha: 0.72,
          age: 0,
          life: 0.32,
        },
        {
          kind: 'dust',
          x: landX,
          y: cy,
          vx: dir * 24,
          vy: 16,
          rStart: 2,
          rEnd: 5,
          color: '#D6D1C7',
          alpha: 0.68,
          age: 0,
          life: 0.32,
        },
        {
          kind: 'wedge',
          x: landX,
          y: cy,
          angle: checked ? -0.45 : Math.PI + 0.45,
          speed: 76,
          length: 7,
          width: 1.5,
          color: checked ? color : '#78716C',
          age: 0,
          life: 0.22,
        },
        {
          kind: 'wedge',
          x: landX,
          y: cy,
          angle: checked ? 0.45 : Math.PI - 0.45,
          speed: 76,
          length: 7,
          width: 1.5,
          color: checked ? color : '#78716C',
          age: 0,
          life: 0.22,
        },
      ];

      enqueueParticles(items);
    },
    [enqueueParticles]
  );

  const triggerCompletionVfx = useCallback(
    (options: TriggerCompletionVfxOptions = {}) => {
      if (typeof window === 'undefined') return;

      const variant: SakugaVfxVariant = options.variant || 'tick';
      const color = options.color || '#16A34A';

      let x = options.x;
      let y = options.y;
      if ((x === undefined || y === undefined) && options.targetEl) {
        const rect = options.targetEl.getBoundingClientRect();
        if (rect.width > 0 || rect.height > 0) {
          x = rect.left + rect.width / 2;
          y = rect.top + rect.height / 2;
        }
      }
      if (x === undefined || y === undefined) {
        x = window.innerWidth / 2;
        y = Math.min(window.innerHeight * 0.38, 280);
      }

      const nowMs = Date.now();
      const isWithinCombo = nowMs - comboRef.current.lastAt <= 12000;
      const nextCombo = isWithinCombo ? comboRef.current.count + 1 : 1;
      comboRef.current = { count: nextCombo, lastAt: nowMs };

      if (soundEnabledRef.current) {
        playSakugaChime(audioCtxRef, variant, nextCombo);
      }

      if (effectiveVfxRef.current) {
        emitCheckboxBurst(x, y, color, variant === 'milestone');
      }

      if (variant === 'milestone' || nextCombo >= 2) {
        const bannerId = `m_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
        const title =
          options.title ||
          (variant === 'milestone' ? 'Milestone Complete!' : `${nextCombo}x Study Combo`);
        const subtitle =
          options.subtitle ||
          (variant === 'milestone'
            ? 'Great momentum — keep it going'
            : nextCombo >= 4
            ? 'Unstoppable focus right now'
            : 'Clean progress, keep rolling');

        setBanner({
          id: bannerId,
          variant,
          title,
          subtitle,
          color,
          comboCount: nextCombo,
        });

        emitToastLandingVfx(color);

        if (bannerTimerRef.current !== null) {
          window.clearTimeout(bannerTimerRef.current);
        }
        bannerTimerRef.current = window.setTimeout(() => {
          setBanner((current) => (current?.id === bannerId ? null : current));
        }, variant === 'milestone' ? 3600 : 2500);
      }
    },
    [emitCheckboxBurst, emitToastLandingVfx]
  );

  return (
    <SakugaFeedbackContext.Provider
      value={{
        soundEnabled,
        setSoundEnabled,
        toggleSound,
        vfxEnabled,
        setVfxEnabled,
        toggleVfx,
        effectiveVfxEnabled,
        triggerCompletionVfx,
        emitTabLandingVfx,
        emitButtonBurstVfx,
        emitProgressSparkVfx,
        emitToggleSplashVfx,
      }}
    >
      {children}

      {/* Shared Viewport Sakuga Canvas & Floating Celebration Toast Layer */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 pointer-events-none z-[1000] overflow-hidden">
            <canvas
              ref={canvasRef}
              aria-hidden="true"
              className="fixed inset-0 w-full h-full pointer-events-none"
            />

            {banner && (
              <div className="fixed top-3 md:top-5 left-1/2 -translate-x-1/2 px-3 w-full max-w-sm flex justify-center pointer-events-none">
                <div
                  key={banner.id}
                  className="sakuga-banner pointer-events-auto flex items-center gap-2.5 pl-3 pr-2 py-2 rounded-2xl bg-[#181715] text-[#FFFDF9] border border-[#2E2C28] shadow-[0_12px_28px_-6px_rgba(24,23,21,0.32)] max-w-full"
                >
                  <span
                    className="w-7 h-7 rounded-xl flex items-center justify-center flex-shrink-0"
                    style={{
                      backgroundColor:
                        banner.variant === 'milestone' ? '#16A34A' : `${banner.color}30`,
                      color: '#FFFDF9',
                    }}
                  >
                    {banner.variant === 'milestone' ? (
                      <Check size={14} strokeWidth={3} />
                    ) : (
                      <Zap size={14} strokeWidth={2.4} />
                    )}
                  </span>

                  <div className="min-w-0 flex-1 pr-1">
                    <div className="text-xs font-sans font-bold leading-tight truncate text-[#FFFDF9] tabular-nums">
                      {banner.title}
                    </div>
                    {banner.subtitle && (
                      <div className="text-[11px] font-sans text-[#D6D1C7] leading-tight truncate mt-0.5 tabular-nums">
                        {banner.subtitle}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={toggleSound}
                    aria-label={soundEnabled ? 'Mute completion chimes' : 'Enable completion chimes'}
                    title={soundEnabled ? 'Mute completion chimes' : 'Enable completion chimes'}
                    className="w-8 h-8 rounded-xl flex items-center justify-center text-[#D6D1C7] hover:text-[#FFFDF9] hover:bg-white/10 transition-colors cursor-pointer flex-shrink-0"
                  >
                    {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                  </button>
                </div>
              </div>
            )}
          </div>,
          document.body
        )}
    </SakugaFeedbackContext.Provider>
  );
};

export const useSakugaFeedback = () => {
  const ctx = useContext(SakugaFeedbackContext);
  if (!ctx) {
    return {
      soundEnabled: true,
      setSoundEnabled: () => {},
      toggleSound: () => {},
      vfxEnabled: true,
      setVfxEnabled: () => {},
      toggleVfx: () => {},
      effectiveVfxEnabled: true,
      triggerCompletionVfx: () => {},
      emitTabLandingVfx: () => {},
      emitButtonBurstVfx: () => {},
      emitProgressSparkVfx: () => {},
      emitToggleSplashVfx: () => {},
    };
  }
  return ctx;
};
