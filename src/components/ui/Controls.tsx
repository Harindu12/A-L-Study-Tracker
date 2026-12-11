import React, { useEffect, useRef } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Check } from 'lucide-react';
import { useSakugaFeedback } from '../../sakugaFeedback';
import { IOS_BOUNCE_SPRING, IOS_TAP_SPRING } from './MotionPrimitives';

/* ─────────────────────────── AppButton ─────────────────────────── */

export interface AppButtonProps {
  children: React.ReactNode;
  variant?: 'primary' | 'secondary' | 'danger';
  type?: 'button' | 'submit';
  disabled?: boolean;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
  title?: string;
  ariaLabel?: string;
  fullWidth?: boolean;
}

export const AppButton: React.FC<AppButtonProps> = ({
  children,
  variant = 'primary',
  type = 'button',
  disabled = false,
  onClick,
  className = '',
  title,
  ariaLabel,
  fullWidth = false,
}) => {
  const { playUiSound, triggerHaptic } = useSakugaFeedback();
  const prefersReduced = useReducedMotion();

  const isDanger = variant === 'danger' || className.includes('sk-danger');
  const isFull = fullWidth || className.includes('sk-full');
  const isHeader = className.includes('sk-header');
  const isLarge = className.includes('sk-lg');

  const cleanedClass = className
    .replace(/\bsk-(compact|header|full|primary-solid|danger|lg)\b/g, '')
    .trim();

  const variantClasses = isDanger
    ? 'bg-[#FFFDF9] text-[#DC2626] border border-[#FECACA] hover:bg-[#FEF2F2] hover:border-[#FCA5A5]'
    : variant === 'secondary'
    ? 'bg-[#FFFDF9] text-[#181715] border border-[#E4E0D8] hover:bg-[#F3F0E9] hover:border-[#D6D1C7]'
    : 'bg-[#181715] text-[#FFFDF9] border border-[#181715] hover:bg-[#2E2C28] shadow-[0_1px_2px_rgba(24,23,21,0.1)]';

  const sizeClasses = isHeader
    ? 'px-3 py-1.5 text-[12.5px] min-h-[34px]'
    : isLarge
    ? 'px-4 py-3 text-[14.5px] min-h-[48px]'
    : 'px-3.5 py-2 text-[13px] min-h-[38px]';

  return (
    <motion.button
      type={type}
      disabled={disabled}
      title={title}
      aria-label={ariaLabel}
      whileTap={disabled || prefersReduced ? undefined : { scale: 0.96 }}
      transition={prefersReduced ? { duration: 0 } : IOS_TAP_SPRING}
      onClick={(e) => {
        if (disabled) return;
        playUiSound('tap');
        triggerHaptic('tap');
        onClick?.(e);
      }}
      className={`inline-flex items-center justify-center gap-1.5 rounded-xl font-sans font-semibold tracking-tight transition-colors cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#181715]/30 disabled:opacity-45 disabled:cursor-not-allowed ${
        isFull ? 'w-full' : ''
      } ${sizeClasses} ${variantClasses} ${cleanedClass}`}
    >
      {children}
    </motion.button>
  );
};

/* ─────────────────────────── AppCheckbox ─────────────────────────── */

export interface AppCheckboxProps {
  checked: boolean;
  onChange: (checked: boolean, el: HTMLButtonElement) => void;
  children?: React.ReactNode;
  disabled?: boolean;
  ariaLabel?: string;
  title?: string;
  className?: string;
  stopPropagation?: boolean;
}

