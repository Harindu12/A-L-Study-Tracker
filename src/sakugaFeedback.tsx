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
const HAPTICS_STORAGE_KEY = 'al_study_tracker_haptics_enabled';

// Pure Black & White Manga Ink Palette
const MANGA_INK = '#181715';
const MANGA_WHITE = '#FFFDF9';
const MANGA_SMOKE_LIGHT = '#EFECE6';

export type SakugaVfxVariant = 'tick' | 'milestone';
export type SakugaSoundKind =
  | 'tap'
  | 'tab'
  | 'toggleOn'
  | 'toggleOff'
  | 'snap'
  | 'open'
  | 'close'
  | 'complete100'
  | 'delete';
export type SakugaHapticKind =
  | 'light'
  | 'tap'
  | 'snap'
  | 'tick'
  | 'milestone'
  | 'warning'
  | 'longpress';

export interface TriggerCompletionVfxOptions {
  targetEl?: HTMLElement | null;
  x?: number;
  y?: number;
  color?: string;
  variant?: SakugaVfxVariant;
  title?: string;
  subtitle?: string;
}

export interface ButtonBurstOptions {
  major?: boolean;
  sfx?: string;
}

interface CelebrationBanner {
  id: string;
  variant: SakugaVfxVariant;
  title: string;
  subtitle?: string;
  comboCount: number;
}

interface SakugaFeedbackContextValue {
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  toggleSound: () => void;
  vfxEnabled: boolean;
  setVfxEnabled: (enabled: boolean) => void;
  toggleVfx: () => void;
  hapticsEnabled: boolean;
  setHapticsEnabled: (enabled: boolean) => void;
  toggleHaptics: () => void;
  effectiveVfxEnabled: boolean;
  effectiveHapticsEnabled: boolean;
  playUiSound: (kind: SakugaSoundKind) => void;
  triggerHaptic: (kind: SakugaHapticKind) => void;
  triggerCompletionVfx: (options?: TriggerCompletionVfxOptions) => void;
  emitTabLandingVfx: (
    targetEl?: HTMLElement | null,
    direction?: -1 | 0 | 1,
    color?: string
  ) => void;
  emitButtonBurstVfx: (
    targetEl?: HTMLElement | null,
    optionsOrColor?: ButtonBurstOptions | string
  ) => void;
  emitProgressSparkVfx: (
    x: number,
    y: number,
    colorOrComplete?: string | boolean,
    isComplete?: boolean
  ) => void;
  emitToggleSplashVfx: (
    targetEl?: HTMLElement | null,
    checked?: boolean,
    color?: string
  ) => void;
  emitDragTrailVfx: (x: number, y: number, deltaY?: number) => void;
  emitDragReleaseVfx: (x: number, y: number, snapped?: boolean) => void;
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
      invert: boolean;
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
      invert: boolean;
      age: number;
      life: number;
      drag: number;
    }
  | {
      kind: 'cloud';
      x: number;
      y: number;
      vx: number;
      vy: number;
      rStart: number;
      rEnd: number;
      lobes: number;
      rot: number;
      shade: 'white' | 'smoke';
      alpha: number;
      age: number;
      life: number;
    }
  | {
      kind: 'pebble';
      x: number;
      y: number;
      vx: number;
      vy: number;
      size: number;
      gravity: number;
      invert: boolean;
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
      invert: boolean;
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
      invert: boolean;
      age: number;
      life: number;
    }
  | {
      kind: 'sfx';
      text: string;
      x: number;
      y: number;
      vx: number;
      vy: number;
      fontSize: number;
      tilt: number;
      age: number;
      life: number;
    };

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
}

function easeOutQuart(t: number): number {
  return 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 4);
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = Math.min(1, Math.max(0, t));
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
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

function playWoodPulse(
  ctx: AudioContext,
  startFreq: number,
  endFreq: number,
  durationSec: number,
  volume: number,
  now: number,
  type: OscillatorType = 'sine'
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(startFreq, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + durationSec);

  gain.gain.setValueAtTime(0.0005, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0005, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.01);
}

function playPaperBrush(
  ctx: AudioContext,
  centerFreq: number,
  durationSec: number,
  volume: number,
  now: number
) {
  const sampleCount = Math.max(128, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i++) {
    const env = 1 - i / sampleCount;
    data[i] = (Math.random() * 2 - 1) * env;
  }

  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(centerFreq, now);
  filter.Q.setValueAtTime(1.6, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0005, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0005, now + durationSec);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
  src.stop(now + durationSec + 0.01);
}

function playMarimbaNote(
  ctx: AudioContext,
  freq: number,
  start: number,
  durationSec: number,
  volume: number
) {
  // Fundamental warm wood bar body
  const body = ctx.createOscillator();
  const bodyGain = ctx.createGain();
  body.type = 'sine';
  body.frequency.setValueAtTime(freq, start);

  bodyGain.gain.setValueAtTime(0.0005, start);
  bodyGain.gain.linearRampToValueAtTime(volume, start + 0.006);
  bodyGain.gain.exponentialRampToValueAtTime(0.0006, start + durationSec);

  body.connect(bodyGain);
  bodyGain.connect(ctx.destination);
  body.start(start);
  body.stop(start + durationSec + 0.015);

  // Soft 4th-harmonic mallet attack transient (authentic marimba knock)
  const overtone = ctx.createOscillator();
  const overGain = ctx.createGain();
  overtone.type = 'triangle';
  overtone.frequency.setValueAtTime(freq * 3.98, start);

  overGain.gain.setValueAtTime(0.0005, start);
  overGain.gain.linearRampToValueAtTime(volume * 0.28, start + 0.003);
  overGain.gain.exponentialRampToValueAtTime(0.0005, start + 0.032);

  overtone.connect(overGain);
  overGain.connect(ctx.destination);
  overtone.start(start);
  overtone.stop(start + 0.04);
}

