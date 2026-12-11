import React, { useState, useMemo } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { useStore } from '../store';
import { useNavigation } from '../navigation';
import { useSakugaFeedback } from '../sakugaFeedback';
import { AppButton, AppProgressBar } from './ui/Controls';
import {
  IOS_TAP_SPRING,
  RollingNumber,
  SpringModal,
  StaggerItem,
} from './ui/MotionPrimitives';
import { todayStr, mondayOf, addDays } from '../utils';
import { getSubjectColorById } from '../utils/colors';
import {
  calculateDaysRemaining,
  calculateWeeksRemaining,
  calculateWeeklyTarget,
  calculateSubjectMetrics,
} from '../utils/subjectMetrics';
import {
  Atom,
  FlaskConical,
  Calculator,
  BookOpen,
  Check,
  Pencil,
  RotateCcw,
  X,
  Flame,
  Calendar,
  Clock,
} from 'lucide-react';
import {
  formatStudiedTime,
  formatBarStudyTime,
  calculateWeeklyStudiedMinutes,
  calculateDailyStudiedMinutes,
  calculateStudyStreak,
  isDailySubjectLogWatched,
} from '../utils/duration';

const CUSTOM_TARGETS_KEY = 'study_tracker_custom_weekly_targets';

interface SubjectPaceData {
  id: string;
  name: string;
  accentColor: string;
  actualProgress: number;
  weeklyTarget: number;
  autoTarget: number;
  isOverridden: boolean;
  isOnTrack: boolean;
  expectedPace: number;
  totalRemainingParts: number;
  totalParts: number;
}

