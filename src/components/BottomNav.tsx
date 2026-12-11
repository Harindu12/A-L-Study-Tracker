import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Home, CalendarDays, BarChart2, RotateCcw, BookOpen, Plus } from 'lucide-react';
import { useNavigation, Tab } from '../navigation';
import { useStore } from '../store';
import { useSakugaFeedback } from '../sakugaFeedback';
import { AppButton } from './ui/Controls';
import { IOS_BOUNCE_SPRING, IOS_TAP_SPRING } from './ui/MotionPrimitives';
import { todayStr } from '../utils';
import { PWAInstallButton } from './PWAInstallButton';

interface TabItem {
  id: Tab;
  label: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
}

const TABS: TabItem[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'calendar', label: 'Schedule', icon: CalendarDays },
  { id: 'lessons', label: 'Curriculum', icon: BookOpen },
  { id: 'revisit', label: 'Revisit', icon: RotateCcw },
  { id: 'stats', label: 'Stats', icon: BarChart2 },
];

export function useDueRevisitsCount(): number {
  const { revisits, lessons } = useStore();
  return useMemo(() => {
    const today = todayStr();
    const lessonIds = new Set(lessons.map((l) => l.id));
    let count = 0;
    for (let i = 0; i < revisits.length; i++) {
      const r = revisits[i];
      if (!r.done && r.date <= today && lessonIds.has(r.lessonId)) {
        count++;
      }
    }
    return count;
  }, [revisits, lessons]);
}

export function useQuickAddAction() {
  const { tab, activeSubjectId, openOverlay, openTabOverlay } = useNavigation();

  const label =
    tab === 'lessons' ? (activeSubjectId ? 'Add Lesson' : 'Add Subject') : 'Add Task';

  const trigger = useCallback(() => {
    if (tab === 'calendar') {
      openOverlay('calendar-add-task');
    } else if (tab === 'lessons') {
      openOverlay(activeSubjectId ? 'curriculum-add-lesson' : 'curriculum-add-subject');
    } else {
      openTabOverlay('calendar', 'calendar-add-task');
    }
  }, [tab, activeSubjectId, openOverlay, openTabOverlay]);

  return useMemo(() => ({ label, trigger }), [label, trigger]);
}