export const AppCheckbox: React.FC<AppCheckboxProps> = ({
  checked,
  onChange,
  children,
  disabled = false,
  ariaLabel,
  title,
  className = '',
  stopPropagation = false,
}) => {
  const prefersReduced = useReducedMotion();
  const hasInteractedRef = useRef(false);
  const isRow = className.includes('sk-row');
  const cleanedClass = className.replace(/\bsk-(compact|row)\b/g, '').trim();

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (stopPropagation) e.stopPropagation();
    if (disabled) return;
    hasInteractedRef.current = true;
    onChange(!checked, e.currentTarget);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (stopPropagation) e.stopPropagation();
  };

  const bounceAnimation =
    !prefersReduced && hasInteractedRef.current
      ? { scale: checked ? [0.82, 1.2, 1] : [0.95, 0.88, 1] }
      : { scale: 1 };

  if (!children) {
    return (
      <motion.button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={ariaLabel}
        title={title}
        disabled={disabled}
        whileTap={disabled || prefersReduced ? undefined : { scale: 0.94 }}
        transition={prefersReduced ? { duration: 0 } : IOS_TAP_SPRING}
        onClick={handleClick}
        onPointerDown={handlePointerDown}
        className={`inline-flex items-center justify-center ${
          isRow ? 'w-8 h-8' : 'w-7 h-7'
        } rounded-lg cursor-pointer select-none flex-shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#181715]/30 disabled:opacity-45 disabled:cursor-not-allowed ${cleanedClass}`}
      >
        <motion.span
          aria-hidden="true"
          animate={bounceAnimation}
          transition={
            prefersReduced
              ? { duration: 0 }
              : { duration: 0.28, ease: [0.22, 1.4, 0.36, 1] }
          }
          className={`w-[21px] h-[21px] rounded-[6px] border-[1.75px] flex items-center justify-center transition-colors duration-150 ${
            checked
              ? 'bg-[#16A34A] border-[#16A34A] text-[#FFFDF9]'
              : 'bg-[#FFFDF9] border-[#C8C3B8] hover:border-[#181715]'
          }`}
        >
          {checked && <Check size={13} strokeWidth={2.9} />}
        </motion.span>
      </motion.button>
    );
  }

  return (
    <motion.button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={ariaLabel}
      title={title}
      disabled={disabled}
      whileTap={disabled || prefersReduced ? undefined : { scale: 0.96 }}
      transition={prefersReduced ? { duration: 0 } : IOS_TAP_SPRING}
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      className={`inline-flex items-center gap-2 text-[12.5px] font-sans font-semibold text-[#181715] cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#181715]/30 rounded-lg py-1 disabled:opacity-45 disabled:cursor-not-allowed ${cleanedClass}`}
    >
      <motion.span
        aria-hidden="true"
        animate={bounceAnimation}
        transition={
          prefersReduced
            ? { duration: 0 }
            : { duration: 0.28, ease: [0.22, 1.4, 0.36, 1] }
        }
        className={`w-[19px] h-[19px] rounded-[6px] border-[1.75px] flex items-center justify-center flex-shrink-0 transition-colors duration-150 ${
          checked
            ? 'bg-[#16A34A] border-[#16A34A] text-[#FFFDF9]'
            : 'bg-[#FFFDF9] border-[#C8C3B8] hover:border-[#181715]'
        }`}
      >
        {checked && <Check size={12} strokeWidth={2.9} />}
      </motion.span>
      <span>{children}</span>
    </motion.button>
  );
};

/* ─────────────────────────── AppRadioGroup ─────────────────────────── */

export interface AppRadioOption {
  value: string;
  label: string;
}

export interface AppRadioGroupProps {
  label: string;
  options: AppRadioOption[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
}

export const AppRadioGroup: React.FC<AppRadioGroupProps> = ({
  label,
  options,
  value,
  onChange,
  disabled = false,
  className = '',
}) => {
  const { playUiSound, triggerHaptic } = useSakugaFeedback();
  const prefersReduced = useReducedMotion();
  const cleanedClass = className.replace(/\bsk-inline\b/g, '').trim();

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`grid grid-cols-3 gap-2 ${cleanedClass}`}
    >
      {options.map((opt) => {
        const isSelected = opt.value === value;
        return (
          <motion.button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={isSelected}
            disabled={disabled}
            whileTap={disabled || prefersReduced ? undefined : { scale: 0.96 }}
            transition={prefersReduced ? { duration: 0 } : IOS_TAP_SPRING}
            onClick={() => {
              if (disabled || isSelected) return;
              playUiSound('snap');
              triggerHaptic('tap');
              onChange(opt.value);
            }}
            className={`min-h-[38px] px-2.5 py-2 rounded-xl border text-[12.5px] font-sans font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#181715]/30 disabled:opacity-45 disabled:cursor-not-allowed ${
              isSelected
                ? 'bg-[#181715] border-[#181715] text-[#FFFDF9] shadow-[0_1px_2px_rgba(24,23,21,0.12)]'
                : 'bg-[#F6F4EF] border-[#E4E0D8] text-[#57534E] hover:border-[#C8C3B8] hover:text-[#181715]'
            }`}
          >
            <span
              aria-hidden="true"
              className={`w-2 h-2 rounded-full flex-shrink-0 ${
                isSelected ? 'bg-[#FFFDF9]' : 'bg-[#C8C3B8]'
              }`}
            />
            <span className="truncate">{opt.label}</span>
          </motion.button>
        );
      })}
    </div>
  );
};

/* ─────────────────────────── AppInput ─────────────────────────── */

export interface AppInputProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
  type?: 'text' | 'email' | 'search' | 'url' | 'tel' | 'password';
  disabled?: boolean;
  className?: string;
  autoFocus?: boolean;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onBlur?: () => void;
}

