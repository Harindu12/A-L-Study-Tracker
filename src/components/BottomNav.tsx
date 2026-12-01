import React, { useLayoutEffect, useRef, useState } from 'react';
import { CalendarDays, BarChart2, RotateCcw, BookOpen, Plus } from 'lucide-react';
import { useNavigation, Tab } from '../navigation';
import { useStore } from '../store';
import { useSakugaFeedback } from '../sakugaFeedback';
import { todayStr } from '../utils';
import { PWAInstallButton } from './PWAInstallButton';

interface TabItem {
  id: Tab;
  label: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
}

const TABS: TabItem[] = [
  { id: 'calendar', label: 'Today', icon: CalendarDays },
  { id: 'lessons', label: 'Curriculum', icon: BookOpen },
  { id: 'revisit', label: 'Revisit', icon: RotateCcw },
  { id: 'stats', label: 'Stats', icon: BarChart2 },
];

export function useDueRevisitsCount(): number {
  const { revisits, lessons } = useStore();
  const today = todayStr();
  return revisits.filter(
    (r) => !r.done && r.date <= today && lessons.some((l) => l.id === r.lessonId)
  ).length;
}

export function useQuickAddAction() {
  const { tab, activeSubjectId, openOverlay, openTabOverlay } = useNavigation();

  const label =
    tab === 'lessons' ? (activeSubjectId ? 'Add Lesson' : 'Add Subject') : 'Add Task';

  const trigger = () => {
    if (tab === 'calendar') {
      openOverlay('calendar-add-task');
    } else if (tab === 'lessons') {
      openOverlay(activeSubjectId ? 'curriculum-add-lesson' : 'curriculum-add-subject');
    } else {
      openTabOverlay('calendar', 'calendar-add-task');
    }
  };

  return { label, trigger };
}

export const DesktopNavRail: React.FC = () => {
  const { tab, setTab } = useNavigation();
  const dueCount = useDueRevisitsCount();
  const quickAdd = useQuickAddAction();
  const { emitTabLandingVfx, emitButtonBurstVfx, effectiveVfxEnabled } = useSakugaFeedback();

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
      className="hidden md:flex flex-col justify-between w-[228px] lg:w-[248px] flex-shrink-0 bg-[#FFFDF9] border-r border-[#E4E0D8] px-4 py-6 select-none"
    >
      <div className="flex flex-col gap-6">
        {/* Clean Brand Wordmark (single text element) */}
        <div className="px-2">
          <span className="font-sans text-lg font-extrabold tracking-tight text-[#181715] whitespace-nowrap">
            A/L Tracker
          </span>
        </div>

        {/* Contextual Primary CTA */}
        <button
          type="button"
          onClick={(e) => {
            emitButtonBurstVfx(e.currentTarget, { major: true });
            quickAdd.trigger();
          }}
          className="sakuga-pressable w-full min-h-[42px] px-4 py-2.5 rounded-xl bg-[#181715] text-[#FFFDF9] hover:bg-[#2E2C28] text-xs font-sans font-bold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shadow-[0_1px_2px_rgba(24,23,21,0.08)]"
        >
          <Plus size={16} strokeWidth={2.4} />
          <span>{quickAdd.label}</span>
        </button>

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
              <button
                key={item.id}
                ref={(el) => {
                  navBtnRefs.current[item.id] = el;
                }}
                id={`rail-tab-${item.id}`}
                type="button"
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
              </button>
            );
          })}
        </nav>
      </div>

      <div className="pt-4 border-t border-[#EFECE6] px-1">
        <PWAInstallButton />
      </div>
    </aside>
  );
};

export const BottomNav: React.FC = () => {
  const { tab, setTab, activeOverlay } = useNavigation();
  const dueCount = useDueRevisitsCount();
  const { emitTabLandingVfx, effectiveVfxEnabled } = useSakugaFeedback();
  const [smearing, setSmearing] = useState(false);

  // If an overlay sheet/modal is active, hide the docked bottom bar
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
    <nav
      id="bottom-navigation-bar"
      aria-label="Main Navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#FFFDF9]/94 backdrop-blur-md border-t border-[#E4E0D8] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="relative max-w-lg mx-auto grid grid-cols-4 h-[60px] px-2">
        {/* Sliding Stretch-Smear Active Top Bar */}
        <div
          aria-hidden="true"
          style={{
            left: '8px',
            right: '8px',
          }}
          className="absolute top-0 h-[2.5px] pointer-events-none"
        >
          <div
            style={{
              width: '25%',
              transform: `translateX(${activeIdx * 100}%)`,
              transition: effectiveVfxEnabled
                ? 'transform 220ms cubic-bezier(0.22, 1.35, 0.36, 1)'
                : 'transform 120ms ease',
            }}
            className="h-full flex justify-center"
          >
            <span
              style={{
                transform: smearing && effectiveVfxEnabled ? 'scaleX(1.65)' : 'scaleX(1)',
                transition: 'transform 160ms cubic-bezier(0.22, 1.4, 0.36, 1)',
              }}
              className="w-7 h-full rounded-full bg-[#181715]"
            />
          </div>
        </div>

        {TABS.map((item, idx) => {
          const isActive = tab === item.id;
          const Icon = item.icon;
          const showCount = item.id === 'revisit' && dueCount > 0;

          return (
            <button
              key={item.id}
              id={`nav-tab-${item.id}`}
              type="button"
              onClick={(e) => handleSelect(item.id, idx, e.currentTarget)}
              aria-label={item.label}
              aria-current={isActive ? 'page' : undefined}
              className="sakuga-pressable relative flex flex-col items-center justify-center gap-1 min-h-[44px] min-w-[44px] cursor-pointer select-none focus:outline-none"
            >
              <div className="relative flex items-center justify-center">
                <Icon
                  size={20}
                  strokeWidth={isActive ? 2.4 : 1.9}
                  className={isActive ? 'text-[#181715]' : 'text-[#78716C]'}
                />
                {showCount && (
                  <span className="absolute -top-1.5 -right-3 text-[10px] font-sans font-extrabold text-[#DC2626] tabular-nums leading-none">
                    {dueCount > 99 ? '99+' : dueCount}
                  </span>
                )}
              </div>

              <span
                className={`text-[11px] font-sans tracking-tight leading-none whitespace-nowrap ${
                  isActive ? 'text-[#181715] font-bold' : 'text-[#78716C] font-medium'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