function playTactileUiSound(
  audioCtxRef: React.MutableRefObject<AudioContext | null>,
  kind: SakugaSoundKind
) {
  const ctx = getSharedAudioContext(audioCtxRef);
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    switch (kind) {
      case 'tap':
        playWoodPulse(ctx, 270, 140, 0.034, 0.045, now, 'sine');
        playPaperBrush(ctx, 2100, 0.016, 0.018, now);
        break;
      case 'tab':
        playPaperBrush(ctx, 1350, 0.032, 0.024, now);
        playWoodPulse(ctx, 320, 235, 0.03, 0.028, now, 'sine');
        break;
      case 'toggleOn':
        playWoodPulse(ctx, 390, 560, 0.038, 0.045, now, 'sine');
        playPaperBrush(ctx, 2400, 0.014, 0.016, now);
        break;
      case 'toggleOff':
        playWoodPulse(ctx, 510, 320, 0.038, 0.042, now, 'sine');
        playPaperBrush(ctx, 1700, 0.014, 0.014, now);
        break;
      case 'snap':
        playMarimbaNote(ctx, 620, now, 0.045, 0.038);
        playPaperBrush(ctx, 2200, 0.012, 0.016, now);
        break;
      case 'open':
        playPaperBrush(ctx, 1100, 0.036, 0.022, now);
        playWoodPulse(ctx, 240, 340, 0.045, 0.022, now, 'sine');
        break;
      case 'close':
        playPaperBrush(ctx, 900, 0.03, 0.018, now);
        playWoodPulse(ctx, 310, 210, 0.04, 0.02, now, 'sine');
        break;
      case 'complete100': {
        const chord = [783.99, 987.77, 1174.66];
        chord.forEach((f, idx) => playMarimbaNote(ctx, f, now + idx * 0.048, 0.22, 0.048));
        break;
      }
      case 'delete':
        playWoodPulse(ctx, 185, 96, 0.06, 0.05, now, 'triangle');
        break;
    }
  } catch {
    // Ignore Web Audio errors on restricted devices
  }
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
      const baseFreq = 493.88 * Math.pow(2, step / 12); // Warm B4 pentatonic marimba
      playMarimbaNote(ctx, baseFreq, now, 0.16, 0.082);
      playMarimbaNote(ctx, baseFreq * 1.5, now + 0.032, 0.12, 0.032);
      return;
    }

    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, index) => {
      const start = now + index * 0.065;
      const dur = index === notes.length - 1 ? 0.36 : 0.19;
      playMarimbaNote(ctx, freq, start, dur, index === notes.length - 1 ? 0.092 : 0.072);
    });
  } catch {
    // Ignore Web Audio errors on restricted devices
  }
}

