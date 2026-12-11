import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  Atom,
  BookOpen,
  Calculator,
  Calendar,
  Check,
  ChevronRight,
  Flame,
  FlaskConical,
  Plus,
  Repeat,
  RotateCcw,
} from 'lucide-react';
import { useStore } from '../store';
import { useNavigation } from '../navigation';
import { useSakugaFeedback } from '../sakugaFeedback';
import { todayStr } from '../utils';
import { getSubjectColorById } from '../utils/colors';
import { calculateStudyStreak } from '../utils/duration';
import { computeWeeklyPaceSummary } from '../utils/weeklyPace';
import { getMergedHourBlocksForDate, materializeRecurringBlock } from '../utils/recurring';
import { CrispPhotoBackdrop } from './ui/CrispPhotoBackdrop';
import {
  IOS_BOUNCE_SPRING,
  IOS_TAP_SPRING,
  RollingNumber,
  StaggerItem,
} from './ui/MotionPrimitives';

interface HomeTaskItem {
  id: string;
  source: 'hour' | 'subject' | 'revisit';
  title: string;
  subtitle: string;
  timeLabel?: string;
  duration?: string;
  done: boolean;
  sortMinutes: number;
  subjectId?: string;
  lessonId?: string;
  partId?: string;
  accentColor: string;
  recurringId?: string;
  isVirtualRecurring?: boolean;
}

function parseTimeToMinutes(raw?: string): number {
  if (!raw) return 24 * 60 + 1;
  const cleaned = raw.trim();
  const match24 = cleaned.match(/^(\d{1,2}):(\d{2})$/);
  if (match24) {
    return parseInt(match24[1], 10) * 60 + parseInt(match24[2], 10);
  }
  const match12 = cleaned.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (match12) {
    let h = parseInt(match12[1], 10);
    const m = parseInt(match12[2], 10);
    const period = match12[3].toUpperCase();
    if (period === 'PM' && h < 12) h += 12;
    if (period === 'AM' && h === 12) h = 0;
    return h * 60 + m;
  }
  return 24 * 60 + 1;
}