export const StatsTab: React.FC = React.memo(() => {
  const { subjects, lessons, dailyEntries, revisits, examDate, updateSubject } = useStore();
  const { activeOverlay, overlayData, openOverlay, closeOverlay } = useNavigation();
  const { showToast } = useSakugaFeedback();
  const prefersReduced = useReducedMotion();

  const [customTargets, setCustomTargets] = useState<Record<string, number>>(() => {
    try {
      const saved = localStorage.getItem(CUSTOM_TARGETS_KEY);
      if (!saved) return {};
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === 'object') {
        const cleaned: Record<string, number> = {};
        for (const [key, val] of Object.entries(parsed)) {
          if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
            cleaned[key] = val;
          }
        }
        return cleaned;
      }
      return {};
    } catch {
      return {};
    }
  });

  const editingSubject =
    activeOverlay === 'stats-edit-target'
      ? (overlayData as {
          id: string;
          name: string;
          currentTarget: number;
          autoTarget: number;
        } | null)
      : null;
  const [targetInputValue, setTargetInputValue] = useState<string>('');

  const saveCustomTargets = (newTargets: Record<string, number>) => {
    setCustomTargets(newTargets);
    try {
      localStorage.setItem(CUSTOM_TARGETS_KEY, JSON.stringify(newTargets));
    } catch (e) {
      console.error('Failed to save custom targets', e);
    }
  };

  const today = todayStr();
  const monday = mondayOf(today);
  const currentWeekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(monday, i)),
    [monday]
  );

  const daysElapsedThisWeek = useMemo(() => {
    const idx = currentWeekDays.indexOf(today);
    return idx >= 0 ? idx + 1 : 1;
  }, [currentWeekDays, today]);

  const daysRemaining = useMemo(() => calculateDaysRemaining(examDate), [examDate]);
  const weeksRemaining = useMemo(() => calculateWeeksRemaining(examDate), [examDate]);

  const displaySubjects = useMemo(() => {
    if (subjects && subjects.length > 0) {
      return subjects;
    }
    return [
      { id: 'physics_default', name: 'Physics' },
      { id: 'chemistry_default', name: 'Chemistry' },
      { id: 'maths_default', name: 'Combined Maths' },
    ];
  }, [subjects]);

  const subjectPaces = useMemo<SubjectPaceData[]>(() => {
    return displaySubjects.map((subj) => {
      const accentColor = getSubjectColorById(subj.id, subjects);
      const metrics = calculateSubjectMetrics(subj, lessons);
      const totalParts = metrics.totalPartsAdded;
      const watchedParts = metrics.watchedPartsCount;
      const remainingParts = metrics.partsRemaining;

      const autoTarget = calculateWeeklyTarget(totalParts, watchedParts, weeksRemaining);
      const isOverridden =
        typeof customTargets[subj.id] === 'number' && customTargets[subj.id] > 0;
      const weeklyTarget = isOverridden ? customTargets[subj.id] : autoTarget;

      const watchedThisWeek = new Set<string>();
      currentWeekDays.forEach((d) => {
        const entry = dailyEntries[d];
        if (entry && Array.isArray(entry.subjects)) {
          entry.subjects.forEach((s) => {
            if (
              s.subjectId === subj.id &&
              (!s.lessonId || lessons.some((l) => l.id === s.lessonId)) &&
              isDailySubjectLogWatched(s, lessons)
            ) {
              watchedThisWeek.add(`${d}_${s.partId || s.id || s.lessonId}`);
            }
          });
        }
      });
      const actualProgress = watchedThisWeek.size;

      const expectedPace = weeklyTarget * (daysElapsedThisWeek / 7);
      const isOnTrack = actualProgress >= expectedPace;

      return {
        id: subj.id,
        name: subj.name,
        accentColor,
        actualProgress,
        weeklyTarget,
        autoTarget,
        isOverridden,
        isOnTrack,
        expectedPace,
        totalRemainingParts: remainingParts,
        totalParts,
      };
    });
  }, [
    displaySubjects,
    subjects,
    lessons,
    weeksRemaining,
    customTargets,
    currentWeekDays,
    dailyEntries,
    daysElapsedThisWeek,
  ]);

  const weeklyTotalWatched = useMemo(
    () => subjectPaces.reduce((sum, sp) => sum + sp.actualProgress, 0),
    [subjectPaces]
  );

  const totalWeeklyTarget = useMemo(
    () => subjectPaces.reduce((sum, sp) => sum + sp.weeklyTarget, 0),
    [subjectPaces]
  );

  const dailyTargetShare = useMemo(
    () => (totalWeeklyTarget > 0 ? totalWeeklyTarget / 7 : 1),
    [totalWeeklyTarget]
  );

  const timeStudied = useMemo(() => {
    const totalMinutes = calculateWeeklyStudiedMinutes(
      currentWeekDays,
      dailyEntries,
      lessons,
      revisits || []
    );
    return formatStudiedTime(totalMinutes);
  }, [currentWeekDays, dailyEntries, lessons, revisits]);

  const currentStreak = useMemo(
    () => calculateStudyStreak(dailyEntries, revisits || [], today, lessons),
    [dailyEntries, revisits, today, lessons]
  );

  const weekRingsData = useMemo(() => {
    const dayInitials = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
    const fullDayNames = [
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday',
    ];

    return currentWeekDays.map((dateStr, idx) => {
      const entry = dailyEntries[dateStr];
      let watchedCount = 0;
      if (entry && Array.isArray(entry.subjects)) {
        watchedCount = entry.subjects.filter(
          (s) =>
            (!s.lessonId || lessons.some((l) => l.id === s.lessonId)) &&
            isDailySubjectLogWatched(s, lessons)
        ).length;
      }

      const ratio = dailyTargetShare > 0 ? watchedCount / dailyTargetShare : 0;
      const percentage = Math.min(100, Math.round(ratio * 100));
      const isTargetMet = watchedCount > 0 && ratio >= 1.0;

      return {
        date: dateStr,
        initial: dayInitials[idx],
        fullName: fullDayNames[idx],
        watchedCount,
        percentage,
        isTargetMet,
        isToday: dateStr === today,
      };
    });
  }, [currentWeekDays, dailyEntries, today, dailyTargetShare, lessons]);

  const daysOnTarget = useMemo(
    () => weekRingsData.filter((d) => d.isTargetMet).length,
    [weekRingsData]
  );

  const weekBarData = useMemo(() => {
    const dayInitials = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
    const fullDayNames = [
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday',
    ];

    const minutesList = currentWeekDays.map((dateStr) =>
      calculateDailyStudiedMinutes(dateStr, dailyEntries, lessons, revisits || [])
    );

    const maxMinutes = Math.max(...minutesList, 60);

    return currentWeekDays.map((dateStr, idx) => {
      const minutes = minutesList[idx];
      const heightPercent =
        minutes > 0 ? Math.max(16, Math.min(100, Math.round((minutes / maxMinutes) * 100))) : 0;

      return {
        date: dateStr,
        initial: dayInitials[idx],
        fullName: fullDayNames[idx],
        minutes,
        label: formatBarStudyTime(minutes),
        heightPercent,
        isToday: dateStr === today,
      };
    });
  }, [currentWeekDays, dailyEntries, lessons, revisits, today]);

  const getSubjectIcon = (name: string) => {
    const lower = name.toLowerCase();
    if (lower.includes('chem')) return <FlaskConical size={16} strokeWidth={2.2} />;
    if (lower.includes('phys')) return <Atom size={16} strokeWidth={2.2} />;
    if (lower.includes('math') || lower.includes('comb')) {
      return <Calculator size={16} strokeWidth={2.2} />;
    }
    return <BookOpen size={16} strokeWidth={2.2} />;
  };

  const handleOpenEditTarget = (sp: SubjectPaceData) => {
    setTargetInputValue(String(sp.weeklyTarget));
    openOverlay('stats-edit-target', {
      id: sp.id,
      name: sp.name,
      currentTarget: sp.weeklyTarget,
      autoTarget: sp.autoTarget,
    });
  };

  const handleSaveTarget = () => {
    if (!editingSubject) return;
    const parsed = parseInt(targetInputValue.trim(), 10);
    if (!isNaN(parsed) && parsed > 0) {
      const updated = { ...customTargets, [editingSubject.id]: parsed };
      saveCustomTargets(updated);
      if (typeof updateSubject === 'function' && subjects.some((s) => s.id === editingSubject.id)) {
        updateSubject(editingSubject.id, { targetCount: parsed });
      }
      showToast('Target saved');
    }
    closeOverlay();
  };

  const handleResetTarget = (subjId: string) => {
    const updated = { ...customTargets };
    delete updated[subjId];
    saveCustomTargets(updated);
    if (typeof updateSubject === 'function' && subjects.some((s) => s.id === subjId)) {
      updateSubject(subjId, { targetCount: undefined });
    }
    showToast('Target reset');
    if (editingSubject && editingSubject.id === subjId) {
      closeOverlay();
    }
  };

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      {/* SECTION 1 — Per-subject pace cards */}
      <section>
        <div className="flex items-end justify-between gap-3 mb-3 px-0.5">
          <div>
            <h2 className="font-sans text-sm sm:text-base font-bold text-[#181715] m-0">
              Weekly Pace
            </h2>
            <p className="text-xs font-sans text-[#78716C] mt-0.5 flex items-center gap-1.5 m-0 tabular-nums">
              <Calendar size={12} className="text-[#78716C]" />
              <span>
                {examDate
                  ? `${weeksRemaining} ${weeksRemaining === 1 ? 'week' : 'weeks'} to exam · ${daysRemaining}d left`
                  : `${weeksRemaining} weeks baseline`}
              </span>
            </p>
          </div>
          <span className="text-xs font-sans font-medium text-[#78716C]">Mon – Sun</span>
        </div>

        {/* Mobile & Tablet (< 1024px): Unified Hairline-Divided Sheet (eliminates 2+1 orphan card gap) */}
        <div className="lg:hidden bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl overflow-visible divide-y divide-[#EFECE6] shadow-[0_1px_2px_rgba(24,23,21,0.03)]">
          {subjectPaces.map((sp, idx) => {
            const pacePct = Math.min(
              100,
              Math.round((sp.actualProgress / Math.max(1, sp.weeklyTarget)) * 100)
            );
            return (
              <StaggerItem key={sp.id} index={idx}>
                <div className="px-4 py-3.5 sm:px-5 sm:py-4 flex flex-col gap-2.5">
                  {/* Row Top: Icon + Subject & Status on left, Tabular Ratio on right */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 border"
                        style={{
                          backgroundColor: `${sp.accentColor}16`,
                          borderColor: `${sp.accentColor}30`,
                          color: sp.accentColor,
                        }}
                        title={sp.name}
                      >
                        {getSubjectIcon(sp.name)}
                      </div>

                      <div className="min-w-0">
                        <h3 className="font-sans font-bold text-sm text-[#181715] truncate m-0 leading-snug">
                          {sp.name}
                        </h3>
                        <div className="inline-flex items-center gap-1.5 mt-0.5">
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-sans font-semibold ${
                              sp.isOnTrack ? 'text-[#16A34A]' : 'text-[#D97706]'
                            }`}
                            title={
                              sp.isOnTrack
                                ? `On track (done ${sp.actualProgress} >= expected ${sp.expectedPace.toFixed(1)})`
                                : `Behind pace (done ${sp.actualProgress} < expected ${sp.expectedPace.toFixed(1)})`
                            }
                          >
                            {sp.isOnTrack ? <Check size={11} strokeWidth={2.75} /> : <Clock size={11} />}
                            <span>{sp.isOnTrack ? 'On track' : 'Behind'}</span>
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-baseline gap-1 flex-shrink-0 tabular-nums">
                      <span className="font-sans text-2xl font-extrabold text-[#181715] tracking-tight leading-none">
                        <RollingNumber value={sp.actualProgress} />
                      </span>
                      <span className="font-sans text-sm font-bold text-[#78716C] leading-none">
                        / {sp.weeklyTarget}
                      </span>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <AppProgressBar percentage={pacePct} color={sp.accentColor} className="py-1" />

                  {/* Row Footer: Target Edit & Reset / Remaining */}
                  <div className="flex items-center justify-between gap-2 text-xs font-sans">
                    <div className="inline-flex items-center gap-1.5">
                      <motion.button
                        type="button"
                        whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                        transition={IOS_TAP_SPRING}
                        onClick={() => handleOpenEditTarget(sp)}
                        className="min-h-[36px] -my-1.5 inline-flex items-center gap-1.5 text-[#78716C] hover:text-[#181715] transition-colors cursor-pointer select-none group"
                        title={`Tap to override weekly target (${sp.totalRemainingParts} parts left ÷ ${weeksRemaining}w)`}
                      >
                        <span className="tabular-nums">
                          Target <strong className="text-[#181715]">{sp.weeklyTarget}/wk</strong>
                          {sp.isOverridden && <span className="text-[#78716C] font-normal"> · Custom</span>}
                        </span>
                        {!sp.isOverridden && (
                          <Pencil size={11} className="text-[#78716C] opacity-60 group-hover:opacity-100" />
                        )}
                      </motion.button>
                    </div>

                    {sp.isOverridden ? (
                      <motion.button
                        type="button"
                        whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                        transition={IOS_TAP_SPRING}
                        onClick={() => handleResetTarget(sp.id)}
                        className="min-h-[36px] px-2 -mr-2 -my-1.5 text-[11px] text-[#78716C] hover:text-[#181715] underline underline-offset-2 cursor-pointer select-none"
                        title={`Reset to auto-calculated pace (${sp.autoTarget}/wk)`}
                      >
                        Reset
                      </motion.button>
                    ) : (
                      <span className="text-[11px] text-[#78716C] tabular-nums">
                        {sp.totalRemainingParts} left
                      </span>
                    )}
                  </div>
                </div>
              </StaggerItem>
            );
          })}
        </div>

        {/* Desktop (>= 1024px): Equal-Width Side-by-Side Cards */}
        <div
          className={`hidden lg:grid gap-3.5 ${
            subjectPaces.length === 1
              ? 'lg:grid-cols-1'
              : subjectPaces.length === 2
              ? 'lg:grid-cols-2'
              : 'lg:grid-cols-3'
          }`}
        >
          {subjectPaces.map((sp, idx) => {
            const pacePct = Math.min(
              100,
              Math.round((sp.actualProgress / Math.max(1, sp.weeklyTarget)) * 100)
            );
            return (
              <StaggerItem key={sp.id} index={idx} className="h-full">
                <div className="h-full bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl p-4 shadow-[0_1px_2px_rgba(24,23,21,0.03)] hover:border-[#CBC5B9] transition-colors flex flex-col justify-between min-h-[164px]">
                  {/* Top row: Subject icon + Unboxed Pace Indicator */}
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 border"
                      style={{
                        backgroundColor: `${sp.accentColor}16`,
                        borderColor: `${sp.accentColor}30`,
                        color: sp.accentColor,
                      }}
                      title={sp.name}
                    >
                      {getSubjectIcon(sp.name)}
                    </div>

                    {/* Unboxed status label with explicit icon + tooltip */}
                    <div className="inline-flex items-center gap-1.5 flex-shrink-0">
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-sans font-semibold ${
                          sp.isOnTrack ? 'text-[#16A34A]' : 'text-[#D97706]'
                        }`}
                        title={
                          sp.isOnTrack
                            ? `On track (done ${sp.actualProgress} >= expected ${sp.expectedPace.toFixed(1)})`
                            : `Behind pace (done ${sp.actualProgress} < expected ${sp.expectedPace.toFixed(1)})`
                        }
                      >
                        {sp.isOnTrack ? <Check size={12} strokeWidth={2.75} /> : <Clock size={12} />}
                        <span>{sp.isOnTrack ? 'On track' : 'Behind'}</span>
                      </span>
                    </div>
                  </div>

                  {/* Middle: Subject Name + Focal Tabular Metric + Color Track */}
                  <div className="mt-3">
                    <h3 className="font-sans font-semibold text-xs text-[#57534E] truncate m-0">
                      {sp.name}
                    </h3>
                    <div className="flex items-baseline gap-1 mt-1 tabular-nums">
                      <span className="font-sans text-3xl sm:text-[2.1rem] font-extrabold text-[#181715] tracking-tight leading-none">
                        <RollingNumber value={sp.actualProgress} />
                      </span>
                      <span className="font-sans text-base sm:text-lg font-bold text-[#78716C] leading-none">
                        / {sp.weeklyTarget}
                      </span>
                    </div>
                    <AppProgressBar
                      percentage={pacePct}
                      color={sp.accentColor}
                      className="mt-2.5 py-0.5"
                    />
                  </div>

                  {/* Footer: Editable Target */}
                  <div className="mt-3 pt-2.5 border-t border-[#EFECE6] flex items-center justify-between gap-2 text-xs font-sans">
                    <div className="inline-flex items-center gap-1.5">
                      <motion.button
                        type="button"
                        whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                        transition={IOS_TAP_SPRING}
                        onClick={() => handleOpenEditTarget(sp)}
                        className="inline-flex items-center gap-1.5 text-[#78716C] hover:text-[#181715] transition-colors cursor-pointer select-none group min-h-[28px]"
                        title={`Tap to override weekly target (${sp.totalRemainingParts} parts left ÷ ${weeksRemaining}w)`}
                      >
                        <span className="tabular-nums">
                          Target <strong className="text-[#181715]">{sp.weeklyTarget}/wk</strong>
                          {sp.isOverridden && <span className="text-[#78716C] font-normal"> · Custom</span>}
                        </span>
                        {!sp.isOverridden && (
                          <Pencil size={11} className="text-[#78716C] opacity-60 group-hover:opacity-100" />
                        )}
                      </motion.button>
                    </div>

                    {sp.isOverridden ? (
                      <motion.button
                        type="button"
                        whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                        transition={IOS_TAP_SPRING}
                        onClick={() => handleResetTarget(sp.id)}
                        className="text-[11px] text-[#78716C] hover:text-[#181715] underline underline-offset-2 cursor-pointer select-none min-h-[28px]"
                        title={`Reset to auto-calculated pace (${sp.autoTarget}/wk)`}
                      >
                        Reset
                      </motion.button>
                    ) : (
                      <span className="text-[11px] text-[#78716C] tabular-nums">
                        {sp.totalRemainingParts} left
                      </span>
                    )}
                  </div>
                </div>
              </StaggerItem>
            );
          })}
        </div>
      </section>

      {/* SECTION 2 — Weekly consistency & Time Studied */}
      <section>
        <div className="flex items-center justify-between mb-3 px-0.5">
          <h2 className="font-sans text-sm sm:text-base font-bold text-[#181715] m-0">
            Weekly Consistency
          </h2>
          <span className="text-xs font-sans font-medium text-[#78716C]">Current week</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {/* Card 1: Streak and Weekly Total (flat card, no image) */}
          <div className="md:col-span-2 bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(24,23,21,0.03)]">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-sans font-medium text-[#78716C] mb-1.5">
                  <Flame size={14} className="text-[#D97706]" />
                  <span>Current streak</span>
                </div>
                <div className="flex items-baseline gap-1.5 tabular-nums">
                  <span className="font-sans text-3xl sm:text-4xl font-extrabold text-[#181715] tracking-tight leading-none">
                    <RollingNumber value={currentStreak} />
                  </span>
                  <span className="font-sans text-sm sm:text-base font-medium text-[#78716C] leading-none">
                    {currentStreak === 1 ? 'day' : 'days'}
                  </span>
                </div>
              </div>

              <div className="w-[1px] h-12 bg-[#EFECE6] flex-shrink-0" />

              <div className="text-right">
                <div className="flex items-center justify-end gap-1.5 text-xs font-sans font-medium text-[#78716C] mb-1.5">
                  <BookOpen size={14} className="text-[#57534E]" />
                  <span>Watched this week</span>
                </div>
                <div className="flex items-baseline justify-end gap-1.5 tabular-nums">
                  <span className="font-sans text-3xl sm:text-4xl font-extrabold text-[#181715] tracking-tight leading-none">
                    <RollingNumber value={weeklyTotalWatched} />
                  </span>
                  <span className="font-sans text-sm sm:text-base font-medium text-[#78716C] leading-none">
                    {weeklyTotalWatched === 1 ? 'part' : 'parts'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Card 2: Daily Activity Rings */}
          <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(24,23,21,0.03)] flex flex-col justify-between">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-sans font-semibold text-[#78716C]">Daily activity</span>
              <span className="text-[11px] font-sans text-[#78716C]">Bold = Today</span>
            </div>

            <div className="flex items-center justify-between gap-3 sm:gap-4">
              <div className="flex-shrink-0 min-w-[74px]">
                <div className="font-sans text-3xl sm:text-4xl font-extrabold text-[#181715] tracking-tight leading-none tabular-nums">
                  <RollingNumber value={daysOnTarget} />/7
                </div>
                <div className="inline-flex items-center gap-1.5 text-xs font-sans font-medium text-[#78716C] mt-1.5 leading-tight">
                  <span>Days on target</span>
                </div>
              </div>

              <div className="flex-1 max-w-[250px] grid grid-cols-7 gap-1 sm:gap-1.5 text-center items-center">
                {weekRingsData.map((day) => {
                  const size = 26;
                  const strokeWidth = 2.6;
                  const center = size / 2;
                  const radius = 9.8;
                  const circumference = 2 * Math.PI * radius;
                  const offset = circumference - (day.percentage / 100) * circumference;

                  return (
                    <div key={day.date} className="flex flex-col items-center gap-1.5 select-none">
                      <div
                        className="w-8 h-8 flex items-center justify-center"
                        title={`${day.fullName}: ${day.watchedCount} / ${
                          typeof dailyTargetShare === 'number'
                            ? dailyTargetShare.toFixed(1)
                            : dailyTargetShare
                        } parts (${day.percentage}%)${day.isToday ? ' · Today' : ''}`}
                      >
                        {day.isTargetMet ? (
                          <div className="w-[24px] h-[24px] rounded-full bg-[#16A34A] flex items-center justify-center">
                            <Check size={13} strokeWidth={3} className="text-[#FFFFFF]" />
                          </div>
                        ) : (
                          <div className="relative w-[24px] h-[24px] flex items-center justify-center">
                            <svg
                              width={size}
                              height={size}
                              viewBox={`0 0 ${size} ${size}`}
                              className="w-full h-full -rotate-90"
                            >
                              <circle
                                cx={center}
                                cy={center}
                                r={radius}
                                fill="none"
                                stroke="#EFECE6"
                                strokeWidth={strokeWidth}
                              />
                              {day.percentage > 0 && (
                                <circle
                                  cx={center}
                                  cy={center}
                                  r={radius}
                                  fill="none"
                                  stroke="#181715"
                                  strokeWidth={strokeWidth}
                                  strokeDasharray={circumference}
                                  strokeDashoffset={offset}
                                  strokeLinecap="round"
                                />
                              )}
                            </svg>
                          </div>
                        )}
                      </div>

                      <span
                        className={`text-xs font-sans leading-none ${
                          day.isToday ? 'font-bold text-[#181715]' : 'font-normal text-[#78716C]'
                        }`}
                      >
                        {day.initial}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Card 3: Time Studied Bar Chart */}
          <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(24,23,21,0.03)] flex flex-col justify-between">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-sans font-semibold text-[#78716C]">Time studied</span>
              <span className="text-[11px] font-sans text-[#78716C]">Mon – Sun</span>
            </div>

            <div className="flex items-end justify-between gap-3 sm:gap-4 pt-5">
              <div className="flex-shrink-0 min-w-[74px] pb-1">
                <div className="flex items-baseline gap-1 tabular-nums">
                  <span className="font-sans text-3xl sm:text-4xl font-extrabold text-[#181715] tracking-tight leading-none">
                    {timeStudied.value}
                  </span>
                  <span className="font-sans text-sm sm:text-base font-semibold text-[#78716C] leading-none">
                    {timeStudied.unit}
                  </span>
                </div>
                <div className="text-xs font-sans font-medium text-[#78716C] mt-1.5 leading-tight">
                  This week
                </div>
              </div>

              <div className="flex-1 max-w-[250px] grid grid-cols-7 gap-1 sm:gap-1.5 text-center items-end">
                {weekBarData.map((day, dayIdx) => (
                  <div key={day.date} className="flex flex-col items-center select-none">
                    <div className="h-12 w-full flex items-end justify-center pb-1">
                      {day.minutes > 0 ? (
                        <div
                          style={{ height: `${day.heightPercent}%` }}
                          className="relative w-2.5 sm:w-3"
                          title={`${day.fullName}: ${day.minutes} min studied${day.isToday ? ' · Today' : ''}`}
                        >
                          <motion.div
                            initial={prefersReduced ? false : { scaleY: 0 }}
                            animate={{ scaleY: 1 }}
                            transition={
                              prefersReduced
                                ? { duration: 0 }
                                : { type: 'spring', stiffness: 280, damping: 26, delay: dayIdx * 0.03 }
                            }
                            className={`w-full h-full rounded-full origin-bottom ${
                              day.isToday ? 'bg-[#181715]' : 'bg-[#57534E]'
                            }`}
                          />
                          <span className="absolute -top-4 left-1/2 -translate-x-1/2 text-[8.5px] sm:text-[9px] font-sans font-medium text-[#78716C] leading-none whitespace-nowrap pointer-events-none tabular-nums">
                            {day.label}
                          </span>
                        </div>
                      ) : (
                        <div
                          className="relative w-2.5 sm:w-3 h-[3px] rounded-full bg-[#D6D1C7]"
                          title={`${day.fullName}: 0 min studied${day.isToday ? ' · Today' : ''}`}
                        >
                          <span className="absolute -top-4 left-1/2 -translate-x-1/2 text-[8.5px] sm:text-[9px] font-sans font-medium text-[#78716C] leading-none whitespace-nowrap pointer-events-none tabular-nums">
                            {day.label}
                          </span>
                        </div>
                      )}
                    </div>

                    <span
                      className={`text-xs font-sans leading-none ${
                        day.isToday ? 'font-bold text-[#181715]' : 'font-normal text-[#78716C]'
                      }`}
                    >
                      {day.initial}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Target Override Modal */}
      <SpringModal
        isOpen={!!editingSubject}
        onClose={closeOverlay}
        panelClassName="bg-[#FFFDF9] border border-[#E4E0D8] rounded-t-3xl sm:rounded-3xl w-full sm:max-w-xs p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-6 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto"
      >
        {editingSubject && (
          <>
            <div className="flex items-center justify-between">
              <h3 className="font-sans font-extrabold text-base text-[#181715] m-0">
                Override Weekly Target
              </h3>
              <motion.button
                type="button"
                whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                transition={IOS_TAP_SPRING}
                onClick={closeOverlay}
                className="w-9 h-9 rounded-full flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] cursor-pointer"
                aria-label="Close"
              >
                <X size={18} />
              </motion.button>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-sans text-[#57534E]">
                Subject: <strong className="text-[#181715]">{editingSubject.name}</strong>
              </div>
              <div className="text-xs font-sans text-[#78716C] leading-relaxed tabular-nums">
                Auto-calculated suggestion: <strong>{editingSubject.autoTarget} parts/week</strong>{' '}
                based on remaining parts ({weeksRemaining}w to exam).
              </div>
            </div>

            <div>
              <label className="block text-xs font-sans font-semibold text-[#57534E] mb-1.5">
                Target parts per week
              </label>
              <input
                type="number"
                min="1"
                max="100"
                value={targetInputValue}
                onChange={(e) => setTargetInputValue(e.target.value)}
                autoFocus
                className="w-full font-sans text-base font-bold px-3.5 py-2.5 rounded-xl border border-[#E4E0D8] bg-[#F6F4EF] text-[#181715] focus:border-[#181715] focus:bg-[#FFFDF9] tabular-nums"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              {customTargets[editingSubject.id] !== undefined && (
                <AppButton
                  variant="secondary"
                  onClick={() => handleResetTarget(editingSubject.id)}
                >
                  <RotateCcw size={13} />
                  <span>Reset Auto</span>
                </AppButton>
              )}
              <AppButton onClick={handleSaveTarget}>
                Save Target
              </AppButton>
            </div>
          </>
        )}
      </SpringModal>
    </div>
  );
});
