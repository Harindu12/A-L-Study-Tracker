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

interface BurstParticle {
  id: string;
  kind: 'diamond' | 'dot' | 'streak';
  tx: number;
  ty: number;
  angleDeg: number;
  dist: number;
  size: number;
  color: string;
  durationMs: number;
  spinDeg: number;
  rotDeg: number;
}

interface SakugaBurst {
  id: string;
  x: number;
  y: number;
  color: string;
  variant: SakugaVfxVariant;
  particles: BurstParticle[];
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
  triggerCompletionVfx: (options?: TriggerCompletionVfxOptions) => void;
}

const SakugaFeedbackContext = createContext<SakugaFeedbackContextValue | undefined>(undefined);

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
      // Gentle rising pentatonic pop based on quick combo streak
      const pentatonicSemitones = [0, 2, 4, 7, 9, 12];
      const step = pentatonicSemitones[Math.min(Math.max(0, comboCount - 1), pentatonicSemitones.length - 1)];
      const baseFreq = 523.25 * Math.pow(2, step / 12); // C5 root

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

    // Milestone: bright ascending major-9th sparkle arpeggio (C5 -> E5 -> G5 -> D6)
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

function buildParticles(
  variant: SakugaVfxVariant,
  accentColor: string
): BurstParticle[] {
  const palette = [accentColor, '#D97706', '#16A34A', '#181715'];
  const count = variant === 'milestone' ? 20 : 10;
  const particles: BurstParticle[] = [];

  for (let i = 0; i < count; i++) {
    const baseAngle = (i / count) * Math.PI * 2;
    const jitter = ((i % 3) - 1) * 0.14;
    const angle = baseAngle + jitter;
    const angleDeg = (angle * 180) / Math.PI + 90;
    const isMilestone = variant === 'milestone';

    const dist = isMilestone
      ? 38 + (i % 4) * 16
      : 22 + (i % 3) * 9;

    const kind: BurstParticle['kind'] =
      i % 3 === 0 ? 'streak' : i % 2 === 0 ? 'diamond' : 'dot';

    particles.push({
      id: `${i}_${Math.random().toString(36).slice(2, 6)}`,
      kind,
      tx: Math.cos(angle) * dist,
      ty: Math.sin(angle) * dist,
      angleDeg,
      dist,
      size: isMilestone ? (kind === 'diamond' ? 7 : 5) : kind === 'diamond' ? 5 : 4,
      color: i === 0 || i % 4 === 1 ? accentColor : palette[i % palette.length],
      durationMs: isMilestone ? 580 + (i % 3) * 70 : 390 + (i % 3) * 45,
      spinDeg: (i % 2 === 0 ? 1 : -1) * (40 + (i % 3) * 25),
      rotDeg: (i * 27) % 180,
    });
  }

  return particles;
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

  const [bursts, setBursts] = useState<SakugaBurst[]>([]);
  const [banner, setBanner] = useState<CelebrationBanner | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const comboRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });
  const bannerTimerRef = useRef<number | null>(null);
  const soundEnabledRef = useRef(soundEnabled);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    try {
      localStorage.setItem(SOUND_STORAGE_KEY, String(soundEnabled));
    } catch {
      // ignore storage quota errors
    }
  }, [soundEnabled]);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current !== null) {
        window.clearTimeout(bannerTimerRef.current);
      }
    };
  }, []);

  const setSoundEnabled = useCallback((enabled: boolean) => {
    setSoundEnabledState(enabled);
  }, []);

  const toggleSound = useCallback(() => {
    setSoundEnabledState((prev) => !prev);
  }, []);

  const triggerCompletionVfx = useCallback((options: TriggerCompletionVfxOptions = {}) => {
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

    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!prefersReducedMotion) {
      const burstId = `b_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
      const burst: SakugaBurst = {
        id: burstId,
        x,
        y,
        color,
        variant,
        particles: buildParticles(variant, color),
      };

      setBursts((prev) => [...prev.slice(-4), burst]);
      window.setTimeout(() => {
        setBursts((prev) => prev.filter((b) => b.id !== burstId));
      }, variant === 'milestone' ? 820 : 620);
    }

    if (variant === 'milestone' || nextCombo >= 2) {
      const bannerId = `m_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
      const title =
        options.title ||
        (variant === 'milestone'
          ? 'Milestone Complete!'
          : `${nextCombo}x Study Combo`);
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

      if (bannerTimerRef.current !== null) {
        window.clearTimeout(bannerTimerRef.current);
      }
      bannerTimerRef.current = window.setTimeout(() => {
        setBanner((current) => (current?.id === bannerId ? null : current));
      }, variant === 'milestone' ? 3600 : 2500);
    }
  }, []);

  return (
    <SakugaFeedbackContext.Provider
      value={{
        soundEnabled,
        setSoundEnabled,
        toggleSound,
        triggerCompletionVfx,
      }}
    >
      {children}

      {/* Viewport-Level Sakuga Particle Burst & Celebration Banner Layer */}
      {typeof document !== 'undefined' &&
        (bursts.length > 0 || banner) &&
        createPortal(
          <div className="fixed inset-0 pointer-events-none z-[1000] overflow-hidden">
            {bursts.map((burst) => (
              <div
                key={burst.id}
                style={{ left: `${burst.x}px`, top: `${burst.y}px` }}
                className="fixed"
              >
                {/* Primary Shockwave Ring */}
                <span
                  className="sakuga-ring block rounded-full border-2"
                  style={{
                    width: burst.variant === 'milestone' ? '34px' : '22px',
                    height: burst.variant === 'milestone' ? '34px' : '22px',
                    borderColor: burst.color,
                  }}
                />
                {/* Secondary Offset Ring on Milestones */}
                {burst.variant === 'milestone' && (
                  <span
                    className="sakuga-ring block rounded-full border"
                    style={{
                      width: '24px',
                      height: '24px',
                      borderColor: '#D97706',
                      animationDelay: '75ms',
                    }}
                  />
                )}

                {/* Radial Impact Streaks & Geometric Sparks */}
                {burst.particles.map((p) => {
                  if (p.kind === 'streak') {
                    return (
                      <span
                        key={p.id}
                        className="sakuga-streak block rounded-full"
                        style={
                          {
                            width: burst.variant === 'milestone' ? '2.5px' : '2px',
                            height: burst.variant === 'milestone' ? '12px' : '9px',
                            backgroundColor: p.color,
                            '--sakuga-angle': `${p.angleDeg}deg`,
                            '--sakuga-dist': `${p.dist}px`,
                            '--sakuga-dur': `${p.durationMs}ms`,
                          } as React.CSSProperties
                        }
                      />
                    );
                  }

                  return (
                    <span
                      key={p.id}
                      className={`sakuga-particle block ${
                        p.kind === 'dot' ? 'rounded-full' : 'rounded-[1.5px]'
                      }`}
                      style={
                        {
                          width: `${p.size}px`,
                          height: `${p.size}px`,
                          backgroundColor: p.color,
                          '--sakuga-tx': `${p.tx}px`,
                          '--sakuga-ty': `${p.ty}px`,
                          '--sakuga-rot': `${p.rotDeg}deg`,
                          '--sakuga-spin': `${p.spinDeg}deg`,
                          '--sakuga-dur': `${p.durationMs}ms`,
                        } as React.CSSProperties
                      }
                    />
                  );
                })}
              </div>
            ))}

            {/* Floating Editorial Momentum & Milestone Toast */}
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
      triggerCompletionVfx: () => {},
    };
  }
  return ctx;
};
