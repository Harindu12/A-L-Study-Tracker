import React, { useCallback, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { useStore } from '../store';
import { parseLocalDate, todayStr } from '../utils';
import {
  IOS_TAP_SPRING,
  SmoothAccordion,
  StaggerItem,
  WarmPaneState,
  WarmScreenPane,
} from './ui/MotionPrimitives';
import { StatTile } from './ui/StatTile';
import { RevisitStudyBrief } from './revisit/RevisitStudyBrief';
import {
  Calendar,
  AlertCircle,
  Clock,
  CheckCircle2,
  ChevronDown,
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

export const RevisitTab = React.memo(() => {
  const { revisits, subjects, lessons, updateRevisit, studySheetStatus, revisitLanguage, setRevisitLanguage } =
    useStore();
  const { triggerCompletionVfx, showToast, playUiSound, triggerHaptic } = useSakugaFeedback();
  const prefersReduced = useReducedMotion();
  const today = todayStr();
  const [activeView, setActiveView] = useState<'pending' | 'completed'>('pending');
  const [visitedViews, setVisitedViews] = useState<Array<'pending' | 'completed'>>(['pending']);
  const [prevView, setPrevView] = useState<'pending' | 'completed'>('pending');
  const [outgoingView, setOutgoingView] = useState<'pending' | 'completed' | null>(null);
  const [viewSeq, setViewSeq] = useState(0);
  const viewSeqRef = useRef(0);
  const [expandedRevisitIds, setExpandedRevisitIds] = useState<Record<string, boolean>>({});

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

  const toggleExpandRevisit = (revisitId: string) => {
    setExpandedRevisitIds((prev) => {
      const nextOpen = !prev[revisitId];
      playUiSound(nextOpen ? 'open' : 'close');
      triggerHaptic('light');
      return { ...prev, [revisitId]: nextOpen };
    });
  };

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

  const totalPendingCount = overdue.length + dueToday.length + upcoming.length;

  const renderPendingRow = (r: Revisit, bucket: 'overdue' | 'today' | 'upcoming', index: number) => {
    const subject = subjectMap.get(r.subjectId);
    const lesson = lessonMap.get(r.lessonId);
    const accentColor = getSubjectColorById(r.subjectId, subjects);
    const deltaDays = getDayDelta(r.date, today);
    const relativeLabel = formatRelativeLabel(deltaDays);
    const isExpanded = !!expandedRevisitIds[r.id];
    const statusEntry = studySheetStatus[r.lessonId];
    const isAnalyzing = statusEntry?.state === 'analyzing';
    const analyzingLabel =
      statusEntry?.totalParts && statusEntry.totalParts > 0
        ? `Reading ${Math.min((statusEntry.completedParts || 0) + 1, statusEntry.totalParts)}/${statusEntry.totalParts}...`
        : 'Reading videos...';
    const { partsCount, flaggedCount, hasBrief } = getLessonStudyMeta(lesson);

    return (
      <StaggerItem key={r.id} index={index}>
        <motion.div
          role="button"
          tabIndex={0}
          aria-expanded={isExpanded}
          whileTap={prefersReduced ? undefined : { scale: 0.96 }}
          transition={IOS_TAP_SPRING}
          onClick={() => toggleExpandRevisit(r.id)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              toggleExpandRevisit(r.id);
            }
          }}
          className="px-4 sm:px-5 py-3.5 hover:bg-[#F9F7F2] transition-colors flex items-center gap-3 cursor-pointer select-none"
        >
          {/* Single-tap Sakuga completion checkbox */}
          <AppCheckbox
            checked={false}
            onChange={(_checked, el) => {
              const isClearingAllDue = bucket !== 'upcoming' && overdue.length + dueToday.length === 1;
              updateRevisit(r.id, { done: true });
              triggerCompletionVfx({
                targetEl: el,
                color: accentColor,
                variant: isClearingAllDue ? 'milestone' : 'tick',
                title: isClearingAllDue ? 'All Reviews Caught Up!' : undefined,
                subtitle: isClearingAllDue ? 'Zero due reviews left today' : undefined,
              });
              if (!isClearingAllDue) {
                showToast('Review completed');
              }
            }}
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
                    <span>{analyzingLabel}</span>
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
            <ChevronDown
              size={17}
              strokeWidth={2.2}
              className={`transition-transform duration-200 ${
                isExpanded ? 'rotate-180 text-[#181715]' : ''
              }`}
            />
          </div>
        </motion.div>

        {lesson && (
          <SmoothAccordion isOpen={isExpanded}>
            <RevisitStudyBrief lesson={lesson} accentColor={accentColor} />
          </SmoothAccordion>
        )}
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

  return (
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
                const isExpanded = !!expandedRevisitIds[r.id];
                const { partsCount, flaggedCount, hasBrief } = getLessonStudyMeta(lesson);

                return (
                  <StaggerItem key={r.id} index={idx}>
                    <motion.div
                      role="button"
                      tabIndex={0}
                      aria-expanded={isExpanded}
                      whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                      transition={IOS_TAP_SPRING}
                      onClick={() => toggleExpandRevisit(r.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggleExpandRevisit(r.id);
                        }
                      }}
                      className="px-4 sm:px-5 py-3.5 bg-[#F9F7F2]/60 flex items-center gap-3 opacity-85 hover:opacity-100 transition-opacity cursor-pointer select-none"
                    >
                      <AppCheckbox
                        checked={true}
                        onChange={() => {
                          playUiSound('tap');
                          triggerHaptic('light');
                          updateRevisit(r.id, { done: false });
                          showToast('Marked pending');
                        }}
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
                        <ChevronDown
                          size={17}
                          strokeWidth={2.2}
                          className={`transition-transform duration-200 ${
                            isExpanded ? 'rotate-180 text-[#181715]' : ''
                          }`}
                        />
                      </div>
                    </motion.div>

                    {lesson && (
                      <SmoothAccordion isOpen={isExpanded}>
                        <RevisitStudyBrief lesson={lesson} accentColor={accentColor} />
                      </SmoothAccordion>
                    )}
                  </StaggerItem>
                );
              })}
              </section>
            )}
          </WarmScreenPane>
        )}
      </div>
    </div>
  );
});
