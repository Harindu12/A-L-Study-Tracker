import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSakugaFeedback } from '../../sakugaFeedback';

interface SakugaProgressBarProps {
  percentage: number;
  color: string;
  heightClass?: string;
  className?: string;
}

export const SakugaProgressBar: React.FC<SakugaProgressBarProps> = ({
  percentage,
  color,
  heightClass = 'h-1.5',
  className = '',
}) => {
  const { emitProgressSparkVfx, effectiveVfxEnabled } = useSakugaFeedback();
  const clamped = Math.max(0, Math.min(100, percentage));
  const trackRef = useRef<HTMLDivElement | null>(null);
  const prevPctRef = useRef<number | null>(null);
  const [isClimbing, setIsClimbing] = useState(false);

  useEffect(() => {
    if (prevPctRef.current === null) {
      prevPctRef.current = clamped;
      return;
    }

    const prev = prevPctRef.current;
    prevPctRef.current = clamped;

    if (clamped > prev && trackRef.current) {
      const rect = trackRef.current.getBoundingClientRect();
      if (rect.width > 0) {
        const tipX = rect.left + (rect.width * clamped) / 100;
        const tipY = rect.top + rect.height / 2;
        const hitComplete = clamped >= 100 && prev < 100;
        emitProgressSparkVfx(tipX, tipY, color, hitComplete);
      }

      if (effectiveVfxEnabled) {
        setIsClimbing(true);
        const timer = window.setTimeout(() => setIsClimbing(false), 320);
        return () => window.clearTimeout(timer);
      }
    }
  }, [clamped, color, emitProgressSparkVfx, effectiveVfxEnabled]);

  return (
    <div
      ref={trackRef}
      className={`relative w-full ${heightClass} rounded-full bg-[#EFECE6] overflow-hidden ${
        isClimbing && effectiveVfxEnabled ? 'sakuga-progress-rumble' : ''
      } ${className}`}
    >
      <div
        className="relative h-full rounded-full transition-[width] duration-300 ease-out"
        style={{
          width: `${clamped}%`,
          backgroundColor: color,
        }}
      >
        {isClimbing && clamped > 0 && (
          <span
            aria-hidden="true"
            className="absolute right-0 top-0 bottom-0 w-2.5 rounded-full bg-[#FFFDF9]/85"
          />
        )}
      </div>
    </div>
  );
};

export interface SakugaTabOption<T extends string> {
  id: T;
  label: string;
}

interface SakugaSegmentedControlProps<T extends string> {
  options: SakugaTabOption<T>[];
  value: T;
  onChange: (nextValue: T) => void;
  className?: string;
  buttonClassName?: string;
  fullWidth?: boolean;
}

export function SakugaSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className = '',
  buttonClassName = '',
  fullWidth = false,
}: SakugaSegmentedControlProps<T>) {
  const { emitTabLandingVfx, effectiveVfxEnabled } = useSakugaFeedback();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const prevIndexRef = useRef<number>(options.findIndex((o) => o.id === value));

  const [indicator, setIndicator] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });
  const [smearing, setSmearing] = useState(false);

  const measureActive = () => {
    const activeBtn = buttonRefs.current[value];
    if (!activeBtn) {
      setIndicator((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }
    setIndicator({
      left: activeBtn.offsetLeft,
      width: activeBtn.offsetWidth,
      ready: true,
    });
  };

  useLayoutEffect(() => {
    measureActive();
  }, [value, options.map((o) => `${o.id}:${o.label}`).join('|')]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      measureActive();
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, [value]);

  const handleSelect = (optId: T, idx: number, el: HTMLButtonElement) => {
    if (optId === value) return;
    const prevIdx = prevIndexRef.current;
    const direction: -1 | 0 | 1 = idx > prevIdx ? 1 : idx < prevIdx ? -1 : 0;
    prevIndexRef.current = idx;

    if (effectiveVfxEnabled) {
      setSmearing(true);
      window.setTimeout(() => setSmearing(false), 180);
      emitTabLandingVfx(el, direction);
    }

    onChange(optId);
  };

  return (
    <div
      ref={containerRef}
      className={`relative ${
        fullWidth ? 'flex w-full' : 'inline-flex'
      } items-center bg-[#EDEAE2] p-0.5 sm:p-1 rounded-xl border border-[#E4E0D8] ${className}`}
    >
      {/* Sliding stretch-smear active pill */}
      {indicator.ready && (
        <span
          aria-hidden="true"
          style={{
            width: `${indicator.width}px`,
            transform: `translateX(${indicator.left}px) ${
              smearing && effectiveVfxEnabled ? 'scaleX(1.09) scaleY(0.93)' : 'scaleX(1) scaleY(1)'
            }`,
            transition: effectiveVfxEnabled
              ? 'transform 220ms cubic-bezier(0.22, 1.35, 0.36, 1), width 220ms cubic-bezier(0.22, 1.35, 0.36, 1)'
              : 'transform 120ms ease, width 120ms ease',
          }}
          className="absolute left-0 top-0.5 bottom-0.5 sm:top-1 sm:bottom-1 rounded-lg bg-[#FFFDF9] shadow-[0_1px_2px_rgba(24,23,21,0.06)] pointer-events-none"
        />
      )}

      {options.map((opt, idx) => {
        const isSelected = value === opt.id;
        return (
          <button
            key={opt.id}
            ref={(el) => {
              buttonRefs.current[opt.id] = el;
            }}
            type="button"
            onClick={(e) => handleSelect(opt.id, idx, e.currentTarget)}
            className={`relative z-10 ${
              fullWidth ? 'flex-1' : ''
            } transition-colors cursor-pointer select-none whitespace-nowrap tabular-nums ${
              isSelected ? 'text-[#181715]' : 'text-[#78716C] hover:text-[#181715]'
            } ${buttonClassName}`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

interface SakugaSwitchProps {
  checked: boolean;
  onToggle: () => void;
  ariaLabel: string;
  accentColor?: string;
}

export const SakugaSwitch: React.FC<SakugaSwitchProps> = ({
  checked,
  onToggle,
  ariaLabel,
  accentColor = '#181715',
}) => {
  const { emitToggleSplashVfx, effectiveVfxEnabled } = useSakugaFeedback();
  const [flipKey, setFlipKey] = useState(0);

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const nextChecked = !checked;
    if (effectiveVfxEnabled) {
      setFlipKey((k) => k + 1);
      emitToggleSplashVfx(e.currentTarget, nextChecked, accentColor);
    }
    onToggle();
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={handleClick}
      style={{
        backgroundColor: checked ? accentColor : '#E4E0D8',
      }}
      className="relative w-11 h-6 rounded-full p-0.5 transition-colors duration-200 cursor-pointer flex-shrink-0 overflow-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#181715]"
    >
      {flipKey > 0 && checked && (
        <span
          key={`wash_${flipKey}`}
          aria-hidden="true"
          className="sakuga-track-wash absolute inset-0 bg-gradient-to-r from-transparent via-white/35 to-transparent pointer-events-none"
        />
      )}
      <span
        key={`knob_${flipKey}`}
        className={`block w-5 h-5 rounded-full bg-[#FFFDF9] shadow-[0_1px_2px_rgba(24,23,21,0.2)] transition-transform duration-200 ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      >
        <span
          key={`smear_${flipKey}`}
          className={`block w-full h-full rounded-full ${
            flipKey > 0 ? 'sakuga-knob-smear' : ''
          }`}
        />
      </span>
    </button>
  );
};
