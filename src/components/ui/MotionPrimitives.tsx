import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AnimatePresence,
  animate,
  motion,
  useDragControls,
  useIsomorphicLayoutEffect,
  useMotionValue,
  useReducedMotion,
} from 'motion/react';
import { useSakugaFeedback } from '../../sakugaFeedback';

export const IOS_SCREEN_SPRING = {
  type: 'spring' as const,
  stiffness: 300,
  damping: 30,
  mass: 0.9,
};

export const IOS_TAP_SPRING = {
  type: 'spring' as const,
  stiffness: 520,
  damping: 32,
  mass: 0.6,
};

export const IOS_MODAL_SPRING = {
  type: 'spring' as const,
  stiffness: 320,
  damping: 32,
  mass: 0.9,
};

export const IOS_BOUNCE_SPRING = {
  type: 'spring' as const,
  stiffness: 560,
  damping: 18,
};

export function getStaggerItemProps(index: number, prefersReduced: boolean | null) {
  if (prefersReduced) {
    return {
      initial: false as const,
      animate: { opacity: 1, y: 0 },
      transition: { duration: 0 },
    };
  }
  const cappedDelay = index < 8 ? index * 0.04 : 0;
  return {
    initial: { opacity: 0, y: 12 },
    animate: { opacity: 1, y: 0 },
    transition: {
      type: 'spring' as const,
      stiffness: 340,
      damping: 28,
      delay: cappedDelay,
    },
  };
}

interface StaggerItemProps {
  index: number;
  className?: string;
  children: React.ReactNode;
}

export const StaggerItem: React.FC<StaggerItemProps> = ({ index, className, children }) => {
  const prefersReduced = useReducedMotion();
  const props = getStaggerItemProps(index, prefersReduced);
  return (
    <motion.div
      initial={props.initial}
      animate={props.animate}
      transition={props.transition}
      className={className}
    >
      {children}
    </motion.div>
  );
};

interface SpringModalDragContextValue {
  startDrag: (e: React.PointerEvent) => void;
}

const SpringModalDragContext = createContext<SpringModalDragContextValue>({
  startDrag: () => {},
});

export function useSpringModalDrag() {
  return useContext(SpringModalDragContext);
}

interface SpringModalProps {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
  panelClassName?: string;
  backdropClassName?: string;
  playAudio?: boolean;
  dragDismissMode?: 'sheet' | 'header' | 'none';
}

export const SpringModal: React.FC<SpringModalProps> = ({
  isOpen,
  onClose,
  children,
  panelClassName = 'w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-6 border border-[#E4E0D8] shadow-2xl bg-[#FFFDF9] max-h-[90dvh] overflow-y-auto',
  backdropClassName = 'fixed inset-0 z-[999] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#181715]/45',
  playAudio = true,
  dragDismissMode = 'sheet',
}) => {
  const { playUiSound } = useSakugaFeedback();
  const prefersReduced = useReducedMotion();
  const dragControls = useDragControls();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const prevOpenRef = useRef(isOpen);

  useEffect(() => {
    if (!playAudio) {
      prevOpenRef.current = isOpen;
      return;
    }
    if (isOpen && !prevOpenRef.current) {
      playUiSound('open');
    } else if (!isOpen && prevOpenRef.current) {
      playUiSound('close');
    }
    prevOpenRef.current = isOpen;
  }, [isOpen, playAudio, playUiSound]);

  const startDrag = (e: React.PointerEvent) => {
    if (prefersReduced || dragDismissMode === 'none') return;
    dragControls.start(e);
  };

  const handleSheetPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (prefersReduced || dragDismissMode !== 'sheet') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const target = e.target as HTMLElement | null;
    if (
      target &&
      target.closest('input, textarea, select, option, [contenteditable="true"]')
    ) {
      return;
    }

    const panelEl = panelRef.current;
    if (!panelEl || panelEl.scrollTop > 1) return;

    const startX = e.clientX;
    const startY = e.clientY;
    let decided = false;

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
    };

    const onMove = (moveEvent: PointerEvent) => {
      if (decided) return;
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;

      if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
      decided = true;
      cleanup();

      if (
        panelEl.scrollTop <= 1 &&
        dy > 6 &&
        Math.abs(dy) > Math.abs(dx)
      ) {
        dragControls.start(moveEvent);
      }
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', cleanup, { passive: true });
    window.addEventListener('pointercancel', cleanup, { passive: true });
  };

  if (typeof document === 'undefined') return null;

  const canDrag = !prefersReduced && dragDismissMode !== 'none';

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="spring-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={prefersReduced ? { duration: 0 } : { duration: 0.18, ease: 'easeOut' }}
          className={backdropClassName}
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
        >
          <motion.div
            ref={panelRef}
            key="spring-modal-panel"
            initial={prefersReduced ? { opacity: 1, y: 0 } : { opacity: 0, y: '100%' }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? { opacity: 0, y: 0 } : { opacity: 0, y: '100%' }}
            transition={prefersReduced ? { duration: 0 } : IOS_MODAL_SPRING}
            drag={canDrag ? 'y' : false}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0 }}
            dragElastic={{ top: 0, bottom: 0.45 }}
            dragSnapToOrigin
            onDragEnd={(_, info) => {
              if (!canDrag) return;
              if (info.offset.y > 85 || info.velocity.y > 400) {
                onClose();
              }
            }}
            onPointerDown={handleSheetPointerDown}
            className={panelClassName}
            onClick={(e) => e.stopPropagation()}
          >
            <SpringModalDragContext.Provider value={{ startDrag }}>
              {children}
            </SpringModalDragContext.Provider>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};