function formatDisplayTime(raw?: string): string | undefined {
  if (!raw || !raw.trim()) return undefined;
  const cleaned = raw.trim();
  const match24 = cleaned.match(/^(\d{1,2}):(\d{2})$/);
  if (!match24) return cleaned;
  const h24 = parseInt(match24[1], 10);
  const m = match24[2];
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${m} ${period}`;
}

function renderSubjectGlyph(name: string, size = 18) {
  const lower = name.toLowerCase();
  if (lower.includes('chem')) return <FlaskConical size={size} strokeWidth={2} />;
  if (lower.includes('phys')) return <Atom size={size} strokeWidth={2} />;
  if (lower.includes('math') || lower.includes('comb')) {
    return <Calculator size={size} strokeWidth={2} />;
  }
  return <BookOpen size={size} strokeWidth={2} />;
}

export const HomeTab: React.FC = React.memo(() => {
  const {
    subjects,
    lessons,
    dailyEntries,
    recurringBlocks,
    revisits,
    examDate,
    saveDailyEntry,
    updateLessonParts,
    updateRevisit,
  } = useStore();
  const { setTab, openSubject, openTabOverlay } = useNavigation();
  const { triggerCompletionVfx, playUiSound, triggerHaptic, showToast } = useSakugaFeedback();
  const prefersReduced = useReducedMotion();
  const [bouncedTaskKey, setBouncedTaskKey] = useState<string | null>(null);

  const today = todayStr();

  const weeklyPace = useMemo(
    () => computeWeeklyPaceSummary(subjects, lessons, dailyEntries, examDate, today),
    [subjects, lessons, dailyEntries, examDate, today]
  );

  const currentStreak = useMemo(
    () => calculateStudyStreak(dailyEntries, revisits || [], today, lessons),
    [dailyEntries, revisits, today, lessons]
  );

  const dueRevisitsCount = useMemo(
    () =>
      revisits.filter(
        (r) => !r.done && r.date <= today && lessons.some((l) => l.id === r.lessonId)
      ).length,
    [revisits, lessons, today]
  );

  const todayTasks = useMemo<HomeTaskItem[]>(() => {
    const entry = dailyEntries[today];
    const items: HomeTaskItem[] = [];
    const subjectMap = new Map<string, (typeof subjects)[number]>(
      subjects.map((s) => [s.id, s])
    );
    const lessonMap = new Map<string, (typeof lessons)[number]>(
      lessons.map((l) => [l.id, l])
    );

    if (entry?.subjects) {
      for (const log of entry.subjects) {
        const lesson = lessonMap.get(log.lessonId);
        if (log.lessonId && !lesson) continue;
        const subject = subjectMap.get(log.subjectId);
        const part =
          lesson && log.partId ? lesson.parts?.find((p) => p.id === log.partId) : undefined;
        const isDone = part ? Boolean(part.watched) : Boolean(log.studied);
        const title = part
          ? `${lesson?.name || 'Lesson'} — ${part.name}`
          : lesson?.name || subject?.name || 'Study Session';
        const timeSource = log.startTime;
        items.push({
          id: log.id,
          source: 'subject',
          title,
          subtitle: subject?.name || 'Study',
          timeLabel: formatDisplayTime(timeSource),
          duration: log.duration || undefined,
          done: isDone,
          sortMinutes: parseTimeToMinutes(timeSource),
          subjectId: log.subjectId,
          lessonId: log.lessonId,
          partId: log.partId,
          accentColor: getSubjectColorById(log.subjectId, subjects),
        });
      }
    }

    const mergedHours = getMergedHourBlocksForDate(today, dailyEntries, recurringBlocks);
    for (const h of mergedHours) {
      const isBreak = h.category?.toLowerCase() === 'break';
      if (isBreak) continue;
      const subject = h.subjectId ? subjectMap.get(h.subjectId) : undefined;
      const timeSource = h.startTime || h.time;
      const rawFirstLine = (h.task || '').split('\n')[0]?.split(':')[0]?.trim() || 'Study task';
      items.push({
        id: h.id,
        source: 'hour',
        title: rawFirstLine,
        subtitle: subject?.name || h.category || 'Task',
        timeLabel: formatDisplayTime(timeSource),
        duration: h.duration || undefined,
        done: Boolean(h.done),
        sortMinutes: parseTimeToMinutes(timeSource),
        subjectId: h.subjectId,
        accentColor: h.subjectId ? getSubjectColorById(h.subjectId, subjects) : '#181715',
        recurringId: h.recurringId,
        isVirtualRecurring: h.isVirtualRecurring,
      });
    }

    for (const r of revisits) {
      if (r.date !== today) continue;
      const lesson = lessonMap.get(r.lessonId);
      if (!lesson) continue;
      const subject = subjectMap.get(r.subjectId);
      items.push({
        id: r.id,
        source: 'revisit',
        title: `Review: ${lesson.name}`,
        subtitle: `${subject?.name || 'Subject'} · ${r.type}`,
        done: Boolean(r.done),
        sortMinutes: 24 * 60 + 2,
        subjectId: r.subjectId,
        lessonId: r.lessonId,
        accentColor: getSubjectColorById(r.subjectId, subjects),
      });
    }

    return items.sort((a, b) => {
      if (a.sortMinutes !== b.sortMinutes) return a.sortMinutes - b.sortMinutes;
      return Number(a.done) - Number(b.done);
    });
  }, [dailyEntries, recurringBlocks, lessons, revisits, subjects, today]);

  const completedTodayCount = useMemo(
    () => todayTasks.filter((t) => t.done).length,
    [todayTasks]
  );

  const handleToggleHomeTask = (item: HomeTaskItem, targetEl: HTMLElement | null) => {
    const taskKey = `${item.source}-${item.id}`;
    setBouncedTaskKey(taskKey);
    window.setTimeout(() => {
      setBouncedTaskKey((prev) => (prev === taskKey ? null : prev));
    }, 320);
    const nextDone = !item.done;
    const currentEntry = dailyEntries[today] || {
      date: today,
      hours: [],
      subjects: [],
      teachback: '',
      notes: '',
    };

    if (item.source === 'hour') {
      if (item.isVirtualRecurring && item.recurringId) {
        const rule = recurringBlocks.find((r) => r.id === item.recurringId);
        if (rule) {
          const materialized = materializeRecurringBlock(rule, { done: nextDone });
          saveDailyEntry(today, {
            ...currentEntry,
            hours: [...(currentEntry.hours || []), materialized],
          });
        }
      } else {
        const updatedHours = (currentEntry.hours || []).map((h) =>
          h.id === item.id ? { ...h, done: nextDone } : h
        );
        saveDailyEntry(today, { ...currentEntry, hours: updatedHours });
      }
    } else if (item.source === 'subject') {
      const updatedSubjects = (currentEntry.subjects || []).map((s) =>
        s.id === item.id ? { ...s, studied: nextDone } : s
      );
      saveDailyEntry(today, { ...currentEntry, subjects: updatedSubjects });

      if (item.lessonId && item.partId) {
        const lesson = lessons.find((l) => l.id === item.lessonId);
        if (lesson?.parts) {
          const updatedParts = lesson.parts.map((p) =>
            p.id === item.partId ? { ...p, watched: nextDone } : p
          );
          updateLessonParts(lesson.id, updatedParts);
        }
      }
    } else if (item.source === 'revisit') {
      updateRevisit(item.id, { done: nextDone });
    }

    if (nextDone) {
      triggerCompletionVfx({
        targetEl,
        color: item.accentColor,
        variant: 'tick',
      });
      showToast('Completed');
    } else {
      playUiSound('tap');
      triggerHaptic('light');
    }
  };

  const orderedSubjects = useMemo(() => {
    return [...weeklyPace.subjectPaces].sort((a, b) => {
      const aActive = a.overallPercent > 0 && a.overallPercent < 100 ? 1 : 0;
      const bActive = b.overallPercent > 0 && b.overallPercent < 100 ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;
      return b.overallPercent - a.overallPercent;
    });
  }, [weeklyPace.subjectPaces]);

  const subjectsScrollRef = useRef<HTMLDivElement | null>(null);
  const [activeSubjectDot, setActiveSubjectDot] = useState(0);
  const subjectDotCount = orderedSubjects.length > 2 ? orderedSubjects.length - 1 : 1;

  const syncActiveSubjectDot = useCallback(() => {
    const el = subjectsScrollRef.current;
    if (!el || subjectDotCount <= 1) {
      setActiveSubjectDot(0);
      return;
    }
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 1) {
      setActiveSubjectDot(0);
      return;
    }
    const ratio = Math.max(0, Math.min(1, el.scrollLeft / maxScroll));
    setActiveSubjectDot(Math.round(ratio * (subjectDotCount - 1)));
  }, [subjectDotCount]);

  useEffect(() => {
    syncActiveSubjectDot();
    window.addEventListener('resize', syncActiveSubjectDot, { passive: true });
    return () => window.removeEventListener('resize', syncActiveSubjectDot);
  }, [syncActiveSubjectDot, orderedSubjects.length]);

  const scrollToSubjectDot = (dotIndex: number) => {
    const el = subjectsScrollRef.current;
    if (!el || subjectDotCount <= 1) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    const targetLeft = (dotIndex / (subjectDotCount - 1)) * maxScroll;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({
      left: targetLeft,
      behavior: prefersReduced ? 'auto' : 'smooth',
    });
    setActiveSubjectDot(dotIndex);
  };

  const formattedDateHeading = useMemo(() => {
    const d = new Date();
    return d.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    });
  }, []);

  return (
    <div className="flex flex-col gap-6 sm:gap-7">
      {/* Dark Atmospheric Weekly Progress Hero Card */}
      <motion.button
        type="button"
        whileTap={prefersReduced ? undefined : { scale: 0.96 }}
        transition={IOS_TAP_SPRING}
        onClick={() => {
          playUiSound('tab');
          triggerHaptic('light');
          setTab('stats');
        }}
        className="group relative w-full text-left rounded-[22px] sm:rounded-[26px] overflow-hidden bg-[#1D201B] text-[#FFFDF9] p-5 sm:p-7 min-h-[156px] sm:min-h-[184px] flex flex-col justify-between shadow-[0_12px_30px_-12px_rgba(24,23,21,0.34)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#181715]"
      >
        <CrispPhotoBackdrop hoverZoom />

        <div className="relative z-10 flex items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs sm:text-[13px] font-sans font-medium text-[#E7E4DC] tracking-normal">
              <span>This week</span>
              {examDate && (
                <>
                  <span aria-hidden="true" className="opacity-55">
                    ·
                  </span>
                  <span className="tabular-nums opacity-85">
                    {weeklyPace.weeksRemaining}{' '}
                    {weeklyPace.weeksRemaining === 1 ? 'week' : 'weeks'} to exam
                  </span>
                </>
              )}
            </div>

            <div className="mt-1.5 flex items-baseline gap-1.5 tabular-nums">
              <span className="font-sans text-[2.25rem] sm:text-[2.85rem] font-extrabold leading-none tracking-tight text-[#FFFDF9]">
                <RollingNumber value={weeklyPace.weeklyWatched} />
              </span>
              <span className="font-sans text-lg sm:text-2xl font-semibold leading-none text-[#FFFDF9]/75">
                / {weeklyPace.totalWeeklyTarget}
              </span>
            </div>

            <div className="mt-1 text-xs sm:text-[13px] font-sans font-medium text-[#E7E4DC]/85">
              {weeklyPace.totalWeeklyTarget === 1 ? 'part target' : 'parts'}
              {weeklyPace.totalWeeklyTarget > 0 && (
                <>
                  <span aria-hidden="true" className="mx-1.5 opacity-55">
                    ·
                  </span>
                  <span className="tabular-nums">{weeklyPace.pacePercent}%</span>
                </>
              )}
            </div>
          </div>

          <span className="inline-flex items-center gap-1 text-xs sm:text-sm font-sans font-semibold text-[#FFFDF9]/95 group-hover:text-white whitespace-nowrap flex-shrink-0 pb-1 transition-transform duration-200 group-hover:translate-x-0.5">
            <span>{weeklyPace.pacePercent >= 100 ? 'Goal met' : 'Keep going'}</span>
            <ChevronRight size={15} strokeWidth={2.4} />
          </span>
        </div>

        {/* Slim Editorial Progress Track */}
        <div className="relative z-10 mt-5 h-[5px] w-full rounded-full bg-[#FFFDF9]/25 overflow-hidden">
          <motion.div
            className="h-full w-full rounded-full bg-[#FFFDF9] origin-left"
            initial={false}
            animate={{ scaleX: Math.min(1, Math.max(0, weeklyPace.pacePercent / 100)) }}
            transition={prefersReduced ? { duration: 0 } : { type: 'spring', stiffness: 260, damping: 28 }}
          />
        </div>
      </motion.button>

      {/* Active Subjects Horizontal Swipeable Carousel (Desktop Multi-Column Grid) */}
      <section aria-label="Active subjects">
        <div className="flex items-center justify-between gap-3 mb-3 px-0.5">
          <h2 className="font-sans text-[15px] sm:text-base font-bold text-[#181715] m-0 tracking-tight">
            Active Subjects
          </h2>
          <motion.button
            type="button"
            whileTap={prefersReduced ? undefined : { scale: 0.96 }}
            transition={IOS_TAP_SPRING}
            onClick={() => {
              playUiSound('tab');
              triggerHaptic('light');
              setTab('lessons');
            }}
            className="inline-flex items-center gap-1 text-xs font-sans font-semibold text-[#57534E] hover:text-[#181715] transition-colors cursor-pointer whitespace-nowrap min-h-[36px] px-1 -mr-1"
          >
            <span>See all</span>
            <ArrowRight size={13} strokeWidth={2.2} />
          </motion.button>
        </div>

        {orderedSubjects.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#D6D1C7] bg-[#FFFDF9] p-6 text-center flex flex-col items-center gap-2.5">
            <p className="text-sm font-sans font-semibold text-[#181715] m-0">
              No subjects added yet
            </p>
            <p className="text-xs font-sans text-[#78716C] m-0">
              Add your A/L subjects to track lessons, video parts, and weekly targets.
            </p>
            <motion.button
              type="button"
              whileTap={prefersReduced ? undefined : { scale: 0.96 }}
              transition={IOS_TAP_SPRING}
              onClick={() => openTabOverlay('lessons', 'curriculum-add-subject')}
              className="mt-1 min-h-[40px] px-4 py-2 rounded-xl bg-[#181715] text-[#FFFDF9] hover:bg-[#2E2C28] text-xs font-sans font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus size={14} strokeWidth={2.5} />
              <span>Add Subject</span>
            </motion.button>
          </div>
        ) : (
          <div>
            <div
              ref={subjectsScrollRef}
              onScroll={syncActiveSubjectDot}
              className="flex lg:grid lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-3.5 overflow-x-auto lg:overflow-visible snap-x snap-mandatory scrollbar-hide pb-0.5"
            >
              {orderedSubjects.map((subj, idx) => {
                const statusLabel =
                  subj.totalParts > 0 && subj.overallPercent >= 100
                    ? 'Completed'
                    : subj.watchedParts > 0
                    ? 'In progress'
                    : 'Not started';

                return (
                  <StaggerItem
                    key={subj.id}
                    index={idx}
                    className={`snap-start flex-shrink-0 ${
                      orderedSubjects.length === 1
                        ? 'w-full'
                        : 'w-[calc((100%-12px)/2)] sm:w-[calc((100%-14px)/2)]'
                    } lg:w-auto`}
                  >
                    <motion.button
                      type="button"
                      whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                      transition={IOS_TAP_SPRING}
                      onClick={() => {
                        playUiSound('tap');
                        triggerHaptic('light');
                        openSubject(subj.id);
                      }}
                      className="group w-full h-full text-left rounded-2xl bg-[#FFFDF9] border border-[#E4E0D8] hover:border-[#C7C1B5] p-3.5 sm:p-4 shadow-[0_1px_2px_rgba(24,23,21,0.03)] hover:shadow-[0_6px_18px_-8px_rgba(24,23,21,0.1)] transition-colors cursor-pointer flex flex-col justify-between gap-3.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#181715]"
                    >
                      {/* Compact Top Row: Tinted Icon Chip + Quiet Unboxed Status */}
                      <div className="flex items-center justify-between gap-2">
                        <div
                          className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 border"
                          style={{
                            backgroundColor: `${subj.accentColor}14`,
                            borderColor: `${subj.accentColor}2A`,
                            color: subj.accentColor,
                          }}
                        >
                          {renderSubjectGlyph(subj.name, 15)}
                        </div>
                        <span
                          className="text-[11px] font-sans font-semibold tracking-tight leading-none truncate"
                          style={{
                            color: statusLabel === 'Completed' ? '#16A34A' : '#78716C',
                          }}
                        >
                          {statusLabel}
                        </span>
                      </div>

                      {/* Subject Title & Counts */}
                      <div className="min-w-0">
                        <h3 className="font-sans text-[13.5px] sm:text-sm font-bold text-[#181715] truncate m-0 leading-snug">
                          {subj.name}
                        </h3>
                        <p className="text-[11.5px] font-sans text-[#78716C] truncate mt-0.5 m-0 tabular-nums">
                          {subj.watchedParts}/{subj.totalParts} parts · {subj.totalLessons}{' '}
                          {subj.totalLessons === 1 ? 'lesson' : 'lessons'}
                        </p>
                      </div>

                      {/* Progress Readout & Slim Track */}
                      <div>
                        <div className="flex items-center justify-between text-[11px] font-sans font-bold tabular-nums mb-1.5">
                          <span className="text-[#181715]">{subj.overallPercent}%</span>
                          <span className="font-medium text-[#78716C]">
                            {subj.remainingParts} left
                          </span>
                        </div>
                        <div className="h-[4px] w-full rounded-full bg-[#EFECE6] overflow-hidden">
                          <motion.div
                            className="h-full w-full rounded-full origin-left"
                            initial={false}
                            animate={{ scaleX: Math.min(1, Math.max(0, subj.overallPercent / 100)) }}
                            transition={
                              prefersReduced
                                ? { duration: 0 }
                                : { type: 'spring', stiffness: 260, damping: 28 }
                            }
                            style={{
                              backgroundColor:
                                subj.overallPercent >= 100 ? '#16A34A' : subj.accentColor,
                            }}
                          />
                        </div>
                      </div>
                    </motion.button>
                  </StaggerItem>
                );
              })}
            </div>

            {/* Mobile Scroll Dots (shown only when more than 2 cards exist) */}
            {subjectDotCount > 1 && (
              <div
                className="lg:hidden flex items-center justify-center gap-0.5 mt-2"
                role="tablist"
                aria-label="Active subjects scroll position"
              >
                {Array.from({ length: subjectDotCount }, (_, idx) => {
                  const isActive = idx === activeSubjectDot;
                  return (
                    <button
                      key={idx}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-label={`Show subjects view ${idx + 1} of ${subjectDotCount}`}
                      onClick={() => scrollToSubjectDot(idx)}
                      className="min-h-[28px] px-1 flex items-center justify-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#181715] rounded-full"
                    >
                      <span
                        className={`block h-1.5 rounded-full transition-colors duration-200 ${
                          isActive
                            ? 'w-4 bg-[#181715]'
                            : 'w-1.5 bg-[#D6D1C7] hover:bg-[#A8A29E]'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Lower Split: Today's Tasks + Desktop Calm Snapshot */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        {/* Today's Tasks Checklist */}
        <section aria-label="Today's tasks" className="lg:col-span-8 flex flex-col">
          <div className="flex items-center justify-between gap-3 mb-2.5 px-0.5">
            <h2 className="font-sans text-[15px] sm:text-base font-bold text-[#181715] m-0 tracking-tight">
              Today&apos;s Tasks
            </h2>
            <div className="flex items-center gap-2.5 text-xs font-sans text-[#78716C] tabular-nums">
              <span>
                {todayTasks.length === 0
                  ? '0 tasks'
                  : completedTodayCount > 0
                  ? `${completedTodayCount}/${todayTasks.length} done`
                  : `${todayTasks.length} ${todayTasks.length === 1 ? 'task' : 'tasks'}`}
              </span>
              <span aria-hidden="true" className="text-[#D6D1C7]">
                ·
              </span>
              <button
                type="button"
                onClick={() => {
                  playUiSound('tab');
                  triggerHaptic('light');
                  setTab('calendar');
                }}
                className="font-semibold text-[#57534E] hover:text-[#181715] transition-colors cursor-pointer"
              >
                Schedule
              </button>
            </div>
          </div>

          {todayTasks.length === 0 ? (
            <div className="rounded-2xl border border-[#E4E0D8] bg-[#FFFDF9] px-5 py-8 text-center flex flex-col items-center gap-2">
              <p className="font-sans text-sm font-semibold text-[#181715] m-0">
                Nothing scheduled for today
              </p>
              <p className="font-sans text-xs text-[#78716C] m-0">
                {formattedDateHeading} — plan a quick study block or lesson part.
              </p>
              <motion.button
                type="button"
                whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                transition={IOS_TAP_SPRING}
                onClick={() => openTabOverlay('calendar', 'calendar-add-task')}
                className="mt-2 min-h-[40px] px-4 py-2 rounded-xl bg-[#181715] text-[#FFFDF9] hover:bg-[#2E2C28] text-xs font-sans font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus size={14} strokeWidth={2.4} />
                <span>Add Task</span>
              </motion.button>
            </div>
          ) : (
            <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-[20px] divide-y divide-[#EFECE6] shadow-[0_1px_2px_rgba(24,23,21,0.03)] overflow-hidden">
              {todayTasks.map((item, idx) => {
                const taskKey = `${item.source}-${item.id}`;
                const isBouncing = bouncedTaskKey === taskKey;
                return (
                  <StaggerItem key={taskKey} index={idx}>
                    <div className="px-4 py-3 flex items-center gap-3 hover:bg-[#FAF8F4] transition-colors">
                      {/* 44px touch hitbox circular check matching reference editorial style */}
                      <motion.button
                        type="button"
                        role="checkbox"
                        aria-checked={item.done}
                        aria-label={
                          item.done
                            ? `Mark ${item.title} incomplete`
                            : `Mark ${item.title} complete`
                        }
                        whileTap={prefersReduced ? undefined : { scale: 0.9 }}
                        transition={IOS_TAP_SPRING}
                        onClick={(e) => handleToggleHomeTask(item, e.currentTarget)}
                        className="w-11 h-11 -ml-2.5 flex items-center justify-center rounded-full flex-shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#181715]"
                      >
                        <motion.span
                          initial={false}
                          animate={
                            prefersReduced
                              ? { scale: 1 }
                              : isBouncing
                              ? { scale: [0.8, 1.22, 1] }
                              : { scale: 1 }
                          }
                          transition={
                            prefersReduced
                              ? { duration: 0 }
                              : isBouncing
                              ? { duration: 0.28, times: [0, 0.5, 1], ease: 'easeOut' }
                              : IOS_BOUNCE_SPRING
                          }
                          className={`w-[22px] h-[22px] rounded-full flex items-center justify-center transition-colors duration-150 ${
                            item.done
                              ? 'bg-[#181715] border-[1.5px] border-[#181715] text-[#FFFDF9]'
                              : 'bg-transparent border-[1.5px] border-[#C9C3B8] hover:border-[#181715] text-transparent'
                          }`}
                        >
                          <Check size={12} strokeWidth={3} />
                        </motion.span>
                      </motion.button>

                      {/* Title & unboxed metadata */}
                      <motion.button
                        type="button"
                        whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                        transition={IOS_TAP_SPRING}
                        onClick={() => {
                          playUiSound('tap');
                          triggerHaptic('light');
                          setTab(item.source === 'revisit' ? 'revisit' : 'calendar');
                        }}
                        className="flex-1 min-w-0 text-left flex items-center justify-between gap-2 cursor-pointer py-0.5"
                      >
                        <div className="min-w-0">
                          <div
                            className={`font-sans text-[13.5px] sm:text-sm font-semibold leading-snug truncate ${
                              item.done
                                ? 'line-through text-[#78716C]'
                                : 'text-[#181715]'
                            }`}
                          >
                            {item.title}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-xs font-sans text-[#78716C] tabular-nums truncate">
                            <span className="truncate">{item.subtitle}</span>
                            {item.timeLabel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="whitespace-nowrap">{item.timeLabel}</span>
                              </>
                            )}
                            {item.duration && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="whitespace-nowrap">{item.duration}</span>
                              </>
                            )}
                            {item.recurringId && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
                                  <Repeat size={10.5} strokeWidth={2.2} aria-hidden="true" />
                                  <span>Weekly</span>
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <ChevronRight
                          size={16}
                          className="text-[#A8A29E] flex-shrink-0"
                          aria-hidden="true"
                        />
                      </motion.button>
                    </div>
                  </StaggerItem>
                );
              })}
            </div>
          )}
        </section>

        {/* Desktop Secondary Column: Calm Study Snapshot */}
        <aside className="hidden lg:flex lg:col-span-4 flex-col gap-3">
          <h2 className="font-sans text-base font-bold text-[#181715] m-0 tracking-tight px-0.5">
            At a Glance
          </h2>
          <div className="rounded-[20px] border border-[#E4E0D8] bg-[#FFFDF9] p-4 divide-y divide-[#EFECE6] shadow-[0_1px_2px_rgba(24,23,21,0.03)]">
            <div className="pb-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#F6F4EF] border border-[#E4E0D8] flex items-center justify-center text-[#D97706] flex-shrink-0">
                  <Flame size={17} />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-sans text-[#78716C]">Study streak</div>
                  <div className="text-sm font-sans font-bold text-[#181715] tabular-nums">
                    {currentStreak} {currentStreak === 1 ? 'day' : 'days'}
                  </div>
                </div>
              </div>
              <span
                className={`text-xs font-sans font-semibold ${
                  weeklyPace.isOnTrack ? 'text-[#16A34A]' : 'text-[#D97706]'
                }`}
              >
                {weeklyPace.isOnTrack ? 'On track' : 'Behind'}
              </span>
            </div>

            <motion.button
              type="button"
              whileTap={prefersReduced ? undefined : { scale: 0.96 }}
              transition={IOS_TAP_SPRING}
              onClick={() => {
                playUiSound('tab');
                triggerHaptic('light');
                setTab('revisit');
              }}
              className="w-full py-3.5 flex items-center justify-between gap-3 text-left hover:opacity-80 transition-opacity cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#F6F4EF] border border-[#E4E0D8] flex items-center justify-center text-[#181715] flex-shrink-0">
                  <RotateCcw size={16} />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-sans text-[#78716C]">Due revisits</div>
                  <div className="text-sm font-sans font-bold text-[#181715] tabular-nums">
                    {dueRevisitsCount === 0
                      ? 'All caught up'
                      : `${dueRevisitsCount} ready to review`}
                  </div>
                </div>
              </div>
              <ChevronRight size={15} className="text-[#A8A29E] flex-shrink-0" />
            </motion.button>

            <motion.button
              type="button"
              whileTap={prefersReduced ? undefined : { scale: 0.96 }}
              transition={IOS_TAP_SPRING}
              onClick={() => {
                playUiSound('tab');
                triggerHaptic('light');
                setTab('lessons');
              }}
              className="w-full pt-3.5 flex items-center justify-between gap-3 text-left hover:opacity-80 transition-opacity cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#F6F4EF] border border-[#E4E0D8] flex items-center justify-center text-[#181715] flex-shrink-0">
                  <Calendar size={16} />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-sans text-[#78716C]">Exam countdown</div>
                  <div className="text-sm font-sans font-bold text-[#181715] tabular-nums">
                    {examDate
                      ? `${weeklyPace.daysRemaining}d remaining`
                      : 'Set exam date'}
                  </div>
                </div>
              </div>
              <ChevronRight size={15} className="text-[#A8A29E] flex-shrink-0" />
            </motion.button>
          </div>
        </aside>
      </div>
    </div>
  );
});