export const AppInput: React.FC<AppInputProps> = ({
  value,
  onChange,
  label,
  placeholder = '',
  type = 'text',
  disabled = false,
  className = '',
  autoFocus = false,
  onKeyDown,
  onBlur,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cleanedClass = className.replace(/\bsk-block\b/g, '').trim();

  useEffect(() => {
    if (autoFocus) {
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [autoFocus]);

  return (
    <input
      ref={inputRef}
      type={type}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
      placeholder={placeholder}
      aria-label={label || placeholder || 'Text input'}
      disabled={disabled}
      className={`w-full px-3.5 py-2.5 text-sm font-sans font-medium text-[#181715] placeholder:text-[#A8A29E] bg-[#FFFDF9] border border-[#E4E0D8] rounded-xl focus:outline-none focus:border-[#181715] transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${cleanedClass}`}
    />
  );
};

/* ─────────────────────────── AppProgressBar ─────────────────────────── */

export interface AppProgressBarProps {
  percentage: number;
  label?: string;
  doneLabel?: string;
  color?: string;
  className?: string;
}

export const AppProgressBar: React.FC<AppProgressBarProps> = ({
  percentage,
  label = 'Progress',
  color,
  className = '',
}) => {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percentage) ? percentage : 0));
  const initializedRef = useRef(false);
  const prevPctRef = useRef(clamped);
  const { playUiSound, triggerHaptic } = useSakugaFeedback();
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    if (!initializedRef.current) {
      initializedRef.current = true;
      prevPctRef.current = clamped;
      return;
    }
    if (prevPctRef.current < 100 && clamped >= 100) {
      playUiSound('complete100');
      triggerHaptic('milestone');
    }
    prevPctRef.current = clamped;
  }, [clamped, playUiSound, triggerHaptic]);

  const fillColor = clamped >= 100 ? '#16A34A' : color || '#181715';

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      className={`w-full ${className}`}
    >
      <div className="w-full h-1.5 rounded-full bg-[#E4E0D8] overflow-hidden">
        <motion.div
          className="w-full h-full rounded-full origin-left"
          initial={false}
          animate={{ scaleX: clamped / 100 }}
          transition={
            prefersReduced
              ? { duration: 0 }
              : { type: 'spring', stiffness: 280, damping: 30 }
          }
          style={{ backgroundColor: fillColor }}
        />
      </div>
    </div>
  );
};

/* ─────────────────────────── AppSegmentedControl ─────────────────────────── */

export interface AppTabOption<T extends string> {
  id: T;
  label: string;
}

export interface AppSegmentedControlProps<T extends string> {
  options: AppTabOption<T>[];
  value: T;
  onChange: (nextValue: T) => void;
  label?: string;
  className?: string;
  fullWidth?: boolean;
}

export function AppSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label = 'Tabs',
  className = '',
  fullWidth = false,
}: AppSegmentedControlProps<T>) {
  const { emitTabLandingVfx } = useSakugaFeedback();
  const prefersReduced = useReducedMotion();

  return (
    <div
      role="tablist"
      aria-label={label}
      className={`${
        fullWidth ? 'flex w-full' : 'inline-flex'
      } items-center gap-0.5 p-[3px] min-h-[38px] rounded-[14px] bg-[#EDEAE2] border border-[#DFDAD0] ${className}`}
    >
      {options.map((opt) => {
        const isActive = opt.id === value;
        return (
          <motion.button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            whileTap={prefersReduced ? undefined : { scale: 0.96 }}
            transition={prefersReduced ? { duration: 0 } : IOS_TAP_SPRING}
            onClick={(e) => {
              if (!isActive) {
                emitTabLandingVfx(e.currentTarget, 0);
              }
              onChange(opt.id);
            }}
            className={`${
              fullWidth ? 'flex-1' : ''
            } px-2 sm:px-3 h-[30px] rounded-[11px] text-[11.5px] sm:text-[12px] font-sans inline-flex items-center justify-center transition-colors cursor-pointer select-none whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#181715]/30 ${
              isActive
                ? 'bg-[#FFFDF9] text-[#181715] font-semibold shadow-[0_1px_2px_rgba(24,23,21,0.08)]'
                : 'text-[#6B655D] font-medium hover:text-[#181715]'
            }`}
          >
            {opt.label}
          </motion.button>
        );
      })}
    </div>
  );
}

/* ─────────────────────────── AppSwitch ─────────────────────────── */

export interface AppSwitchProps {
  checked: boolean;
  onToggle: () => void;
  ariaLabel: string;
  accentColor?: string;
}

export const AppSwitch: React.FC<AppSwitchProps> = ({
  checked,
  onToggle,
  ariaLabel,
  accentColor = '#16A34A',
}) => {
  const { emitToggleSplashVfx } = useSakugaFeedback();
  const prefersReduced = useReducedMotion();

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    emitToggleSplashVfx(e.currentTarget, !checked, accentColor);
    onToggle();
  };

  return (
    <motion.button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      whileTap={prefersReduced ? undefined : { scale: 0.95 }}
      transition={prefersReduced ? { duration: 0 } : IOS_TAP_SPRING}
      onClick={handleClick}
      style={{
        backgroundColor: checked ? accentColor : '#E4E0D8',
      }}
      className="relative w-11 h-6 rounded-full p-0.5 transition-colors duration-200 cursor-pointer flex-shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#181715]"
    >
      <motion.span
        initial={false}
        animate={{ x: checked ? 20 : 0 }}
        transition={prefersReduced ? { duration: 0 } : IOS_BOUNCE_SPRING}
        className="block w-5 h-5 rounded-full bg-[#FFFDF9] shadow-[0_1px_2px_rgba(24,23,21,0.2)]"
      />
    </motion.button>
  );
};
