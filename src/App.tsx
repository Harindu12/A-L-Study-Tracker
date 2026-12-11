import React from 'react';
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'motion/react';
import { HomeTab } from './components/HomeTab';
import { CalendarTab } from './components/CalendarTab';
import { StatsTab } from './components/StatsTab';
import { RevisitTab } from './components/RevisitTab';
import { LessonsTab } from './components/LessonsTab';
import { BottomNav, DesktopNavRail, useQuickAddAction } from './components/BottomNav';
import { NavigationProvider, useNavigation } from './navigation';
import { SakugaFeedbackProvider, useSakugaFeedback } from './sakugaFeedback';
import { AppButton } from './components/ui/Controls';
import { IOS_SCREEN_SPRING, IOS_TAP_SPRING } from './components/ui/MotionPrimitives';
import { useStore } from './store';
import { ArrowLeft, Plus } from 'lucide-react';

const tabSlideVariants = {
  enter: (dir: number) => ({
    opacity: 0,
    x: dir > 0 ? '22%' : '-22%',
  }),
  center: {
    opacity: 1,
    x: 0,
  },
  exit: (dir: number) => ({
    opacity: 0,
    x: dir > 0 ? '-16%' : '16%',
  }),
};

function AppContent() {
  const { tab, setTab, activeSubjectId, closeSubject, tabDirection } = useNavigation();
  const { subjects } = useStore();
  const quickAdd = useQuickAddAction();
  const { playUiSound, triggerHaptic } = useSakugaFeedback();
  const prefersReduced = useReducedMotion();

  const activeSubject =
    tab === 'lessons' && activeSubjectId
      ? subjects.find((s) => s.id === activeSubjectId)
      : undefined;

  const getHeaderTitle = () => {
    if (tab === 'home') return 'Overview';
    if (tab === 'calendar') return 'Schedule';
    if (tab === 'lessons') return activeSubject ? activeSubject.name : 'Curriculum';
    if (tab === 'revisit') return 'Revisit';
    return 'Stats';
  };

  return (
    <div className="h-[100dvh] min-h-screen bg-[#F6F4EF] text-[#181715] relative font-sans antialiased overflow-x-clip flex flex-col md:flex-row">
      {/* Persistent Desktop / Tablet Left Navigation Rail */}
      <DesktopNavRail />

      {/* Main Responsive Viewport */}
      <div className="flex-1 min-w-0 h-full flex flex-col overflow-x-clip bg-[#F6F4EF]">
        {/* Mobile Sticky Compact Header (48px — single thumb-zone FAB lives in BottomNav) */}
        <header className="md:hidden sticky top-0 z-30 h-[48px] px-4 bg-[#F6F4EF]/94 backdrop-blur-md border-b border-[#E4E0D8]/80 flex items-center justify-between gap-3 flex-shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {activeSubject && (
              <motion.button
                type="button"
                whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                transition={IOS_TAP_SPRING}
                onClick={() => {
                  playUiSound('tab');
                  triggerHaptic('light');
                  closeSubject();
                }}
                aria-label="Back to Curriculum"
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
        <main className="flex-1 min-h-0 overflow-y-auto overflow-x-clip scrollbar-hide">
          <div className="max-w-5xl lg:max-w-6xl mx-auto w-full px-4 md:px-7 lg:px-8 pt-3.5 md:pt-7 pb-24 md:pb-10 flex flex-col">
            {/* Desktop Clean Top Bar (for non-subject views; SubjectLessonList renders its own back header on desktop) */}
            {!(tab === 'lessons' && activeSubject) && (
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

            <div className="relative w-full">
              <AnimatePresence mode="popLayout" initial={false} custom={tabDirection}>
                <motion.div
                  key={tab}
                  custom={tabDirection}
                  variants={prefersReduced ? undefined : tabSlideVariants}
                  initial={prefersReduced ? false : 'enter'}
                  animate={prefersReduced ? { opacity: 1, x: 0 } : 'center'}
                  exit={prefersReduced ? { opacity: 0 } : 'exit'}
                  transition={prefersReduced ? { duration: 0 } : IOS_SCREEN_SPRING}
                  className="w-full"
                >
                  {tab === 'home' && <HomeTab />}
                  {tab === 'calendar' && <CalendarTab onNavigateToRevisit={() => setTab('revisit')} />}
                  {tab === 'stats' && <StatsTab />}
                  {tab === 'revisit' && <RevisitTab />}
                  {tab === 'lessons' && <LessonsTab />}
                </motion.div>
              </AnimatePresence>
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
