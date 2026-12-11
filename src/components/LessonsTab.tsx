import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { CurriculumDashboard } from './curriculum/CurriculumDashboard';
import { SubjectLessonList } from './curriculum/SubjectLessonList';
import { useNavigation } from '../navigation';
import { useSakugaFeedback } from '../sakugaFeedback';
import { WarmPaneState, WarmScreenPane } from './ui/MotionPrimitives';

interface LessonsTabProps {
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
}

export const LessonsTab: React.FC<LessonsTabProps> = React.memo(({ scrollContainerRef }) => {
  const { subjects } = useStore();
  const { activeSubjectId, openSubject, closeSubject } = useNavigation();
  const { playUiSound, triggerHaptic } = useSakugaFeedback();

  // If active subject was deleted, return to dashboard
  useEffect(() => {
    if (activeSubjectId && !subjects.some((s) => s.id === activeSubjectId)) {
      closeSubject();
    }
  }, [activeSubjectId, subjects, closeSubject]);

  const subjectById = useMemo(
    () => new Map(subjects.map((s) => [s.id, s])),
    [subjects]
  );

  const activeSubject = activeSubjectId ? subjectById.get(activeSubjectId) : undefined;
  const currentViewKey = activeSubject ? `subject:${activeSubject.id}` : 'dashboard';

  const [visitedSubjectIds, setVisitedSubjectIds] = useState<string[]>(() =>
    activeSubject ? [activeSubject.id] : []
  );
  const [prevViewKey, setPrevViewKey] = useState<string>(currentViewKey);
  const [outgoingViewKey, setOutgoingViewKey] = useState<string | null>(null);
  const [drillSeq, setDrillSeq] = useState<number>(0);
  const drillSeqRef = useRef<number>(0);
  const dashboardScrollTopRef = useRef<number>(0);

  // Prune any deleted subjects from warm cache
  useEffect(() => {
    setVisitedSubjectIds((prev) => {
      const next = prev.filter((id) => subjectById.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [subjectById]);

  if (currentViewKey !== prevViewKey) {
    if (prevViewKey === 'dashboard' && scrollContainerRef?.current) {
      dashboardScrollTopRef.current = scrollContainerRef.current.scrollTop;
    }
    const nextSeq = drillSeq + 1;
    drillSeqRef.current = nextSeq;
    setPrevViewKey(currentViewKey);
    setOutgoingViewKey(prevViewKey);
    setDrillSeq(nextSeq);
    if (activeSubject && !visitedSubjectIds.includes(activeSubject.id)) {
      setVisitedSubjectIds((prev) =>
        prev.includes(activeSubject.id) ? prev : [...prev, activeSubject.id]
      );
    }
  }

  useLayoutEffect(() => {
    const scroller = scrollContainerRef?.current;
    if (!scroller || drillSeq === 0) return;
    if (activeSubject) {
      scroller.scrollTop = 0;
    } else {
      scroller.scrollTop = dashboardScrollTopRef.current;
    }
  }, [currentViewKey, drillSeq, activeSubject, scrollContainerRef]);

  const handleExitDone = useCallback((exitingKey: string, seqAtStart: number) => {
    if (seqAtStart !== drillSeqRef.current) return;
    setOutgoingViewKey((curr) => (curr === exitingKey ? null : curr));
  }, []);

  const handleSelectSubject = useCallback(
    (subjectId: string) => {
      playUiSound('tab');
      triggerHaptic('light');
      openSubject(subjectId);
    },
    [playUiSound, triggerHaptic, openSubject]
  );

  const handleBackToDashboard = useCallback(() => {
    playUiSound('tab');
    triggerHaptic('light');
    closeSubject();
  }, [playUiSound, triggerHaptic, closeSubject]);

  const dashboardPaneState: WarmPaneState = !activeSubject
    ? 'active'
    : outgoingViewKey === 'dashboard'
    ? 'outgoing'
    : 'hidden';

  return (
    <div className={`relative w-full ${outgoingViewKey ? 'overflow-hidden' : 'overflow-x-clip'}`}>
      <WarmScreenPane
        paneState={dashboardPaneState}
        enterX="-16%"
        exitX="-16%"
        transitionKey={drillSeq}
        onExitDone={() => handleExitDone('dashboard', drillSeq)}
      >
        <CurriculumDashboard onSelectSubject={handleSelectSubject} />
      </WarmScreenPane>

      {visitedSubjectIds.map((subjId) => {
        const subject = subjectById.get(subjId);
        if (!subject) return null;
        const paneKey = `subject:${subjId}`;
        const paneState: WarmPaneState =
          activeSubject?.id === subjId
            ? 'active'
            : outgoingViewKey === paneKey
            ? 'outgoing'
            : 'hidden';

        return (
          <WarmScreenPane
            key={subjId}
            paneState={paneState}
            enterX="34%"
            exitX={activeSubject ? '-16%' : '34%'}
            transitionKey={drillSeq}
            onExitDone={() => handleExitDone(paneKey, drillSeq)}
          >
            <SubjectLessonList
              subject={subject}
              isActive={activeSubject?.id === subjId}
              onBack={handleBackToDashboard}
            />
          </WarmScreenPane>
        );
      })}
    </div>
  );
});
