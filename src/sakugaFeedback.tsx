import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  ReactNode,
} from 'react';

const SOUND_STORAGE_KEY = 'al_study_tracker_sound_enabled';
const HAPTICS_STORAGE_KEY = 'al_study_tracker_haptics_enabled';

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

interface SakugaFeedbackContextValue {
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  toggleSound: () => void;
  hapticsEnabled: boolean;
  setHapticsEnabled: (enabled: boolean) => void;
  toggleHaptics: () => void;
  effectiveVfxEnabled: boolean;
  effectiveHapticsEnabled: boolean;
  playUiSound: (kind: SakugaSoundKind) => void;
  triggerHaptic: (kind: SakugaHapticKind) => void;
  showToast: (message: string) => void;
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
  emitToggleSplashVfx: (
    targetEl?: HTMLElement | null,
    checked?: boolean,
    color?: string
  ) => void;
  emitDragTrailVfx: (x: number, y: number, deltaY?: number) => void;
  emitDragReleaseVfx: (x: number, y: number, snapped?: boolean) => void;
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
      const baseFreq = 493.88 * Math.pow(2, step / 12);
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

  const effectiveVfxEnabled = !prefersReducedMotion;
  const effectiveHapticsEnabled = hapticsEnabled && !prefersReducedMotion;
  const effectiveHapticsRef = useRef(effectiveHapticsEnabled);
  effectiveHapticsRef.current = effectiveHapticsEnabled;

  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  const audioCtxRef = useRef<AudioContext | null>(null);
  const comboRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });
  const lastUiSoundAtRef = useRef<number>(0);
  const lastHapticAtRef = useRef<number>(0);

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
      localStorage.setItem(HAPTICS_STORAGE_KEY, String(hapticsEnabled));
    } catch {
      // ignore storage quota errors
    }
  }, [hapticsEnabled]);

  const setSoundEnabled = useCallback((enabled: boolean) => {
    setSoundEnabledState(enabled);
  }, []);

  const toggleSound = useCallback(() => {
    setSoundEnabledState((prev) => !prev);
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

  const showToast = useCallback((_message: string) => {
    // Confirmation toast messages intentionally disabled
  }, []);

  const emitTabLandingVfx = useCallback(
    (_targetEl?: HTMLElement | null, _direction: -1 | 0 | 1 = 0) => {
      playUiSound('tab');
      triggerHaptic('light');
    },
    [playUiSound, triggerHaptic]
  );

  const emitButtonBurstVfx = useCallback(
    (_targetEl?: HTMLElement | null, _optionsOrColor?: ButtonBurstOptions | string) => {
      playUiSound('tap');
      triggerHaptic('tap');
    },
    [playUiSound, triggerHaptic]
  );

  const emitToggleSplashVfx = useCallback(
    (_targetEl?: HTMLElement | null, checked = true) => {
      playUiSound(checked ? 'toggleOn' : 'toggleOff');
      triggerHaptic('tap');
    },
    [playUiSound, triggerHaptic]
  );

  const emitDragTrailVfx = useCallback(() => {
    // Drag trail particles removed in favor of real Sakuga VFX control effects
  }, []);

  const emitDragReleaseVfx = useCallback(
    (_x: number, _y: number, snapped = false) => {
      playUiSound(snapped ? 'snap' : 'tap');
      triggerHaptic(snapped ? 'snap' : 'light');
    },
    [playUiSound, triggerHaptic]
  );

  const triggerCompletionVfx = useCallback(
    (options: TriggerCompletionVfxOptions = {}) => {
      if (typeof window === 'undefined') return;
      const variant: SakugaVfxVariant = options.variant || 'tick';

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
    },
    []
  );

  return (
    <SakugaFeedbackContext.Provider
      value={{
        soundEnabled,
        setSoundEnabled,
        toggleSound,
        hapticsEnabled,
        setHapticsEnabled,
        toggleHaptics,
        effectiveVfxEnabled,
        effectiveHapticsEnabled,
        playUiSound,
        triggerHaptic,
        showToast,
        triggerCompletionVfx,
        emitTabLandingVfx,
        emitButtonBurstVfx,
        emitToggleSplashVfx,
        emitDragTrailVfx,
        emitDragReleaseVfx,
      }}
    >
      {children}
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
      hapticsEnabled: true,
      setHapticsEnabled: () => {},
      toggleHaptics: () => {},
      effectiveVfxEnabled: true,
      effectiveHapticsEnabled: true,
      playUiSound: () => {},
      triggerHaptic: () => {},
      showToast: () => {},
      triggerCompletionVfx: () => {},
      emitTabLandingVfx: () => {},
      emitButtonBurstVfx: () => {},
      emitToggleSplashVfx: () => {},
      emitDragTrailVfx: () => {},
      emitDragReleaseVfx: () => {},
    };
  }
  return ctx;
};