export const DesktopNavRail: React.FC = React.memo(() => {
  const { tab, setTab } = useNavigation();
  const dueCount = useDueRevisitsCount();
  const quickAdd = useQuickAddAction();
  const { emitTabLandingVfx, effectiveVfxEnabled } = useSakugaFeedback();
  const prefersReduced = useReducedMotion();

  const navBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState<{ top: number; height: number; ready: boolean }>({
    top: 0,
    height: 42,
    ready: false,
  });
  const [smearing, setSmearing] = useState(false);

  useLayoutEffect(() => {
    const activeBtn = navBtnRefs.current[tab];
    if (!activeBtn) return;
    setIndicator({
      top: activeBtn.offsetTop,
      height: activeBtn.offsetHeight,
      ready: true,
    });
  }, [tab]);

  const handleSelectTab = (nextTab: Tab, el: HTMLButtonElement) => {
    if (nextTab !== tab) {
      if (effectiveVfxEnabled) {
        setSmearing(true);
        window.setTimeout(() => setSmearing(false), 180);
      }
      emitTabLandingVfx(el, 0);
    }
    setTab(nextTab);
  };

  return (
    <aside
      aria-label="Primary Sidebar Navigation"
      className="hidden md:flex flex-col justify-between w-[228px] lg:w-[248px] flex-shrink-0 bg-[#FFFDF9] border-r border-[#E4E0D8] px-4 py-6 select-none overflow-visible"
    >
      <div className="flex flex-col gap-6">
        {/* Clean Brand Wordmark (single text element) */}
        <div className="px-2">
          <span className="font-sans text-lg font-extrabold tracking-tight text-[#181715] whitespace-nowrap">
            A/L Tracker
          </span>
        </div>

        {/* Contextual Primary CTA */}
        <AppButton
          onClick={() => quickAdd.trigger()}
          fullWidth
        >
          <span className="inline-flex items-center justify-center gap-2 whitespace-nowrap">
            <Plus size={16} strokeWidth={2.4} />
            <span>{quickAdd.label}</span>
          </span>
        </AppButton>

        {/* Primary Destinations with Sliding Stretch-Smear Backing */}
        <nav aria-label="Main Navigation" className="relative flex flex-col gap-1">
          {indicator.ready && (
            <span
              aria-hidden="true"
              style={{
                height: `${indicator.height}px`,
                transform: `translateY(${indicator.top}px) ${
                  smearing && effectiveVfxEnabled
                    ? 'scaleY(1.1) scaleX(0.97)'
                    : 'scaleY(1) scaleX(1)'
                }`,
                transition: effectiveVfxEnabled
                  ? 'transform 220ms cubic-bezier(0.22, 1.35, 0.36, 1)'
                  : 'transform 120ms ease',
              }}
              className="absolute left-0 right-0 top-0 rounded-xl bg-[#EDEAE2] pointer-events-none"
            />
          )}

          {TABS.map((item) => {
            const isActive = tab === item.id;
            const Icon = item.icon;
            const showCount = item.id === 'revisit' && dueCount > 0;

            return (
              <motion.button
                key={item.id}
                ref={(el) => {
                  navBtnRefs.current[item.id] = el;
                }}
                id={`rail-tab-${item.id}`}
                type="button"
                whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                transition={IOS_TAP_SPRING}
                onClick={(e) => handleSelectTab(item.id, e.currentTarget)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative z-10 w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center justify-between gap-2.5 text-sm font-sans transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'text-[#181715] font-bold'
                    : 'text-[#57534E] font-medium hover:bg-[#F6F4EF]/70 hover:text-[#181715]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    size={18}
                    strokeWidth={isActive ? 2.4 : 2}
                    className={isActive ? 'text-[#181715]' : 'text-[#78716C]'}
                  />
                  <span>{item.label}</span>
                </span>

                {showCount && (
                  <span className="text-xs font-sans font-bold text-[#DC2626] tabular-nums">
                    {dueCount}
                  </span>
                )}
              </motion.button>
            );
          })}
        </nav>
      </div>

      <div className="pt-4 border-t border-[#EFECE6] px-1">
        <PWAInstallButton />
      </div>
    </aside>
  );
});

export const BottomNav: React.FC = React.memo(() => {
  const { tab, setTab, activeOverlay } = useNavigation();
  const dueCount = useDueRevisitsCount();
  const quickAdd = useQuickAddAction();
  const { emitTabLandingVfx, emitButtonBurstVfx, effectiveVfxEnabled } = useSakugaFeedback();
  const prefersReduced = useReducedMotion();
  const [smearing, setSmearing] = useState(false);

  // If an overlay sheet/modal is active, hide the floating bar and plus button
  if (activeOverlay) {
    return null;
  }

  const activeIdx = Math.max(
    0,
    TABS.findIndex((t) => t.id === tab)
  );

  const handleSelect = (nextTab: Tab, idx: number, el: HTMLButtonElement) => {
    if (nextTab !== tab) {
      const dir: -1 | 0 | 1 = idx > activeIdx ? 1 : idx < activeIdx ? -1 : 0;
      if (effectiveVfxEnabled) {
        setSmearing(true);
        window.setTimeout(() => setSmearing(false), 180);
      }
      emitTabLandingVfx(el, dir);
    }
    setTab(nextTab);
  };

  return (
    <div className="md:hidden fixed left-4 right-4 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 pointer-events-none flex items-center justify-center gap-2.5">
      <nav
        id="bottom-navigation-bar"
        aria-label="Main Navigation"
        className="pointer-events-auto flex-1 max-w-[332px] h-[56px] px-1.5 rounded-full bg-[#FFFDF9] border border-[#E4E0D8] shadow-[0_10px_28px_-8px_rgba(24,23,21,0.16),0_2px_6px_rgba(24,23,21,0.06)] grid grid-cols-5 items-center relative"
      >
        {/* Sliding Frosted Active Capsule */}
        <div
          aria-hidden="true"
          style={{ left: '6px', right: '6px' }}
          className="absolute inset-y-1.5 pointer-events-none"
        >
          <div
            style={{
              width: `${100 / TABS.length}%`,
              transform: `translateX(${activeIdx * 100}%)`,
              transition: effectiveVfxEnabled
                ? 'transform 220ms cubic-bezier(0.22, 1.35, 0.36, 1)'
                : 'transform 120ms ease',
            }}
            className="h-full flex items-center justify-center px-0.5"
          >
            <span
              style={{
                transform: smearing && effectiveVfxEnabled ? 'scaleX(1.18) scaleY(0.92)' : 'scale(1)',
                transition: 'transform 160ms cubic-bezier(0.22, 1.4, 0.36, 1)',
              }}
              className="w-full h-full rounded-full bg-[#EDEAE2]"
            />
          </div>
        </div>

        {TABS.map((item, idx) => {
          const isActive = tab === item.id;
          const Icon = item.icon;
          const showCount = item.id === 'revisit' && dueCount > 0;

          return (
            <motion.button
              key={item.id}
              id={`nav-tab-${item.id}`}
              type="button"
              whileTap={prefersReduced ? undefined : { scale: 0.96 }}
              transition={IOS_TAP_SPRING}
              onClick={(e) => handleSelect(item.id, idx, e.currentTarget)}
              aria-label={item.label}
              aria-current={isActive ? 'page' : undefined}
              title={item.label}
              className="relative z-10 flex flex-col items-center justify-center gap-0.5 min-h-[44px] min-w-[44px] rounded-full cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#181715]/30"
            >
              <div className="relative flex items-center justify-center">
                <Icon
                  size={20}
                  strokeWidth={isActive ? 2.3 : 1.85}
                  className={isActive ? 'text-[#181715]' : 'text-[#78716C]'}
                />
                {showCount && (
                  <span className="absolute -top-1.5 -right-2.5 text-[9.5px] font-sans font-extrabold text-[#DC2626] tabular-nums leading-none">
                    {dueCount > 99 ? '99+' : dueCount}
                  </span>
                )}
              </div>
              <motion.span
                aria-hidden="true"
                initial={false}
                animate={{
                  scaleX: isActive ? 1 : 0,
                  opacity: isActive ? 1 : 0,
                }}
                transition={prefersReduced ? { duration: 0 } : IOS_BOUNCE_SPRING}
                className="w-3.5 h-[2px] rounded-full bg-[#181715] origin-center"
              />
            </motion.button>
          );
        })}
      </nav>

      {/* Detached Dark Circular Quick-Add FAB */}
      <motion.button
        id="mobile-quick-add-fab"
        type="button"
        whileTap={prefersReduced ? undefined : { scale: 0.96 }}
        transition={IOS_TAP_SPRING}
        onClick={(e) => {
          emitButtonBurstVfx(e.currentTarget);
          quickAdd.trigger();
        }}
        aria-label={quickAdd.label}
        title={quickAdd.label}
        className="pointer-events-auto w-[54px] h-[54px] rounded-full bg-[#181715] text-[#FFFDF9] hover:bg-[#2E2C28] shadow-[0_10px_24px_-6px_rgba(24,23,21,0.34)] flex items-center justify-center flex-shrink-0 transition-colors cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#181715]/40 focus-visible:ring-offset-2 focus-visible:ring-offset-[#F6F4EF]"
      >
        <Plus size={22} strokeWidth={2.3} />
      </motion.button>
    </div>
  );
});