interface SmoothAccordionProps {
  isOpen: boolean;
  children: React.ReactNode;
  className?: string;
}

export const SmoothAccordion: React.FC<SmoothAccordionProps> = ({
  isOpen,
  children,
  className = '',
}) => {
  const prefersReduced = useReducedMotion();

  return (
    <AnimatePresence initial={false}>
      {isOpen && (
        <motion.div
          initial={prefersReduced ? false : { opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
          transition={
            prefersReduced
              ? { duration: 0 }
              : { type: 'spring', stiffness: 360, damping: 30 }
          }
          className={className}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
};

interface RollingNumberProps {
  value: number;
  prefix?: string;
  suffix?: string;
  className?: string;
  durationMs?: number;
}

export const RollingNumber: React.FC<RollingNumberProps> = ({
  value,
  prefix = '',
  suffix = '',
  className = '',
  durationMs = 280,
}) => {
  const safeTarget = Number.isFinite(value) ? value : 0;
  const [display, setDisplay] = useState<number>(safeTarget);
  const currentRef = useRef<number>(safeTarget);

  useEffect(() => {
    const startVal = currentRef.current;
    if (startVal === safeTarget) return;

    if (
      typeof window === 'undefined' ||
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    ) {
      currentRef.current = safeTarget;
      setDisplay(safeTarget);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.round(startVal + (safeTarget - startVal) * eased);
      currentRef.current = next;
      setDisplay(next);

      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        currentRef.current = safeTarget;
        setDisplay(safeTarget);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [safeTarget, durationMs]);

  return (
    <span className={`tabular-nums ${className}`}>
      {prefix}
      {display}
      {suffix}
    </span>
  );
};

interface RollingRatioProps {
  numerator: number;
  denominator: number;
  separator?: string;
  className?: string;
}

export const RollingRatio: React.FC<RollingRatioProps> = ({
  numerator,
  denominator,
  separator = ' / ',
  className = '',
}) => {
  return (
    <span className={`tabular-nums ${className}`}>
      <RollingNumber value={numerator} />
      {separator}
      <RollingNumber value={denominator} />
    </span>
  );
};

export type WarmPaneState = 'active' | 'outgoing' | 'hidden';

interface WarmScreenPaneProps {
  paneState: WarmPaneState;
  enterX: string;
  exitX: string;
  transitionKey: number;
  onExitDone?: () => void;
  className?: string;
  children: React.ReactNode;
}

export const WarmScreenPane: React.FC<WarmScreenPaneProps> = ({
  paneState,
  enterX,
  exitX,
  transitionKey,
  onExitDone,
  className = '',
  children,
}) => {
  const prefersReduced = useReducedMotion();
  const paneRef = useRef<HTMLDivElement | null>(null);
  const x = useMotionValue('0%');
  const opacity = useMotionValue(1);

  const hasMountedRef = useRef(false);
  const prevStateRef = useRef<WarmPaneState>(paneState);
  const prevSeqRef = useRef<number>(transitionKey);
  const stopAnimRef = useRef<(() => void) | null>(null);
  const onExitDoneRef = useRef(onExitDone);
  onExitDoneRef.current = onExitDone;

  useIsomorphicLayoutEffect(() => {
    const el = paneRef.current as (HTMLDivElement & { inert?: boolean }) | null;
    if (el) {
      el.inert = paneState !== 'active';
    }
  }, [paneState]);

  useIsomorphicLayoutEffect(() => {
    const stopRunning = () => {
      if (stopAnimRef.current) {
        stopAnimRef.current();
        stopAnimRef.current = null;
      }
    };

    const el = paneRef.current;

    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      prevStateRef.current = paneState;
      prevSeqRef.current = transitionKey;

      if (transitionKey === 0 || prefersReduced || paneState === 'hidden') {
        x.set('0%');
        opacity.set(1);
        if (el) el.style.willChange = 'auto';
        return;
      }

      if (paneState === 'active') {
        x.set(enterX);
        opacity.set(0);
        if (el) el.style.willChange = 'transform, opacity';

        let settledCount = 0;
        const markSettled = () => {
          settledCount += 1;
          if (settledCount >= 2 && paneRef.current) {
            paneRef.current.style.willChange = 'auto';
          }
        };

        const cx = animate(x, '0%', { ...IOS_SCREEN_SPRING, onComplete: markSettled });
        const co = animate(opacity, 1, { ...IOS_SCREEN_SPRING, onComplete: markSettled });
        stopAnimRef.current = () => {
          cx.stop();
          co.stop();
        };
        return () => stopRunning();
      }
    }

    const prevState = prevStateRef.current;
    const seqChanged = prevSeqRef.current !== transitionKey;
    prevStateRef.current = paneState;
    prevSeqRef.current = transitionKey;

    if (prevState === 'active' && paneState === 'active' && !seqChanged) {
      return;
    }
    if (prevState === 'hidden' && paneState === 'hidden') {
      return;
    }

    stopRunning();

    if (paneState === 'hidden') {
      x.set('0%');
      opacity.set(1);
      if (el) el.style.willChange = 'auto';
      return;
    }

    if (paneState === 'active') {
      if (prefersReduced) {
        x.set('0%');
        opacity.set(1);
        if (el) el.style.willChange = 'auto';
        return;
      }

      if (prevState !== 'outgoing') {
        x.set(enterX);
        opacity.set(0);
      }
      if (el) el.style.willChange = 'transform, opacity';

      let settledCount = 0;
      const markSettled = () => {
        settledCount += 1;
        if (settledCount >= 2 && paneRef.current) {
          paneRef.current.style.willChange = 'auto';
        }
      };

      const cx = animate(x, '0%', { ...IOS_SCREEN_SPRING, onComplete: markSettled });
      const co = animate(opacity, 1, { ...IOS_SCREEN_SPRING, onComplete: markSettled });
      stopAnimRef.current = () => {
        cx.stop();
        co.stop();
      };
      return () => stopRunning();
    }

    if (paneState === 'outgoing') {
      if (prefersReduced) {
        x.set('0%');
        opacity.set(1);
        if (el) el.style.willChange = 'auto';
        onExitDoneRef.current?.();
        return;
      }

      if (el) el.style.willChange = 'transform, opacity';
      let completed = false;
      let settledCount = 0;
      let timerId: number | null = null;

      const finishExit = () => {
        if (completed) return;
        completed = true;
        if (timerId !== null) {
          window.clearTimeout(timerId);
          timerId = null;
        }
        if (paneRef.current) paneRef.current.style.willChange = 'auto';
        onExitDoneRef.current?.();
      };

      const onOneSettled = () => {
        settledCount += 1;
        if (settledCount >= 2) finishExit();
      };

      const cx = animate(x, exitX, { ...IOS_SCREEN_SPRING, onComplete: onOneSettled });
      const co = animate(opacity, 0, { ...IOS_SCREEN_SPRING, onComplete: onOneSettled });
      timerId = window.setTimeout(finishExit, 520);

      stopAnimRef.current = () => {
        cx.stop();
        co.stop();
        if (timerId !== null) {
          window.clearTimeout(timerId);
          timerId = null;
        }
      };
      return () => stopRunning();
    }
  }, [paneState, transitionKey, enterX, exitX, prefersReduced, x, opacity]);

  const layoutClass =
    paneState === 'outgoing'
      ? 'w-full absolute inset-x-0 top-0 z-0 pointer-events-none select-none'
      : paneState === 'hidden'
      ? 'w-full hidden'
      : 'w-full relative z-10';

  return (
    <motion.div
      ref={paneRef}
      aria-hidden={paneState !== 'active'}
      className={className ? `${layoutClass} ${className}` : layoutClass}
      style={{
        x,
        opacity,
        contain: paneState === 'hidden' ? undefined : 'layout style',
      }}
    >
      {children}
    </motion.div>
  );
};

