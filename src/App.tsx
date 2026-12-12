import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { MotionConfig, motion, useReducedMotion } from 'motion/react';
import { HomeTab } from './components/HomeTab';
import { CalendarTab } from './components/CalendarTab';
import { StatsTab } from './components/StatsTab';
import { RevisitTab } from './components/RevisitTab';
import { LessonsTab } from './components/LessonsTab';
import { BottomNav, DesktopNavRail, useQuickAddAction } from './components/BottomNav';
import { NavigationProvider, Tab, useNavigation } from './navigation';
import { SakugaFeedbackProvider, useSakugaFeedback } from './sakugaFeedback';
import { AppButton } from './components/ui/Controls';
import { IOS_TAP_SPRING, WarmPaneState, WarmScreenPane } from './components/ui/MotionPrimitives';
import { useStore } from './store';
import { ArrowLeft, Plus } from 'lucide-react';

function AppContent() {
  const {
    tab,
    setTab,
    activeSubjectId,
    closeSubject,
    activeRevisitLessonId,
    closeRevisitLesson,
    tabDirection,
  } = useNavigation();
  const { subjects, lessons } = useStore();
  const quickAdd = useQuickAddAction();
  const { playUiSound, triggerHaptic } = useSakugaFeedback();
  const prefersReduced = useReducedMotion();

  const mainScrollRef = useRef<HTMLElement | null>(null);
  const tabScrollTopRef = useRef<Partial<Record<Tab, number>>>({});

  const [visitedTabs, setVisitedTabs] = useState<Tab[]>(() => [tab]);
  const [prevTabSnapshot, setPrevTabSnapshot] = useState<Tab>(tab);
  const [outgoingTab, setOutgoingTab] = useState<Tab | null>(null);
  const [transitionSeq, setTransitionSeq] = useState(0);
  const transitionSeqRef = useRef(0);

  if (tab !== prevTabSnapshot) {
    if (mainScrollRef.current) {
      tabScrollTopRef.current[prevTabSnapshot] = mainScrollRef.current.scrollTop;
    }
    const nextSeq = transitionSeq + 1;
    transitionSeqRef.current = nextSeq;
    setPrevTabSnapshot(tab);
    setOutgoingTab(prevTabSnapshot);
    setTransitionSeq(nextSeq);
    if (!visitedTabs.includes(tab)) {
      setVisitedTabs((prev) => (prev.includes(tab) ? prev : [...prev, tab]));
    }
  }

  useLayoutEffect(() => {
    const mainEl = mainScrollRef.current;
    if (!mainEl || transitionSeq === 0) return;
    const savedTop = tabScrollTopRef.current[tab] ?? 0;
    if (Math.abs(mainEl.scrollTop - savedTop) > 1) {
      mainEl.scrollTop = savedTop;
    }
  }, [tab, transitionSeq]);

  const handleTabExitDone = useCallback((exitingTab: Tab, seqAtStart: number) => {
    if (seqAtStart !== transitionSeqRef.current) return;
    setOutgoingTab((curr) => (curr === exitingTab ? null : curr));
  }, []);

  const handleNavigateToRevisit = useCallback(() => {
    setTab('revisit');
  }, [setTab]);

  const activeSubject =
    tab === 'lessons' && activeSubjectId
      ? subjects.find((s) => s.id === activeSubjectId)
      : undefined;

  const activeRevisitLesson =
    tab === 'revisit' && activeRevisitLessonId
      ? lessons.find((l) => l.id === activeRevisitLessonId)
      : undefined;

  const getHeaderTitle = () => {
    if (tab === 'home') return 'Overview';
    if (tab === 'calendar') return 'Schedule';
    if (tab === 'lessons') return activeSubject ? activeSubject.name : 'Curriculum';
    if (tab === 'revisit') return activeRevisitLesson ? activeRevisitLesson.name : 'Revisit';
    return 'Stats';
  };

  const enterX = tabDirection > 0 ? '22%' : '-22%';
  const exitX = tabDirection > 0 ? '-16%' : '16%';

  const renderTabContent = (tabId: Tab) => {
    if (tabId === 'home') return <HomeTab />;
    if (tabId === 'calendar') return <CalendarTab onNavigateToRevisit={handleNavigateToRevisit} />;
    if (tabId === 'stats') return <StatsTab />;
    if (tabId === 'revisit') return <RevisitTab scrollContainerRef={mainScrollRef} />;
    return <LessonsTab scrollContainerRef={mainScrollRef} />;
  };

  const showMobileBack = Boolean(activeSubject || activeRevisitLesson);
  const hideDesktopTopBar = Boolean(
    (tab === 'lessons' && activeSubject) || (tab === 'revisit' && activeRevisitLesson)
  );

  return (
    <div className="h-[100dvh] min-h-screen bg-[#F6F4EF] text-[#181715] relative font-sans antialiased overflow-x-clip flex flex-col md:flex-row">
      {/* Persistent Desktop / Tablet Left Navigation Rail */}
      <DesktopNavRail />

      {/* Main Responsive Viewport */}
      <div className="flex-1 min-w-0 h-full flex flex-col overflow-x-clip bg-[#F6F4EF]">
        {/* Mobile Sticky Compact Header (48px — exact solid #F6F4EF to prevent GPU blur stalls) */}
        <header className="md:hidden sticky top-0 z-30 h-[48px] px-4 bg-[#F6F4EF] border-b border-[#E4E0D8] flex items-center justify-between gap-3 flex-shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {showMobileBack && (
              <motion.button
                type="button"
                whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                transition={IOS_TAP_SPRING}
                onClick={() => {
                  playUiSound('tab');
                  triggerHaptic('light');
                  if (activeSubject) {
                    closeSubject();
                  } else if (activeRevisitLesson) {
                    closeRevisitLesson();
                  }
                }}
                aria-label={activeSubject ? 'Back to Curriculum' : 'Back to Revisit'}
                className="w-9 h-9 -ml-1.5 rounded-xl flex items-center justify-center text-[#181715] hover:bg-[#EDEAE2] transition-colors cursor-pointer flex-shrink-0"
              >
                <ArrowLeft size={18} strokeWidth={2.3} />
              </motion.button>
            )}
            <h1 className="font-sans text-[17px] font-extrabold text-[#181715] tracking-tight truncate m-0">
              {getHeaderTitle()}
            </h1>
          </div>
        </header>

        {/* Scrollable Content Region */}
        <main
          ref={mainScrollRef}
          className="flex-1 min-h-0 overflow-y-auto overflow-x-clip scrollbar-hide"
        >
          <div className="max-w-5xl lg:max-w-6xl mx-auto w-full px-4 md:px-7 lg:px-8 pt-3.5 md:pt-7 pb-24 md:pb-10 flex flex-col">
            {/* Desktop Clean Top Bar (drill-in subpages render their own Back header on desktop) */}
            {!hideDesktopTopBar && (
              <div className="hidden md:flex items-center justify-between gap-4 mb-6 overflow-visible">
                <h1 className="font-sans text-2xl lg:text-[1.85rem] font-extrabold text-[#181715] tracking-tight m-0">
                  {getHeaderTitle()}
                </h1>
                <AppButton
                  onClick={() => quickAdd.trigger()}
                  className="flex-shrink-0"
                >
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <Plus size={15} strokeWidth={2.4} />
                    <span>{quickAdd.label}</span>
                  </span>
                </AppButton>
              </div>
            )}

            <div className={`relative w-full ${outgoingTab ? 'overflow-hidden' : 'overflow-x-clip'}`}>
              {visitedTabs.map((tabId) => {
                const paneState: WarmPaneState =
                  tab === tabId ? 'active' : outgoingTab === tabId ? 'outgoing' : 'hidden';
                const seqSnapshot = transitionSeq;

                return (
                  <WarmScreenPane
                    key={tabId}
                    paneState={paneState}
                    enterX={enterX}
                    exitX={exitX}
                    transitionKey={transitionSeq}
                    onExitDone={() => handleTabExitDone(tabId, seqSnapshot)}
                  >
                    {renderTabContent(tabId)}
                  </WarmScreenPane>
                );
              })}
            </div>
          </div>
        </main>
      </div>

      {/* Floating Mobile Pill Navigation + Quick-Add FAB */}
      <BottomNav />
    </div>
  );
}

function App() {
  return (
    <MotionConfig reducedMotion="user">
      <NavigationProvider>
        <SakugaFeedbackProvider>
          <AppContent />
        </SakugaFeedbackProvider>
      </NavigationProvider>
    </MotionConfig>
  );
}

export default App;