function fireHapticPattern(kind: SakugaHapticKind) {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    switch (kind) {
      case 'light':
        navigator.vibrate(8);
        break;
      case 'tap':
        navigator.vibrate(10);
        break;
      case 'snap':
        navigator.vibrate(14);
        break;
      case 'tick':
        navigator.vibrate([12, 24, 18]);
        break;
      case 'milestone':
        navigator.vibrate([18, 36, 24, 36, 36]);
        break;
      case 'warning':
        navigator.vibrate([20, 32, 22]);
        break;
      case 'longpress':
        navigator.vibrate(28);
        break;
    }
  } catch {
    // Ignore vibration errors on unsupported browsers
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

  const [hapticsEnabled, setHapticsEnabledState] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const raw = localStorage.getItem(HAPTICS_STORAGE_KEY);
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

  const effectiveHapticsEnabled = hapticsEnabled && !prefersReducedMotion;
  const effectiveHapticsRef = useRef(effectiveHapticsEnabled);
  effectiveHapticsRef.current = effectiveHapticsEnabled;

  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  const audioCtxRef = useRef<AudioContext | null>(null);
  const comboRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });
  const bannerTimerRef = useRef<number | null>(null);
  const lastUiSoundAtRef = useRef<number>(0);
  const lastHapticAtRef = useRef<number>(0);

  // Shared viewport HiDPI canvas engine
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const measureCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const particlesRef = useRef<CanvasParticle[]>([]);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);
  const lastInputDustAtRef = useRef<number>(0);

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
    try {
      localStorage.setItem(HAPTICS_STORAGE_KEY, String(hapticsEnabled));
    } catch {
      // ignore storage quota errors
    }
  }, [hapticsEnabled]);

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
          const alpha = (1 - t) * 0.85;
          ctx.save();
          ctx.globalAlpha = Math.max(0, alpha);
          ctx.strokeStyle = MANGA_INK;
          ctx.lineWidth = Math.max(0.9, p.lineWidth * (1 - t * 0.55));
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
          const alpha = t < 0.2 ? 0.96 : (1 - t) * 0.96;

          if (sweepNow > 0.04) {
            const segments = 12;
            const radius = p.radius + eased * 7;
            ctx.save();
            ctx.globalAlpha = Math.max(0, alpha);
            ctx.beginPath();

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

            if (p.invert) {
              // Crisp paper-white slash with bold manga ink outline
              ctx.fillStyle = MANGA_WHITE;
              ctx.fill();
              ctx.strokeStyle = MANGA_INK;
              ctx.lineWidth = 1.35;
              ctx.lineJoin = 'round';
              ctx.stroke();
            } else {
              // Pure black ink slash
              ctx.fillStyle = MANGA_INK;
              ctx.fill();
            }
            ctx.restore();
          }

          nextList.push(p);
          continue;
        }

        if (p.kind === 'shard') {
          const dragFactor = Math.pow(p.drag, dt * 60);
          p.vx *= dragFactor;
          p.vy = p.vy * dragFactor + 18 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.rot += p.rotSpeed * dt;

          const t = p.age / p.life;
          const scale = t < 0.18 ? 0.65 + (t / 0.18) * 0.45 : 1.1 * (1 - (t - 0.18) / 0.82);
          const alpha = t < 0.72 ? 0.96 : (1 - t) / 0.28;

          ctx.save();
          ctx.globalAlpha = Math.max(0, alpha);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.scale(Math.max(0.1, scale), Math.max(0.1, scale));

          ctx.beginPath();
          ctx.moveTo(0, -p.size);
          ctx.lineTo(p.size * 0.65, 0);
          ctx.lineTo(0, p.size * 0.95);
          ctx.lineTo(-p.size * 0.65, 0);
          ctx.closePath();

          if (p.invert) {
            ctx.fillStyle = MANGA_WHITE;
            ctx.fill();
            ctx.strokeStyle = MANGA_INK;
            ctx.lineWidth = 1.25;
            ctx.lineJoin = 'round';
            ctx.stroke();
          } else {
            ctx.fillStyle = MANGA_INK;
            ctx.fill();
          }
          ctx.restore();

          nextList.push(p);
          continue;
        }

        if (p.kind === 'cloud') {
          p.vx *= Math.pow(0.91, dt * 60);
          p.vy = p.vy * Math.pow(0.91, dt * 60) - 9 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;

          const t = p.age / p.life;
          const eased = easeOutCubic(t);
          const r = p.rStart + (p.rEnd - p.rStart) * eased;
          const alpha = p.alpha * (t < 0.18 ? t / 0.18 : 1 - (t - 0.18) / 0.82);

          ctx.save();
          ctx.globalAlpha = Math.max(0, alpha);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);

          // Multi-lobed hand-drawn manga smoke puff (ink outline behind white/smoke fill)
          const lobePositions: Array<{ ox: number; oy: number; lr: number }> = [{ ox: 0, oy: 0, lr: r }];
          for (let l = 0; l < p.lobes; l++) {
            const la = (l / p.lobes) * Math.PI * 2;
            lobePositions.push({
              ox: Math.cos(la) * r * 0.45,
              oy: Math.sin(la) * r * 0.42,
              lr: r * (0.58 + (l % 2) * 0.12),
            });
          }

          // Pass 1: crisp ink silhouette border
          ctx.fillStyle = MANGA_INK;
          for (const lb of lobePositions) {
            ctx.beginPath();
            ctx.arc(lb.ox, lb.oy, lb.lr + 1.15, 0, Math.PI * 2);
            ctx.fill();
          }
          // Pass 2: crisp paper-white / halftone smoke interior
          ctx.fillStyle = p.shade === 'white' ? MANGA_WHITE : MANGA_SMOKE_LIGHT;
          for (const lb of lobePositions) {
            ctx.beginPath();
            ctx.arc(lb.ox, lb.oy, lb.lr, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();

          nextList.push(p);
          continue;
        }

        if (p.kind === 'pebble') {
          p.vx *= Math.pow(0.95, dt * 60);
          p.vy += p.gravity * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;

          const t = p.age / p.life;
          const alpha = t < 0.7 ? 0.92 : (1 - t) / 0.3;

          ctx.save();
          ctx.globalAlpha = Math.max(0, alpha);
          ctx.fillStyle = p.invert ? MANGA_WHITE : MANGA_INK;
          ctx.strokeStyle = MANGA_INK;
          ctx.lineWidth = 1;
          ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size * 0.85);
          if (p.invert) {
            ctx.strokeRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size * 0.85);
          }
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
          ctx.beginPath();
          ctx.moveTo(curLen, 0);
          ctx.lineTo(-curLen * 0.35, -p.width);
          ctx.lineTo(-curLen * 0.15, 0);
          ctx.lineTo(-curLen * 0.35, p.width);
          ctx.closePath();

          if (p.invert) {
            ctx.fillStyle = MANGA_WHITE;
            ctx.fill();
            ctx.strokeStyle = MANGA_INK;
            ctx.lineWidth = 1.1;
            ctx.stroke();
          } else {
            ctx.fillStyle = MANGA_INK;
            ctx.fill();
          }
          ctx.restore();

          nextList.push(p);
          continue;
        }

        if (p.kind === 'smear') {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          const t = p.age / p.life;
          const len = p.length * (1 - easeOutCubic(t) * 0.72);
          const alpha = (1 - t) * 0.55;

          ctx.save();
          ctx.globalAlpha = Math.max(0, alpha);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          ctx.beginPath();
          ctx.moveTo(len * 0.5, 0);
          ctx.quadraticCurveTo(0, -p.thickness, -len * 0.5, 0);
          ctx.quadraticCurveTo(0, p.thickness, len * 0.5, 0);
          ctx.closePath();
          if (p.invert) {
            ctx.fillStyle = MANGA_WHITE;
            ctx.fill();
            ctx.strokeStyle = MANGA_INK;
            ctx.lineWidth = 1.1;
            ctx.stroke();
          } else {
            ctx.fillStyle = MANGA_INK;
            ctx.fill();
          }
          ctx.restore();

          nextList.push(p);
          continue;
        }

        if (p.kind === 'sfx') {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          const t = p.age / p.life;
          const popScale = t < 0.25 ? easeOutBack(t / 0.25) : 1 + (t - 0.25) * 0.08;
          const alpha = t < 0.62 ? 1 : 1 - (t - 0.62) / 0.38;

          ctx.save();
          ctx.globalAlpha = Math.max(0, alpha);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.tilt);
          ctx.scale(popScale, popScale);
          ctx.font = `900 italic ${p.fontSize}px "Plus Jakarta Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineJoin = 'round';
          ctx.miterLimit = 2;

          // Hard manga ink drop-offset + heavy ink outline + crisp paper-white face
          ctx.fillStyle = MANGA_INK;
          ctx.fillText(p.text, 1.5, 1.8);
          ctx.strokeStyle = MANGA_INK;
          ctx.lineWidth = Math.max(3.2, p.fontSize * 0.24);
          ctx.strokeText(p.text, 0, 0);
          ctx.fillStyle = MANGA_WHITE;
          ctx.fillText(p.text, 0, 0);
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
      particlesRef.current = [...particlesRef.current.slice(-160), ...items];
      startCanvasLoop();
    },
    [startCanvasLoop]
  );

  // Clamp SFX coordinates safely inside viewport edges
  const clampedSfxCoords = (rawX: number, rawY: number) => {
    if (typeof window === 'undefined') return { x: rawX, y: rawY };
    return {
      x: Math.max(36, Math.min(window.innerWidth - 36, rawX)),
      y: Math.max(28, Math.min(window.innerHeight - 28, rawY)),
    };
  };

  // Global Sakuga Input Caret Dust (sakuga-input)
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;

    const handleGlobalInput = (e: Event) => {
      if (!effectiveVfxRef.current) return;
      const now = performance.now();
      if (now - lastInputDustAtRef.current < 42) return;

      const target = e.target;
      if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
      if (target instanceof HTMLInputElement) {
        const type = (target.type || 'text').toLowerCase();
        if (!['text', 'search', 'url', 'email', 'password'].includes(type)) return;
      }

      const rect = target.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const style = window.getComputedStyle(target);
      const padLeft = parseFloat(style.paddingLeft) || 10;
      const padTop = parseFloat(style.paddingTop) || 8;
      const fontSize = parseFloat(style.fontSize) || 14;
      const selPos = target.selectionStart ?? target.value.length;

      if (!measureCtxRef.current) {
        const c = document.createElement('canvas');
        measureCtxRef.current = c.getContext('2d');
      }

      let caretX = rect.left + padLeft + 6;
      let caretY = rect.top + rect.height / 2;

      if (target instanceof HTMLInputElement && measureCtxRef.current) {
        measureCtxRef.current.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const textBefore = target.value.slice(0, selPos);
        const textWidth = measureCtxRef.current.measureText(textBefore).width;
        caretX = rect.left + padLeft + textWidth - target.scrollLeft;
      } else if (target instanceof HTMLTextAreaElement && measureCtxRef.current) {
        measureCtxRef.current.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const beforeCursor = target.value.slice(0, selPos);
        const lines = beforeCursor.split('\n');
        const currentLine = lines[lines.length - 1] || '';
        const textWidth = measureCtxRef.current.measureText(currentLine).width;
        const lineHeight = parseFloat(style.lineHeight) || fontSize * 1.4;
        caretX = rect.left + padLeft + (textWidth % Math.max(40, rect.width - padLeft * 2));
        caretY =
          rect.top +
          padTop +
          Math.min(rect.height - padTop - 6, (lines.length - 0.5) * lineHeight - target.scrollTop);
      }

      const clampedX = Math.max(rect.left + 8, Math.min(rect.right - 8, caretX));
      const clampedY = Math.max(rect.top + 8, Math.min(rect.bottom - 8, caretY));
      lastInputDustAtRef.current = now;

      const items: CanvasParticle[] = [
        {
          kind: 'cloud',
          x: clampedX + (Math.random() - 0.5) * 4,
          y: clampedY + 3,
          vx: (Math.random() - 0.5) * 26,
          vy: -16 - Math.random() * 14,
          rStart: 1.8,
          rEnd: 4.4,
          lobes: 2,
          rot: Math.random() * Math.PI,
          shade: 'smoke',
          alpha: 0.72,
          age: 0,
          life: 0.28,
        },
        {
          kind: 'pebble',
          x: clampedX,
          y: clampedY + 2,
          vx: -18 - Math.random() * 18,
          vy: -22 - Math.random() * 16,
          size: 2.1,
          gravity: 95,
          invert: false,
          age: 0,
          life: 0.3,
        },
      ];

      enqueueParticles(items);
    };

    document.addEventListener('input', handleGlobalInput, true);
    return () => document.removeEventListener('input', handleGlobalInput, true);
  }, [enqueueParticles]);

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

  const setHapticsEnabled = useCallback((enabled: boolean) => {
    setHapticsEnabledState(enabled);
  }, []);

  const toggleHaptics = useCallback(() => {
    setHapticsEnabledState((prev) => !prev);
  }, []);

  const playUiSound = useCallback((kind: SakugaSoundKind) => {
    if (!soundEnabledRef.current) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (kind !== 'complete100' && kind !== 'delete' && now - lastUiSoundAtRef.current < 32) {
      return;
    }
    lastUiSoundAtRef.current = now;
    playTactileUiSound(audioCtxRef, kind);
  }, []);

  const triggerHaptic = useCallback((kind: SakugaHapticKind) => {
    if (!effectiveHapticsRef.current) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const isMicro = kind === 'light' || kind === 'tap' || kind === 'snap';
    if (isMicro && now - lastHapticAtRef.current < 35) {
      return;
    }
    lastHapticAtRef.current = now;
    fireHapticPattern(kind);
  }, []);

  const emitCheckboxBurst = useCallback(
    (x: number, y: number, isMilestone: boolean) => {
      const items: CanvasParticle[] = [];

      // Crisp B&W manga shockwave rings
      items.push({
        kind: 'ring',
        x,
        y,
        rStart: isMilestone ? 12 : 9,
        rEnd: isMilestone ? 54 : 30,
        lineWidth: isMilestone ? 2.6 : 1.9,
        age: 0,
        life: isMilestone ? 0.52 : 0.36,
        delay: 0,
      });

      if (isMilestone) {
        items.push({
          kind: 'ring',
          x,
          y,
          rStart: 10,
          rEnd: 68,
          lineWidth: 1.6,
          age: 0,
          life: 0.6,
          delay: 0.06,
        });
      }

      // Twin / triple sweeping B&W crescent slashes around checkbox
      const baseRot = Math.random() * Math.PI * 2;
      const crescentCount = isMilestone ? 4 : 2;
      for (let c = 0; c < crescentCount; c++) {
        items.push({
          kind: 'crescent',
          x,
          y,
          radius: isMilestone ? 18 + c * 6 : 13 + c * 3.5,
          startAngle: baseRot + (c * Math.PI * 2) / crescentCount,
          sweep: isMilestone ? 2.25 : 1.9,
          spinSpeed: (c % 2 === 0 ? 1 : -1) * (isMilestone ? 2.6 : 2.15),
          thickness: isMilestone ? 4.4 : 3.3,
          invert: c % 2 === 0,
          age: 0,
          life: isMilestone ? 0.44 : 0.31,
        });
      }

      // Faceted B&W crystal shards
      const shardCount = isMilestone ? 14 : 7;
      for (let i = 0; i < shardCount; i++) {
        const angle = (i / shardCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        const speed = (isMilestone ? 120 : 78) + Math.random() * (isMilestone ? 110 : 65);
        items.push({
          kind: 'shard',
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: isMilestone ? 3.8 + (i % 3) * 1.4 : 3 + (i % 2) * 1.2,
          rot: angle,
          rotSpeed: (i % 2 === 0 ? 1 : -1) * (6 + Math.random() * 6),
          invert: i % 2 === 0,
          age: 0,
          life: isMilestone ? 0.58 : 0.42,
          drag: 0.91,
        });
      }

      // Sharp manga ink impact wedges
      const wedgeCount = isMilestone ? 10 : 4;
      for (let w = 0; w < wedgeCount; w++) {
        const angle = (w / wedgeCount) * Math.PI * 2 + 0.35;
        items.push({
          kind: 'wedge',
          x,
          y,
          angle,
          speed: isMilestone ? 165 : 120,
          length: isMilestone ? 14 : 9.5,
          width: isMilestone ? 2.7 : 2,
          invert: w % 3 === 0,
          age: 0,
          life: isMilestone ? 0.36 : 0.25,
        });
      }

      // Multi-lobed B&W manga smoke clouds
      const cloudCount = isMilestone ? 7 : 3;
      for (let d = 0; d < cloudCount; d++) {
        const angle = (d / cloudCount) * Math.PI * 2 + Math.random() * 0.45;
        const speed = (isMilestone ? 54 : 34) + Math.random() * 28;
        items.push({
          kind: 'cloud',
          x: x + Math.cos(angle) * 5,
          y: y + Math.sin(angle) * 5,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          rStart: isMilestone ? 3.8 : 2.6,
          rEnd: isMilestone ? 10 : 6.2,
          lobes: 3,
          rot: Math.random() * Math.PI,
          shade: d % 2 === 0 ? 'white' : 'smoke',
          alpha: 0.85,
          age: 0,
          life: isMilestone ? 0.52 : 0.38,
        });
      }

      // Bold B&W Manga SFX stamp on milestones
      if (isMilestone) {
        const pos = clampedSfxCoords(x + 22, y - 24);
        items.push({
          kind: 'sfx',
          text: 'ドン!',
          x: pos.x,
          y: pos.y,
          vx: 10,
          vy: -22,
          fontSize: 18,
          tilt: -0.14,
          age: 0,
          life: 0.72,
        });
      }

      enqueueParticles(items);
    },
    [enqueueParticles]
  );

  const emitToastLandingVfx = useCallback(
    (isMilestone: boolean) => {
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
          length: 165,
          thickness: 5.5,
          angle: 0,
          invert: true,
          age: 0,
          life: 0.28,
        },
      ];

      // Rolling manga clouds at both landing edges of toast
      [-94, 94].forEach((dx, idx) => {
        for (let i = 0; i < 2; i++) {
          items.push({
            kind: 'cloud',
            x: cx + dx,
            y: topY + 6,
            vx: dx > 0 ? 30 + i * 16 : -(30 + i * 16),
            vy: -10 + i * 12,
            rStart: 3.2,
            rEnd: 8.8,
            lobes: 3,
            rot: i + idx,
            shade: i === 0 ? 'white' : 'smoke',
            alpha: 0.85,
            age: 0,
            life: 0.44,
          });
        }
      });

      const sfxPos = clampedSfxCoords(cx + 125, topY + 14);
      items.push({
        kind: 'sfx',
        text: isMilestone ? 'ドン!' : 'ズザッ',
        x: sfxPos.x,
        y: sfxPos.y,
        vx: 14,
        vy: -8,
        fontSize: isMilestone ? 16 : 13,
        tilt: -0.1,
        age: 0,
        life: 0.65,
      });

      enqueueParticles(items);
    },
    [enqueueParticles]
  );

  const emitTabLandingVfx = useCallback(
    (targetEl?: HTMLElement | null, direction: -1 | 0 | 1 = 0) => {
      playUiSound('tab');
      triggerHaptic('light');
      if (!effectiveVfxRef.current || !targetEl) return;
      const rect = targetEl.getBoundingClientRect();
      if (rect.width <= 0 && rect.height <= 0) return;

      const cx = rect.left + rect.width / 2;
      const bottomY = rect.bottom - 3;
      const items: CanvasParticle[] = [];

      if (direction !== 0) {
        items.push({
          kind: 'smear',
          x: cx - direction * 16,
          y: rect.top + rect.height / 2,
          vx: direction * 96,
          vy: 0,
          length: Math.min(54, rect.width * 0.8),
          thickness: 3.8,
          angle: 0,
          invert: false,
          age: 0,
          life: 0.22,
        });
      }

      [-1, 1].forEach((side) => {
        items.push({
          kind: 'cloud',
          x: cx + side * Math.min(18, rect.width * 0.25),
          y: bottomY,
          vx: side * 26,
          vy: -14,
          rStart: 2.2,
          rEnd: 5.8,
          lobes: 3,
          rot: side,
          shade: side > 0 ? 'white' : 'smoke',
          alpha: 0.82,
          age: 0,
          life: 0.34,
        });
        items.push({
          kind: 'wedge',
          x: cx + side * 6,
          y: bottomY,
          angle: side > 0 ? -0.35 : Math.PI + 0.35,
          speed: 82,
          length: 7.5,
          width: 1.6,
          invert: side > 0,
          age: 0,
          life: 0.22,
        });
      });

      if (direction !== 0) {
        const pos = clampedSfxCoords(cx + direction * 18, rect.top - 8);
        items.push({
          kind: 'sfx',
          text: 'ズザッ',
          x: pos.x,
          y: pos.y,
          vx: direction * 16,
          vy: -12,
          fontSize: 11.5,
          tilt: direction * -0.1,
          age: 0,
          life: 0.48,
        });
      }

      enqueueParticles(items);
    },
    [enqueueParticles]
  );

  const emitButtonBurstVfx = useCallback(
    (targetEl?: HTMLElement | null, optionsOrColor?: ButtonBurstOptions | string) => {
      playUiSound('tap');
      triggerHaptic('tap');
      if (!effectiveVfxRef.current || !targetEl) return;
      const rect = targetEl.getBoundingClientRect();
      if (rect.width <= 0 && rect.height <= 0) return;

      const options: ButtonBurstOptions =
        typeof optionsOrColor === 'object' && optionsOrColor !== null ? optionsOrColor : {};
      const isMajor = !!options.major;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const items: CanvasParticle[] = [];

      // Rolling B&W manga clouds & impact wedges at button corners
      const angles = [-2.45, -0.69, 0.69, 2.45];
      angles.forEach((angle, idx) => {
        const edgeX = cx + Math.cos(angle) * (rect.width * 0.38);
        const edgeY = cy + Math.sin(angle) * (rect.height * 0.38);

        items.push({
          kind: 'wedge',
          x: edgeX,
          y: edgeY,
          angle,
          speed: isMajor ? 104 : 84,
          length: isMajor ? 9.5 : 7.5,
          width: isMajor ? 2 : 1.6,
          invert: idx % 2 === 0,
          age: 0,
          life: 0.25,
        });

        items.push({
          kind: 'cloud',
          x: edgeX,
          y: edgeY,
          vx: Math.cos(angle) * (isMajor ? 34 : 24),
          vy: Math.sin(angle) * (isMajor ? 28 : 20),
          rStart: isMajor ? 2.8 : 2.1,
          rEnd: isMajor ? 7.2 : 5.2,
          lobes: 3,
          rot: idx,
          shade: idx % 2 === 0 ? 'white' : 'smoke',
          alpha: 0.85,
          age: 0,
          life: 0.34,
        });
      });

      if (isMajor) {
        const pos = clampedSfxCoords(rect.right + 10, rect.top - 8);
        items.push({
          kind: 'sfx',
          text: options.sfx || 'ドン!',
          x: pos.x,
          y: pos.y,
          vx: 12,
          vy: -16,
          fontSize: 13.5,
          tilt: -0.12,
          age: 0,
          life: 0.54,
        });
      }

      enqueueParticles(items);
    },
    [enqueueParticles]
  );

  const emitProgressSparkVfx = useCallback(
    (x: number, y: number, colorOrComplete?: string | boolean, isCompleteArg = false) => {
      const isComplete =
        typeof colorOrComplete === 'boolean' ? colorOrComplete : isCompleteArg;
      if (isComplete) {
        playUiSound('complete100');
        triggerHaptic('milestone');
      }
      if (!effectiveVfxRef.current) return;
      const items: CanvasParticle[] = [];

      if (isComplete) {
        // 100% end-of-bar B&W manga impact burst + crescent + crystal chips + ドン!
        items.push({
          kind: 'ring',
          x,
          y,
          rStart: 4,
          rEnd: 28,
          lineWidth: 2.1,
          age: 0,
          life: 0.4,
          delay: 0,
        });
        items.push({
          kind: 'crescent',
          x,
          y,
          radius: 12,
          startAngle: -1.1,
          sweep: 2.3,
          spinSpeed: 2.4,
          thickness: 3.4,
          invert: true,
          age: 0,
          life: 0.34,
        });
        for (let i = 0; i < 6; i++) {
          const angle = -Math.PI * 0.75 + (i / 5) * Math.PI * 1.5;
          items.push({
            kind: 'shard',
            x,
            y,
            vx: Math.cos(angle) * (68 + Math.random() * 45),
            vy: Math.sin(angle) * (68 + Math.random() * 45),
            size: 3.3,
            rot: angle,
            rotSpeed: (i % 2 === 0 ? 1 : -1) * 8,
            invert: i % 2 === 0,
            age: 0,
            life: 0.45,
            drag: 0.91,
          });
        }
        const pos = clampedSfxCoords(x - 10, y - 18);
        items.push({
          kind: 'sfx',
          text: 'ドン!',
          x: pos.x,
          y: pos.y,
          vx: 8,
          vy: -16,
          fontSize: 13.5,
          tilt: -0.1,
          age: 0,
          life: 0.58,
        });
      } else {
        // Leading-edge B&W manga storm cloud + lifting pebbles + subtle ゴゴゴ rumble
        items.push({
          kind: 'cloud',
          x: x - 2,
          y,
          vx: -20,
          vy: -10,
          rStart: 2.4,
          rEnd: 6.2,
          lobes: 3,
          rot: Math.random() * Math.PI,
          shade: 'white',
          alpha: 0.85,
          age: 0,
          life: 0.34,
        });
        for (let i = 0; i < 3; i++) {
          items.push({
            kind: 'pebble',
            x,
            y,
            vx: -14 - Math.random() * 24,
            vy: -28 - Math.random() * 22,
            size: 2.2,
            gravity: 110,
            invert: i % 2 === 0,
            age: 0,
            life: 0.36,
          });
        }
        const pos = clampedSfxCoords(x, y - 14);
        items.push({
          kind: 'sfx',
          text: 'ゴゴゴ',
          x: pos.x,
          y: pos.y,
          vx: 6,
          vy: -12,
          fontSize: 10.5,
          tilt: -0.06,
          age: 0,
          life: 0.44,
        });
      }

      enqueueParticles(items);
    },
    [enqueueParticles]
  );

  const emitToggleSplashVfx = useCallback(
    (targetEl?: HTMLElement | null, checked = true) => {
      playUiSound(checked ? 'toggleOn' : 'toggleOff');
      triggerHaptic('tap');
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
          vx: dir * 70,
          vy: 0,
          length: rect.width * 0.78,
          thickness: 4.2,
          angle: 0,
          invert: checked,
          age: 0,
          life: 0.21,
        },
        {
          kind: 'cloud',
          x: landX,
          y: cy,
          vx: dir * 28,
          vy: -15,
          rStart: 2.3,
          rEnd: 5.8,
          lobes: 3,
          rot: 0.4,
          shade: 'white',
          alpha: 0.82,
          age: 0,
          life: 0.34,
        },
        {
          kind: 'wedge',
          x: landX,
          y: cy,
          angle: checked ? -0.45 : Math.PI + 0.45,
          speed: 78,
          length: 7.2,
          width: 1.6,
          invert: false,
          age: 0,
          life: 0.22,
        },
        {
          kind: 'wedge',
          x: landX,
          y: cy,
          angle: checked ? 0.45 : Math.PI - 0.45,
          speed: 78,
          length: 7.2,
          width: 1.6,
          invert: true,
          age: 0,
          life: 0.22,
        },
      ];

      if (checked) {
        const pos = clampedSfxCoords(landX + 12, cy - 16);
        items.push({
          kind: 'sfx',
          text: 'カチッ',
          x: pos.x,
          y: pos.y,
          vx: 10,
          vy: -10,
          fontSize: 11,
          tilt: -0.08,
          age: 0,
          life: 0.45,
        });
      }

      enqueueParticles(items);
    },
    [enqueueParticles]
  );

  const emitDragTrailVfx = useCallback(
    (x: number, y: number, deltaY = 0) => {
      if (!effectiveVfxRef.current) return;
      const trailDir = deltaY >= 0 ? -1 : 1;
      const items: CanvasParticle[] = [
        {
          kind: 'cloud',
          x: x + (Math.random() - 0.5) * 18,
          y: y + trailDir * 10,
          vx: (Math.random() - 0.5) * 26,
          vy: trailDir * 24,
          rStart: 2.6,
          rEnd: 6.8,
          lobes: 3,
          rot: Math.random() * Math.PI,
          shade: Math.random() > 0.45 ? 'white' : 'smoke',
          alpha: 0.8,
          age: 0,
          life: 0.34,
        },
      ];
      enqueueParticles(items);
    },
    [enqueueParticles]
  );

  const emitDragReleaseVfx = useCallback(
    (x: number, y: number, snapped = false) => {
      playUiSound(snapped ? 'snap' : 'tap');
      triggerHaptic(snapped ? 'snap' : 'light');
      if (!effectiveVfxRef.current) return;
      const items: CanvasParticle[] = [
        {
          kind: 'crescent',
          x,
          y,
          radius: 16,
          startAngle: -Math.PI * 0.75,
          sweep: 1.9,
          spinSpeed: 2.2,
          thickness: 3.4,
          invert: true,
          age: 0,
          life: 0.32,
        },
        {
          kind: 'wedge',
          x: x - 14,
          y,
          angle: Math.PI,
          speed: 95,
          length: 8.5,
          width: 1.7,
          invert: false,
          age: 0,
          life: 0.24,
        },
        {
          kind: 'wedge',
          x: x + 14,
          y,
          angle: 0,
          speed: 95,
          length: 8.5,
          width: 1.7,
          invert: false,
          age: 0,
          life: 0.24,
        },
        {
          kind: 'cloud',
          x,
          y,
          vx: 0,
          vy: -12,
          rStart: 3,
          rEnd: 8.2,
          lobes: 3,
          rot: 0.5,
          shade: 'white',
          alpha: 0.84,
          age: 0,
          life: 0.38,
        },
      ];

      if (snapped) {
        const pos = clampedSfxCoords(x + 24, y - 16);
        items.push({
          kind: 'sfx',
          text: 'カチッ',
          x: pos.x,
          y: pos.y,
          vx: 10,
          vy: -12,
          fontSize: 12,
          tilt: -0.08,
          age: 0,
          life: 0.48,
        });
      }

      enqueueParticles(items);
    },
    [enqueueParticles]
  );

  const triggerCompletionVfx = useCallback(
    (options: TriggerCompletionVfxOptions = {}) => {
      if (typeof window === 'undefined') return;

      const variant: SakugaVfxVariant = options.variant || 'tick';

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

      if (effectiveHapticsRef.current) {
        fireHapticPattern(variant === 'milestone' ? 'milestone' : 'tick');
      }

      if (effectiveVfxRef.current) {
        emitCheckboxBurst(x, y, variant === 'milestone');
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
          comboCount: nextCombo,
        });

        emitToastLandingVfx(variant === 'milestone');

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
        hapticsEnabled,
        setHapticsEnabled,
        toggleHaptics,
        effectiveVfxEnabled,
        effectiveHapticsEnabled,
        playUiSound,
        triggerHaptic,
        triggerCompletionVfx,
        emitTabLandingVfx,
        emitButtonBurstVfx,
        emitProgressSparkVfx,
        emitToggleSplashVfx,
        emitDragTrailVfx,
        emitDragReleaseVfx,
      }}
    >
      {children}

      {/* Shared Viewport B&W Manga Canvas & Monochrome Floating Toast Layer */}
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
                  className="sakuga-banner pointer-events-auto flex items-center gap-2.5 pl-3 pr-2 py-2 rounded-2xl bg-[#181715] text-[#FFFDF9] border border-[#2E2C28] shadow-[0_12px_28px_-6px_rgba(24,23,21,0.34)] max-w-full"
                >
                  <span className="w-7 h-7 rounded-xl flex items-center justify-center flex-shrink-0 bg-[#FFFDF9] text-[#181715]">
                    {banner.variant === 'milestone' ? (
                      <Check size={14} strokeWidth={3} />
                    ) : (
                      <Zap size={14} strokeWidth={2.5} />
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
                    aria-label={soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
                    title={soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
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
      hapticsEnabled: true,
      setHapticsEnabled: () => {},
      toggleHaptics: () => {},
      effectiveVfxEnabled: true,
      effectiveHapticsEnabled: true,
      playUiSound: () => {},
      triggerHaptic: () => {},
      triggerCompletionVfx: () => {},
      emitTabLandingVfx: () => {},
      emitButtonBurstVfx: () => {},
      emitProgressSparkVfx: () => {},
      emitToggleSplashVfx: () => {},
      emitDragTrailVfx: () => {},
      emitDragReleaseVfx: () => {},
    };
  }
  return ctx;
};
