import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { getPartStatusKey, useStore } from '../store';
import { useNavigation } from '../navigation';
import { parseLocalDate, todayStr } from '../utils';
import {
  IOS_TAP_SPRING,
  StaggerItem,
  WarmPaneState,
  WarmScreenPane,
} from './ui/MotionPrimitives';
import { StatTile } from './ui/StatTile';
import { RevisitLessonPage } from './revisit/RevisitLessonPage';
import {
  Calendar,
  AlertCircle,
  Clock,
  CheckCircle2,
  ChevronRight,
  Flag,
  Loader2,
} from 'lucide-react';
import { getSubjectColorById } from '../utils/colors';
import { Lesson, Revisit } from '../types';
import { useSakugaFeedback } from '../sakugaFeedback';
import { AppCheckbox, AppSegmentedControl } from './ui/Controls';

const MS_PER_DAY = 86_400_000;

function getDayDelta(dateStr: string, today: string): number {
  const target = parseLocalDate(dateStr).getTime();
  const base = parseLocalDate(today).getTime();
  return Math.round((target - base) / MS_PER_DAY);
}

function formatShortDate(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatRelativeLabel(deltaDays: number): string {
  if (deltaDays < 0) {
    const abs = Math.abs(deltaDays);
    return abs === 1 ? '1d overdue' : `${abs}d overdue`;
  }
  if (deltaDays === 0) return 'Due today';
  if (deltaDays === 1) return 'Tomorrow';
  return `In ${deltaDays} days`;
}

function getLessonStudyMeta(lesson?: Lesson): {
  partsCount: number;
  flaggedCount: number;
  hasBrief: boolean;
} {
  const parts = lesson?.parts || [];
  const flaggedCount = parts.filter((p) => p.focusFlagged).length;
  const hasBrief =
    Boolean(lesson?.studySheet?.overview) ||
    Boolean(lesson?.studySheet?.specialPoints?.length) ||
    parts.some(
      (p) =>
        Boolean(p.aiPoints?.length) ||
        Boolean(p.aiFocusPoints?.length) ||
        Boolean(p.aiSpecialPoints?.length) ||
        Boolean(p.userNote)
    ) ||
    Boolean(lesson?.lessonNotes);

  return { partsCount: parts.length, flaggedCount, hasBrief };
}

interface RevisitTabProps {
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
}

export const RevisitTab: React.FC<RevisitTabProps> = React.memo(({ scrollContainerRef }) => {
  const {
    revisits,
    subjects,
    lessons,
    updateRevisit,
    partAnalysisStatus,
    lessonRecapStatus,
    revisitLanguage,
    setRevisitLanguage,
  } = useStore();
  const { activeRevisitLessonId, openRevisitLesson, closeRevisitLesson } = useNavigation();
  const { triggerCompletionVfx, showToast, playUiSound, triggerHaptic } = useSakugaFeedback();
  const prefersReduced = useReducedMotion();
  const today = todayStr();

  const [activeView, setActiveView] = useState<'pending' | 'completed'>('pending');
  const [visitedViews, setVisitedViews] = useState<Array<'pending' | 'completed'>>(['pending']);
  const [prevView, setPrevView] = useState<'pending' | 'completed'>('pending');
  const [outgoingView, setOutgoingView] = useState<'pending' | 'completed' | null>(null);
  const [viewSeq, setViewSeq] = useState(0);
  const viewSeqRef = useRef(0);

  if (activeView !== prevView) {
    const nextSeq = viewSeq + 1;
    viewSeqRef.current = nextSeq;
    setPrevView(activeView);
    setOutgoingView(prevView);
    setViewSeq(nextSeq);
    if (!visitedViews.includes(activeView)) {
      setVisitedViews((prev) => (prev.includes(activeView) ? prev : [...prev, activeView]));
    }
  }

  const handleViewExitDone = useCallback((exiting: 'pending' | 'completed', seqAtStart: number) => {
    if (seqAtStart !== viewSeqRef.current) return;
    setOutgoingView((curr) => (curr === exiting ? null : curr));
  }, []);

  const { overdue, dueToday, upcoming, completedRevisits, lessonMap, subjectMap } = useMemo(() => {
    const lMap = new Map(lessons.map((l) => [l.id, l]));
    const sMap = new Map(subjects.map((s) => [s.id, s]));

    const valid = revisits.filter((r) => lMap.has(r.lessonId));

    const pending = valid
      .filter((r) => !r.done)
      .sort((a, b) => a.date.localeCompare(b.date));

    const completed = valid
      .filter((r) => r.done)
      .sort((a, b) => b.date.localeCompare(a.date));

    return {
      overdue: pending.filter((r) => r.date < today),
      dueToday: pending.filter((r) => r.date === today),
      upcoming: pending.filter((r) => r.date > today),
      completedRevisits: completed,
      lessonMap: lMap,
      subjectMap: sMap,
    };
  }, [revisits, lessons, subjects, today]);

  // If active drill-in lesson was deleted, close back to Revisit queue
  useEffect(() => {
    if (activeRevisitLessonId && !lessonMap.has(activeRevisitLessonId)) {
      closeRevisitLesson();
    }
  }, [activeRevisitLessonId, lessonMap, closeRevisitLesson]);

  const activeLesson = activeRevisitLessonId ? lessonMap.get(activeRevisitLessonId) : undefined;
  const currentDrillKey = activeLesson ? `lesson:${activeLesson.id}` : 'queue';

  const [visitedLessonIds, setVisitedLessonIds] = useState<string[]>(() =>
    activeLesson ? [activeLesson.id] : []
  );
  const [prevDrillKey, setPrevDrillKey] = useState<string>(currentDrillKey);
  const [outgoingDrillKey, setOutgoingDrillKey] = useState<string | null>(null);
  const [drillSeq, setDrillSeq] = useState<number>(0);
  const drillSeqRef = useRef<number>(0);
  const queueScrollTopRef = useRef<number>(0);
  const selectedRevisitByLessonRef = useRef<Record<string, string>>({});

  // Prune deleted lessons from warm cache
  useEffect(() => {
    setVisitedLessonIds((prev) => {
      const next = prev.filter((id) => lessonMap.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [lessonMap]);

  if (currentDrillKey !== prevDrillKey) {
    if (prevDrillKey === 'queue' && scrollContainerRef?.current) {
      queueScrollTopRef.current = scrollContainerRef.current.scrollTop;
    }
    const nextSeq = drillSeq + 1;
    drillSeqRef.current = nextSeq;
    setPrevDrillKey(currentDrillKey);
    setOutgoingDrillKey(prevDrillKey);
    setDrillSeq(nextSeq);
    if (activeLesson && !visitedLessonIds.includes(activeLesson.id)) {
      setVisitedLessonIds((prev) =>
        prev.includes(activeLesson.id) ? prev : [...prev, activeLesson.id]
      );
    }
  }

  useLayoutEffect(() => {
    const scroller = scrollContainerRef?.current;
    if (!scroller || drillSeq === 0) return;
    if (activeLesson) {
      scroller.scrollTop = 0;
    } else {
      scroller.scrollTop = queueScrollTopRef.current;
    }
  }, [currentDrillKey, drillSeq, activeLesson, scrollContainerRef]);

  const handleDrillExitDone = useCallback((exitingKey: string, seqAtStart: number) => {
    if (seqAtStart !== drillSeqRef.current) return;
    setOutgoingDrillKey((curr) => (curr === exitingKey ? null : curr));
  }, []);

  const handleOpenLesson = useCallback(
    (revisit: Revisit) => {
      selectedRevisitByLessonRef.current[revisit.lessonId] = revisit.id;
      playUiSound('tab');
      triggerHaptic('light');
      openRevisitLesson(revisit.lessonId);
    },
    [playUiSound, triggerHaptic, openRevisitLesson]
  );

  const handleBackToQueue = useCallback(() => {
    playUiSound('tab');
    triggerHaptic('light');
    closeRevisitLesson();
  }, [playUiSound, triggerHaptic, closeRevisitLesson]);

  const handleToggleRevisitDone = useCallback(
    (revisit: Revisit, nextDone: boolean, targetEl?: HTMLElement | null) => {
      const accentColor = getSubjectColorById(revisit.subjectId, subjects);
      if (nextDone) {
        const isClearingAllDue =
          revisit.date <= today && overdue.length + dueToday.length === 1;
        updateRevisit(revisit.id, { done: true });
        triggerCompletionVfx({
          targetEl,
          color: accentColor,
          variant: isClearingAllDue ? 'milestone' : 'tick',
          title: isClearingAllDue ? 'All Reviews Caught Up!' : undefined,
          subtitle: isClearingAllDue ? 'Zero due reviews left today' : undefined,
        });
        if (!isClearingAllDue) {
          showToast('Review completed');
        }
      } else {
        playUiSound('tap');
        triggerHaptic('light');
        updateRevisit(revisit.id, { done: false });
        showToast('Marked pending');
      }
    },
    [
      subjects,
      today,
      overdue.length,
      dueToday.length,
      updateRevisit,
      triggerCompletionVfx,
      showToast,
      playUiSound,
      triggerHaptic,
    ]
  );

  const resolveActiveRevisitForLesson = useCallback(
    (lessonId: string): Revisit | undefined => {
      const preferredId = selectedRevisitByLessonRef.current[lessonId];
      if (preferredId) {
        const match = revisits.find((r) => r.id === preferredId && r.lessonId === lessonId);
        if (match) return match;
      }
      const forLesson = revisits.filter((r) => r.lessonId === lessonId);
      const pending = forLesson
        .filter((r) => !r.done)
        .sort((a, b) => a.date.localeCompare(b.date));
      if (pending.length > 0) return pending[0];
      const completed = forLesson
        .filter((r) => r.done)
        .sort((a, b) => b.date.localeCompare(a.date));
      return completed[0];
    },
    [revisits]
  );

  const totalPendingCount = overdue.length + dueToday.length + upcoming.length;

  const renderPendingRow = (r: Revisit, bucket: 'overdue' | 'today' | 'upcoming', index: number) => {
    const subject = subjectMap.get(r.subjectId);
    const lesson = lessonMap.get(r.lessonId);
    const accentColor = getSubjectColorById(r.subjectId, subjects);
    const deltaDays = getDayDelta(r.date, today);
    const relativeLabel = formatRelativeLabel(deltaDays);
    const parts = lesson?.parts || [];
    const isAnalyzing = Boolean(
      lesson &&
        (lessonRecapStatus[lesson.id]?.state === 'analyzing' ||
          parts.some((p) => partAnalysisStatus[getPartStatusKey(lesson.id, p.id)]?.state === 'analyzing'))
    );
    const { partsCount, flaggedCount, hasBrief } = getLessonStudyMeta(lesson);

    return (
      <StaggerItem key={r.id} index={index}>
        <motion.div
          role="button"
          tabIndex={0}
          whileTap={prefersReduced ? undefined : { scale: 0.96 }}
          transition={IOS_TAP_SPRING}
          onClick={() => handleOpenLesson(r)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleOpenLesson(r);
            }
          }}
          className="px-4 sm:px-5 py-3.5 hover:bg-[#F9F7F2] transition-colors flex items-center gap-3 cursor-pointer select-none"
        >
          {/* Single-tap Sakuga completion checkbox */}
          <AppCheckbox
            checked={false}
            onChange={(_checked, el) => handleToggleRevisitDone(r, true, el)}
            ariaLabel={`Mark ${lesson?.name || 'revisit'} complete`}
            className="sk-row -ml-1 flex-shrink-0"
            stopPropagation
          />

          <div className="flex-1 min-w-0">
            <div className="font-sans font-semibold text-sm text-[#181715] leading-snug break-words">
              {lesson?.name || 'Lesson Revisit'}
            </div>

            {/* Unboxed Metadata Line (zero pill capsules) */}
            <div className="flex items-center gap-1.5 flex-wrap mt-1 text-xs font-sans text-[#78716C] tabular-nums">
              <span
                className="inline-flex items-center gap-1.5 font-semibold"
                style={{ color: accentColor }}
              >
                <span
                  className="w-2 h-2 rounded-[3px] flex-shrink-0"
                  style={{ backgroundColor: accentColor }}
                  aria-hidden="true"
                />
                <span>{subject?.name || 'Subject'}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>{r.type}</span>
              <span aria-hidden="true">·</span>
              <span>{formatShortDate(r.date)}</span>
              <span aria-hidden="true">·</span>
              {bucket === 'overdue' ? (
                <span className="inline-flex items-center gap-1 text-[#DC2626] font-semibold">
                  <AlertCircle size={12} aria-hidden="true" />
                  <span>{relativeLabel}</span>
                </span>
              ) : bucket === 'today' ? (
                <span className="text-[#181715] font-semibold">{relativeLabel}</span>
              ) : (
                <span className="text-[#57534E] font-medium">{relativeLabel}</span>
              )}

              {partsCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {partsCount} {partsCount === 1 ? 'part' : 'parts'}
                  </span>
                </>
              )}

              {flaggedCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-[#181715]">
                    <Flag size={10.5} style={{ color: accentColor }} className="fill-current" aria-hidden="true" />
                    <span>{flaggedCount} focus</span>
                  </span>
                </>
              )}

              {isAnalyzing ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[#181715] font-medium">
                    <Loader2 size={11} className="animate-spin" aria-hidden="true" />
                    <span>Generating notes...</span>
                  </span>
                </>
              ) : hasBrief ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#57534E] font-medium">Study notes ready</span>
                </>
              ) : null}
            </div>
          </div>

          <div className="text-[#78716C] flex-shrink-0 pl-1" aria-hidden="true">
            <ChevronRight size={17} strokeWidth={2.2} />
          </div>
        </motion.div>
      </StaggerItem>
    );
  };

  const renderSectionCard = (
    title: string,
    items: Revisit[],
    bucket: 'overdue' | 'today' | 'upcoming',
    icon: React.ReactNode,
    headerTintClass: string,
    titleClass: string,
    countClass: string
  ) => {
    if (items.length === 0) return null;

    return (
      <section
        aria-label={`${title} revisits`}
        className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl overflow-visible shadow-[0_1px_2px_rgba(24,23,21,0.03)]"
      >
        <div
          className={`px-4 sm:px-5 py-3 border-b border-[#EFECE6] rounded-t-2xl flex items-center justify-between gap-2 ${headerTintClass}`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {icon}
            <h3 className={`font-sans text-xs sm:text-sm font-bold m-0 truncate ${titleClass}`}>
              {title}
            </h3>
          </div>
          <span className={`font-sans text-xs font-bold tabular-nums flex-shrink-0 ${countClass}`}>
            {items.length}
          </span>
        </div>

        <div className="divide-y divide-[#EFECE6]">
          {items.map((r, idx) => renderPendingRow(r, bucket, idx))}
        </div>
      </section>
    );
  };

  const queuePaneState: WarmPaneState = !activeLesson
    ? 'active'
    : outgoingDrillKey === 'queue'
    ? 'outgoing'
    : 'hidden';

  return (
    <div className={`relative w-full ${outgoingDrillKey ? 'overflow-hidden' : 'overflow-x-clip'}`}>
      {/* Primary Revisit Queue View */}
      <WarmScreenPane
        paneState={queuePaneState}
        enterX="-16%"
        exitX="-16%"
        transitionKey={drillSeq}
        onExitDone={() => handleDrillExitDone('queue', drillSeq)}
      >
        <div className="flex flex-col gap-5">
          {/* Three Flat Summary Stat Cards */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3.5">
            <StatTile icon={AlertCircle} value={overdue.length} label="Overdue" />
            <StatTile icon={Calendar} value={dueToday.length} label="Due today" />
            <StatTile icon={Clock} value={upcoming.length} label="Upcoming" />
          </div>

          {/* Header & Interactive Segmented Filter Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <h2 className="font-sans text-sm sm:text-base font-bold text-[#181715] m-0">
              Topics to Review
            </h2>

            <div className="flex flex-wrap items-center gap-2">
              <AppSegmentedControl
                label="Notes language"
                value={revisitLanguage}
                onChange={(nextLang) => setRevisitLanguage(nextLang)}
                options={[
                  { id: 'si', label: 'සිංහල' },
                  { id: 'en', label: 'English' },
                ]}
              />

              <AppSegmentedControl
                label="Revisit filter"
                value={activeView}
                onChange={setActiveView}
                options={[
                  { id: 'pending', label: `Pending (${totalPendingCount})` },
                  { id: 'completed', label: `Completed (${completedRevisits.length})` },
                ]}
              />
            </div>
          </div>

          {/* Active View Body (Warm-retained subviews without popLayout reads) */}
          <div className={`relative w-full ${outgoingView ? 'overflow-hidden' : 'overflow-x-clip'}`}>
            {visitedViews.includes('pending') && (
              <WarmScreenPane
                paneState={
                  (activeView === 'pending'
                    ? 'active'
                    : outgoingView === 'pending'
                    ? 'outgoing'
                    : 'hidden') as WarmPaneState
                }
                enterX="-18%"
                exitX="-18%"
                transitionKey={viewSeq}
                onExitDone={() => handleViewExitDone('pending', viewSeq)}
              >
                {totalPendingCount === 0 ? (
                  <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl py-12 px-5 text-center shadow-[0_1px_2px_rgba(24,23,21,0.03)]">
                    <p className="font-sans font-semibold text-sm text-[#181715] m-0">
                      All caught up
                    </p>
                    <p className="font-sans text-xs sm:text-sm text-[#78716C] mt-1 m-0 max-w-md mx-auto">
                      No pending revisits due. Complete a lesson in Curriculum to schedule Day 3, Day 7, and Day 30 study briefs.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-4">
                    {overdue.length === 0 && dueToday.length === 0 && upcoming.length > 0 && (
                      <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl px-4 sm:px-5 py-3.5 flex items-center gap-3 shadow-[0_1px_2px_rgba(24,23,21,0.03)]">
                        <CheckCircle2 size={18} className="text-[#16A34A] flex-shrink-0" aria-hidden="true" />
                        <div className="min-w-0">
                          <div className="font-sans font-semibold text-sm text-[#181715]">
                            Caught up for today
                          </div>
                          <div className="font-sans text-xs text-[#78716C] mt-0.5">
                            Nothing is overdue or due today. Preview your upcoming study briefs below.
                          </div>
                        </div>
                      </div>
                    )}

                    {renderSectionCard(
                      'Overdue',
                      overdue,
                      'overdue',
                      <AlertCircle size={15} className="text-[#DC2626] flex-shrink-0" aria-hidden="true" />,
                      'bg-[#FEF2F2]/50',
                      'text-[#991B1B]',
                      'text-[#DC2626]'
                    )}

                    {renderSectionCard(
                      'Due Today',
                      dueToday,
                      'today',
                      <Calendar size={15} className="text-[#181715] flex-shrink-0" aria-hidden="true" />,
                      'bg-[#F6F4EF]/75',
                      'text-[#181715]',
                      'text-[#57534E]'
                    )}

                    {renderSectionCard(
                      'Upcoming',
                      upcoming,
                      'upcoming',
                      <Clock size={15} className="text-[#78716C] flex-shrink-0" aria-hidden="true" />,
                      'bg-[#FFFDF9]',
                      'text-[#181715]',
                      'text-[#78716C]'
                    )}
                  </div>
                )}
              </WarmScreenPane>
            )}

            {visitedViews.includes('completed') && (
              <WarmScreenPane
                paneState={
                  (activeView === 'completed'
                    ? 'active'
                    : outgoingView === 'completed'
                    ? 'outgoing'
                    : 'hidden') as WarmPaneState
                }
                enterX="18%"
                exitX="18%"
                transitionKey={viewSeq}
                onExitDone={() => handleViewExitDone('completed', viewSeq)}
              >
                {completedRevisits.length === 0 ? (
                  <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl py-12 px-5 text-center shadow-[0_1px_2px_rgba(24,23,21,0.03)]">
                    <p className="font-sans text-xs sm:text-sm text-[#78716C] m-0">
                      No completed revisits yet.
                    </p>
                  </div>
                ) : (
                  <section
                    aria-label="Completed revisits"
                    className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl overflow-visible shadow-[0_1px_2px_rgba(24,23,21,0.03)] divide-y divide-[#EFECE6]"
                  >
                    {completedRevisits.map((r, idx) => {
                      const subject = subjectMap.get(r.subjectId);
                      const lesson = lessonMap.get(r.lessonId);
                      const accentColor = getSubjectColorById(r.subjectId, subjects);
                      const { partsCount, flaggedCount, hasBrief } = getLessonStudyMeta(lesson);

                      return (
                        <StaggerItem key={r.id} index={idx}>
                          <motion.div
                            role="button"
                            tabIndex={0}
                            whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                            transition={IOS_TAP_SPRING}
                            onClick={() => handleOpenLesson(r)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleOpenLesson(r);
                              }
                            }}
                            className="px-4 sm:px-5 py-3.5 bg-[#F9F7F2]/60 flex items-center gap-3 opacity-85 hover:opacity-100 transition-opacity cursor-pointer select-none"
                          >
                            <AppCheckbox
                              checked={true}
                              onChange={(_checked, el) => handleToggleRevisitDone(r, false, el)}
                              ariaLabel={`Mark ${lesson?.name || 'revisit'} pending`}
                              className="sk-row -ml-1 flex-shrink-0"
                              stopPropagation
                            />

                            <div className="flex-1 min-w-0">
                              <div className="font-sans font-semibold text-sm text-[#78716C] line-through leading-snug break-words">
                                {lesson?.name || 'Lesson Revisit'}
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap mt-1 text-xs font-sans text-[#78716C] tabular-nums">
                                <span className="inline-flex items-center gap-1.5">
                                  <span
                                    className="w-2 h-2 rounded-[3px] flex-shrink-0 opacity-65"
                                    style={{ backgroundColor: accentColor }}
                                    aria-hidden="true"
                                  />
                                  <span>{subject?.name || 'Subject'}</span>
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{r.type}</span>
                                <span aria-hidden="true">·</span>
                                <span>{formatShortDate(r.date)}</span>
                                {partsCount > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>
                                      {partsCount} {partsCount === 1 ? 'part' : 'parts'}
                                    </span>
                                  </>
                                )}
                                {flaggedCount > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{flaggedCount} focus</span>
                                  </>
                                )}
                                {hasBrief && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>Study notes</span>
                                  </>
                                )}
                              </div>
                            </div>

                            <div className="text-[#78716C] flex-shrink-0 pl-1" aria-hidden="true">
                              <ChevronRight size={17} strokeWidth={2.2} />
                            </div>
                          </motion.div>
                        </StaggerItem>
                      );
                    })}
                  </section>
                )}
              </WarmScreenPane>
            )}
          </div>
        </div>
      </WarmScreenPane>

      {/* Dedicated Drill-In Lesson Study Pages (Warm-cached in memory) */}
      {visitedLessonIds.map((lessonId) => {
        const lesson = lessonMap.get(lessonId);
        if (!lesson) return null;
        const paneKey = `lesson:${lessonId}`;
        const paneState: WarmPaneState =
          activeLesson?.id === lessonId
            ? 'active'
            : outgoingDrillKey === paneKey
            ? 'outgoing'
            : 'hidden';
        const subject = subjectMap.get(lesson.subjectId);
        const accentColor = getSubjectColorById(lesson.subjectId, subjects);
        const activeRevisit = resolveActiveRevisitForLesson(lessonId);

        return (
          <WarmScreenPane
            key={lessonId}
            paneState={paneState}
            enterX="34%"
            exitX={activeLesson ? '-16%' : '34%'}
            transitionKey={drillSeq}
            onExitDone={() => handleDrillExitDone(paneKey, drillSeq)}
          >
            <RevisitLessonPage
              lesson={lesson}
              subjectName={subject?.name || 'Subject'}
              accentColor={accentColor}
              activeRevisit={activeRevisit}
              onBack={handleBackToQueue}
              onToggleRevisitDone={handleToggleRevisitDone}
            />
          </WarmScreenPane>
        );
      })}
    </div>
  );
});
