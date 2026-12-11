import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  Calendar as CalendarIcon,
  Check,
  Loader2,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import { Lesson, LessonPart, Subject } from '../types';
import { addDays } from '../utils';
import { getSubjectColorById } from '../utils/colors';
import { formatMinutesAsDuration } from '../utils/duration';
import {
  WEEKDAY_OPTIONS,
  REPEATING_CATEGORIES,
  formatWeekdaysShort,
} from '../utils/recurring';
import { useSakugaFeedback } from '../sakugaFeedback';
import {
  AppButton,
  AppCheckbox,
  AppInput,
  AppRadioGroup,
  AppSegmentedControl,
} from './ui/Controls';
import { IOS_TAP_SPRING, SpringModal, useSpringModalDrag } from './ui/MotionPrimitives';

export const TASK_CATEGORIES = [
  'Study Block',
  'Class',
  'Revision',
  'Past Paper',
  'Tuition',
  'Notes',
  'Break',
] as const;

const DURATION_PRESETS = [
  { minutes: 15, label: '15m' },
  { minutes: 30, label: '30m' },
  { minutes: 45, label: '45m' },
  { minutes: 50, label: '50m' },
  { minutes: 60, label: '1h' },
  { minutes: 90, label: '1h 30m' },
  { minutes: 120, label: '2h' },
] as const;

export type VideoLookupStatus =
  | { status: 'idle' }
  | { status: 'loading'; partId: string }
  | { status: 'ready'; partId: string; minutes: number; cached: boolean }
  | { status: 'live'; partId: string }
  | { status: 'unavailable'; partId: string }
  | { status: 'non-youtube'; partId: string };

interface AddTaskComposerProps {
  isOpen: boolean;
  onClose: () => void;
  today: string;
  targetDate: string;
  onChangeTargetDate: (nextDate: string) => void;
  addMode: 'task' | 'subject' | 'repeating';
  onChangeAddMode: (nextMode: 'task' | 'subject' | 'repeating') => void;
  subjects: Subject[];
  lessons: Lesson[];
  newTaskTitle: string;
  setNewTaskTitle: (val: string) => void;
  newTaskDetail: string;
  setNewTaskDetail: (val: string) => void;
  newTaskSubjectId: string;
  setNewTaskSubjectId: (val: string) => void;
  newTaskCategory: string;
  setNewTaskCategory: (val: string) => void;
  newRepeatCategory: string;
  setNewRepeatCategory: (val: string) => void;
  newRepeatDays: number[];
  setNewRepeatDays: React.Dispatch<React.SetStateAction<number[]>>;
  newRepeatStartDate: string;
  setNewRepeatStartDate: (val: string) => void;
  newTaskStartTime: string;
  onChangeStartTime: (nextStart: string) => void;
  newTaskEndTime: string;
  onChangeTaskEndTime: (nextEnd: string) => void;
  onApplyDurationPreset: (minutes: number) => void;
  newSubjId: string;
  onSelectLessonSubject: (subjectId: string) => void;
  newLessonId: string;
  onSelectLesson: (lessonId: string) => void;
  newPartId: string;
  onSelectPart: (partId: string) => void;
  newSubjEndTime: string;
  onChangeSubjEndTime: (nextEnd: string) => void;
  newSubjStudied: boolean;
  setNewSubjStudied: (val: boolean) => void;
  newSubjConfidence: 'L' | 'M' | 'H' | '';
  setNewSubjConfidence: (val: 'L' | 'M' | 'H' | '') => void;
  videoLookupState: VideoLookupStatus;
  onRefreshVideoDuration: (lessonId: string, part: LessonPart) => void;
  onOpenCurriculumSubject: (subjectId: string) => void;
  getDurationMinutesFromRange: (startHHMM: string, endHHMM: string) => number | null;
  formatTimeRangeSummary: (startHHMM: string, durationMins: number) => string;
  onSubmit: (e: React.FormEvent) => void;
}

function formatReadableDateLabel(dateStr: string, today: string): string {
  const tomorrow = addDays(today, 1);
  if (dateStr === today) return 'Today';
  if (dateStr === tomorrow) return 'Tomorrow';
  const parsed = new Date(dateStr.replace(/-/g, '/'));
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

const AddTaskHeader: React.FC<{
  summaryText: string;
  onClose: () => void;
}> = ({ summaryText, onClose }) => {
  const { startDrag } = useSpringModalDrag();
  const { playUiSound, triggerHaptic } = useSakugaFeedback();
  const prefersReduced = useReducedMotion();

  return (
    <div
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        startDrag(e);
      }}
      className="flex-shrink-0 bg-[#FFFDF9] border-b border-[#E4E0D8] px-4 sm:px-6 pt-[max(0.75rem,env(safe-area-inset-top))] sm:pt-5 pb-3.5 touch-none sm:touch-auto select-none"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-sans text-[19px] sm:text-xl font-extrabold text-[#181715] tracking-tight m-0">
            Schedule Block
          </h3>
          <p className="text-xs font-sans font-medium text-[#78716C] tabular-nums mt-0.5 mb-0 truncate">
            {summaryText}
          </p>
        </div>
        <motion.button
          type="button"
          whileTap={prefersReduced ? undefined : { scale: 0.96 }}
          transition={IOS_TAP_SPRING}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => {
            playUiSound('tap');
            triggerHaptic('light');
            onClose();
          }}
          className="w-11 h-11 -mr-2 -mt-1.5 rounded-full flex items-center justify-center text-[#57534E] hover:text-[#181715] hover:bg-[#EDEAE2] cursor-pointer flex-shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#181715]/30"
          aria-label="Close"
        >
          <X size={20} strokeWidth={2.2} />
        </motion.button>
      </div>
    </div>
  );
};

export const AddTaskComposer: React.FC<AddTaskComposerProps> = ({
  isOpen,
  onClose,
  today,
  targetDate,
  onChangeTargetDate,
  addMode,
  onChangeAddMode,
  subjects,
  lessons,
  newTaskTitle,
  setNewTaskTitle,
  newTaskDetail,
  setNewTaskDetail,
  newTaskSubjectId,
  setNewTaskSubjectId,
  newTaskCategory,
  setNewTaskCategory,
  newRepeatCategory,
  setNewRepeatCategory,
  newRepeatDays,
  setNewRepeatDays,
  newRepeatStartDate,
  setNewRepeatStartDate,
  newTaskStartTime,
  onChangeStartTime,
  newTaskEndTime,
  onChangeTaskEndTime,
  onApplyDurationPreset,
  newSubjId,
  onSelectLessonSubject,
  newLessonId,
  onSelectLesson,
  newPartId,
  onSelectPart,
  newSubjEndTime,
  onChangeSubjEndTime,
  newSubjStudied,
  setNewSubjStudied,
  newSubjConfidence,
  setNewSubjConfidence,
  videoLookupState,
  onRefreshVideoDuration,
  onOpenCurriculumSubject,
  getDurationMinutesFromRange,
  formatTimeRangeSummary,
  onSubmit,
}) => {
  const { playUiSound, triggerHaptic } = useSakugaFeedback();
  const prefersReduced = useReducedMotion();
  const tomorrow = addDays(today, 1);

  const activeEndTime = addMode === 'subject' ? newSubjEndTime : newTaskEndTime;
  const activeDurationMins = getDurationMinutesFromRange(newTaskStartTime, activeEndTime);
  const timeRangeLabel =
    activeDurationMins !== null
      ? formatTimeRangeSummary(newTaskStartTime, activeDurationMins)
      : null;

  const isBreakSelected = addMode === 'task' && newTaskCategory === 'Break';
  const activeSubjectId =
    addMode === 'subject' ? newSubjId : isBreakSelected ? '' : newTaskSubjectId;
  const activeSubjectObj = subjects.find((s) => s.id === activeSubjectId);
  const activeCategoryLabel =
    addMode === 'task' ? newTaskCategory : addMode === 'repeating' ? newRepeatCategory : 'Lesson';

  const summaryParts: string[] = [];
  if (isBreakSelected) {
    summaryParts.push('Break');
  } else if (activeSubjectObj) {
    summaryParts.push(activeSubjectObj.name);
  } else if (addMode !== 'subject') {
    summaryParts.push('General');
  }

  if (addMode === 'repeating') {
    summaryParts.push(
      newRepeatDays.length > 0 ? `Weekly (${formatWeekdaysShort(newRepeatDays)})` : 'Weekly'
    );
  } else {
    summaryParts.push(formatReadableDateLabel(targetDate, today));
  }

  if (timeRangeLabel) {
    summaryParts.push(timeRangeLabel);
  }
  if (activeDurationMins !== null) {
    summaryParts.push(formatMinutesAsDuration(activeDurationMins));
  }

  const suggestedQuickTitle = (() => {
    if (isBreakSelected) return 'Break';
    const subjName = activeSubjectObj?.name;
    const cat = addMode === 'repeating' ? newRepeatCategory : newTaskCategory;
    if (subjName && cat) return `${subjName} ${cat}`;
    if (subjName) return subjName;
    if (cat && cat !== 'Study Block') return cat;
    return '';
  })();

  const subjLessons = newSubjId ? lessons.filter((l) => l.subjectId === newSubjId) : [];
  const selectedLessonObj = lessons.find((l) => l.id === newLessonId);
  const lessonParts = selectedLessonObj?.parts || [];
  const selectedPartObj = lessonParts.find((p) => p.id === newPartId);
  const unwatchedCount = lessonParts.filter((p) => !p.watched).length;
  const showLookupStatus =
    Boolean(selectedPartObj?.videoLink) &&
    videoLookupState.status !== 'idle' &&
    videoLookupState.partId === selectedPartObj?.id;

  const isSubmitDisabled =
    addMode === 'task'
      ? !newTaskTitle.trim() || activeDurationMins === null
      : addMode === 'repeating'
      ? !newTaskTitle.trim() || newRepeatDays.length === 0 || activeDurationMins === null
      : activeDurationMins === null ||
        !newSubjId ||
        !newLessonId ||
        !newPartId ||
        subjLessons.length === 0 ||
        lessonParts.length === 0;

  const submitLabel =
    addMode === 'repeating'
      ? 'Add Repeating Class'
      : addMode === 'subject'
      ? 'Add Lesson Block'
      : 'Add Task';

  return (
    <SpringModal
      isOpen={isOpen}
      onClose={onClose}
      dragDismissMode="header"
      backdropClassName="fixed inset-0 z-[999] flex items-stretch sm:items-center justify-center p-0 sm:p-5 bg-[#181715]/45 sm:backdrop-blur-xs"
      panelClassName="w-full h-[100dvh] sm:h-auto sm:max-h-[90dvh] sm:max-w-2xl bg-[#F6F4EF] sm:bg-[#FFFDF9] sm:rounded-3xl sm:border sm:border-[#E4E0D8] sm:shadow-2xl flex flex-col overflow-hidden"
    >
      {/* Sticky Top Header (drag handle for dismissing full-screen sheet) */}
      <AddTaskHeader summaryText={summaryParts.join(' · ')} onClose={onClose} />

      {/* Form Wrapper: Scrollable Tap-First Body + Sticky Thumb-Zone Footer */}
      <form onSubmit={onSubmit} className="flex-1 min-h-0 flex flex-col">
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 space-y-5">
          {/* 1. Entry Type */}
          <section aria-label="Entry type">
            <AppSegmentedControl
              label="Entry type"
              value={addMode}
              onChange={onChangeAddMode}
              options={[
                { id: 'task', label: 'Task' },
                { id: 'subject', label: 'Lesson' },
                { id: 'repeating', label: 'Repeating' },
              ]}
              fullWidth
            />
          </section>

          {/* 2. Date or Weekly Repeat Days (Tap-first, no keyboard) */}
          {addMode === 'repeating' ? (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[13px] font-sans font-semibold text-[#57534E]">
                  Repeats every week
                </label>
                <span className="text-xs font-sans font-semibold text-[#181715] tabular-nums">
                  {newRepeatDays.length > 0 ? formatWeekdaysShort(newRepeatDays) : 'Select days'}
                </span>
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {WEEKDAY_OPTIONS.map((day) => {
                  const selected = newRepeatDays.includes(day.value);
                  return (
                    <motion.button
                      key={day.value}
                      type="button"
                      aria-pressed={selected}
                      aria-label={day.label}
                      whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                      transition={IOS_TAP_SPRING}
                      onClick={() => {
                        playUiSound('tap');
                        triggerHaptic('light');
                        setNewRepeatDays((prev) =>
                          prev.includes(day.value)
                            ? prev.filter((d) => d !== day.value)
                            : [...prev, day.value]
                        );
                      }}
                      className={`min-h-[44px] rounded-xl text-xs font-sans font-bold transition-colors cursor-pointer border focus:outline-none focus-visible:ring-2 focus-visible:ring-[#181715]/30 ${
                        selected
                          ? 'bg-[#181715] border-[#181715] text-[#FFFDF9] shadow-[0_1px_2px_rgba(24,23,21,0.12)]'
                          : 'bg-[#FFFDF9] border-[#E4E0D8] text-[#57534E] hover:border-[#181715]/40 hover:text-[#181715]'
                      }`}
                    >
                      {day.short}
                    </motion.button>
                  );
                })}
              </div>
              {newRepeatDays.length === 0 && (
                <p className="text-xs font-sans font-semibold text-[#DC2626] m-0">
                  Pick at least one weekday
                </p>
              )}

              <div className="flex items-center justify-between gap-3 bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl px-3.5 py-2.5">
                <span className="inline-flex items-center gap-2 text-[13px] font-sans font-semibold text-[#57534E]">
                  <CalendarIcon size={15} className="text-[#78716C]" aria-hidden="true" />
                  <span>Starts on</span>
                </span>
                <input
                  type="date"
                  required
                  aria-label="Starts on"
                  value={newRepeatStartDate}
                  onChange={(e) => setNewRepeatStartDate(e.target.value)}
                  className="bg-[#F6F4EF] border border-[#E4E0D8] rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold tabular-nums focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none text-[#181715] min-h-[40px]"
                />
              </div>
            </section>
          ) : (
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[13px] font-sans font-semibold text-[#57534E]">
                  When
                </label>
                <span className="text-xs font-sans font-medium text-[#78716C] tabular-nums">
                  {formatReadableDateLabel(targetDate, today)}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <motion.button
                  type="button"
                  aria-pressed={targetDate === today}
                  whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                  transition={IOS_TAP_SPRING}
                  onClick={() => {
                    playUiSound('tap');
                    triggerHaptic('light');
                    onChangeTargetDate(today);
                  }}
                  className={`min-h-[44px] px-3 rounded-xl border text-[13px] font-sans font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#181715]/30 ${
                    targetDate === today
                      ? 'bg-[#181715] border-[#181715] text-[#FFFDF9]'
                      : 'bg-[#FFFDF9] border-[#E4E0D8] text-[#181715] hover:border-[#C8C3B8]'
                  }`}
                >
                  <span>Today</span>
                </motion.button>
                <motion.button
                  type="button"
                  aria-pressed={targetDate === tomorrow}
                  whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                  transition={IOS_TAP_SPRING}
                  onClick={() => {
                    playUiSound('tap');
                    triggerHaptic('light');
                    onChangeTargetDate(tomorrow);
                  }}
                  className={`min-h-[44px] px-3 rounded-xl border text-[13px] font-sans font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#181715]/30 ${
                    targetDate === tomorrow
                      ? 'bg-[#181715] border-[#181715] text-[#FFFDF9]'
                      : 'bg-[#FFFDF9] border-[#E4E0D8] text-[#181715] hover:border-[#C8C3B8]'
                  }`}
                >
                  <span>Tomorrow</span>
                </motion.button>
                <div className="col-span-2 sm:col-span-1 relative">
                  <input
                    type="date"
                    aria-label="Pick a date"
                    value={targetDate}
                    onChange={(e) => {
                      if (e.target.value) onChangeTargetDate(e.target.value);
                    }}
                    className={`w-full min-h-[44px] rounded-xl px-3 py-2 text-[13px] font-sans font-semibold tabular-nums border transition-colors focus:outline-none ${
                      targetDate !== today && targetDate !== tomorrow
                        ? 'bg-[#181715] border-[#181715] text-[#FFFDF9] [color-scheme:dark]'
                        : 'bg-[#FFFDF9] border-[#E4E0D8] text-[#57534E] focus:border-[#181715]'
                    }`}
                  />
                </div>
              </div>
            </section>
          )}

          {/* 3. Subject Tap Grid */}
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[13px] font-sans font-semibold text-[#57534E]">
                Subject
              </label>
              {isBreakSelected && (
                <span className="text-xs font-sans text-[#78716C]">Not needed for Break</span>
              )}
            </div>

            {addMode === 'subject' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {subjects.map((subj) => {
                  const isSelected = newSubjId === subj.id;
                  const dotColor = getSubjectColorById(subj.id, subjects);
                  return (
                    <motion.button
                      key={subj.id}
                      type="button"
                      aria-pressed={isSelected}
                      whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                      transition={IOS_TAP_SPRING}
                      onClick={() => {
                        playUiSound('tap');
                        triggerHaptic('light');
                        onSelectLessonSubject(subj.id);
                      }}
                      className={`min-h-[44px] px-3 py-2 rounded-xl border text-left text-[13px] font-sans font-semibold flex items-center gap-2 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#181715]/30 ${
                        isSelected
                          ? 'bg-[#181715] border-[#181715] text-[#FFFDF9] shadow-[0_1px_2px_rgba(24,23,21,0.12)]'
                          : 'bg-[#FFFDF9] border-[#E4E0D8] text-[#181715] hover:border-[#C8C3B8]'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                        style={{ backgroundColor: dotColor }}
                        aria-hidden="true"
                      />
                      <span className="truncate flex-1">{subj.name}</span>
                      {isSelected && <Check size={14} strokeWidth={2.6} className="flex-shrink-0" />}
                    </motion.button>
                  );
                })}
              </div>
            ) : (
              <div
                className={`grid grid-cols-2 sm:grid-cols-3 gap-2 transition-opacity ${
                  isBreakSelected ? 'opacity-45 pointer-events-none' : ''
                }`}
              >
                <motion.button
                  type="button"
                  disabled={isBreakSelected}
                  aria-pressed={!isBreakSelected && newTaskSubjectId === ''}
                  whileTap={prefersReduced || isBreakSelected ? undefined : { scale: 0.96 }}
                  transition={IOS_TAP_SPRING}
                  onClick={() => {
                    playUiSound('tap');
                    triggerHaptic('light');
                    setNewTaskSubjectId('');
                  }}
                  className={`min-h-[44px] px-3 py-2 rounded-xl border text-left text-[13px] font-sans font-semibold flex items-center gap-2 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#181715]/30 ${
                    !isBreakSelected && newTaskSubjectId === ''
                      ? 'bg-[#181715] border-[#181715] text-[#FFFDF9] shadow-[0_1px_2px_rgba(24,23,21,0.12)]'
                      : 'bg-[#FFFDF9] border-[#E4E0D8] text-[#181715] hover:border-[#C8C3B8]'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full bg-[#A8A29E] flex-shrink-0"
                    aria-hidden="true"
                  />
                  <span className="truncate flex-1">General</span>
                  {!isBreakSelected && newTaskSubjectId === '' && (
                    <Check size={14} strokeWidth={2.6} className="flex-shrink-0" />
                  )}
                </motion.button>

                {subjects.map((subj) => {
                  const isSelected = !isBreakSelected && newTaskSubjectId === subj.id;
                  const dotColor = getSubjectColorById(subj.id, subjects);
                  return (
                    <motion.button
                      key={subj.id}
                      type="button"
                      disabled={isBreakSelected}
                      aria-pressed={isSelected}
                      whileTap={prefersReduced || isBreakSelected ? undefined : { scale: 0.96 }}
                      transition={IOS_TAP_SPRING}
                      onClick={() => {
                        playUiSound('tap');
                        triggerHaptic('light');
                        setNewTaskSubjectId(subj.id);
                      }}
                      className={`min-h-[44px] px-3 py-2 rounded-xl border text-left text-[13px] font-sans font-semibold flex items-center gap-2 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#181715]/30 ${
                        isSelected
                          ? 'bg-[#181715] border-[#181715] text-[#FFFDF9] shadow-[0_1px_2px_rgba(24,23,21,0.12)]'
                          : 'bg-[#FFFDF9] border-[#E4E0D8] text-[#181715] hover:border-[#C8C3B8]'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                        style={{ backgroundColor: dotColor }}
                        aria-hidden="true"
                      />
                      <span className="truncate flex-1">{subj.name}</span>
                      {isSelected && <Check size={14} strokeWidth={2.6} className="flex-shrink-0" />}
                    </motion.button>
                  );
                })}
              </div>
            )}
          </section>

          {/* 4. Category Quick-Tap Grid (Task & Repeating) OR Lesson & Part Picker */}
          {addMode !== 'subject' ? (
            <section className="space-y-2">
              <label className="block text-[13px] font-sans font-semibold text-[#57534E]">
                Category
              </label>
              <div className="flex flex-wrap gap-2">
                {(addMode === 'repeating' ? REPEATING_CATEGORIES : TASK_CATEGORIES).map((cat) => {
                  const currentCat = addMode === 'repeating' ? newRepeatCategory : newTaskCategory;
                  const isSelected = currentCat === cat;
                  return (
                    <motion.button
                      key={cat}
                      type="button"
                      aria-pressed={isSelected}
                      whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                      transition={IOS_TAP_SPRING}
                      onClick={() => {
                        playUiSound('tap');
                        triggerHaptic('light');
                        if (addMode === 'repeating') {
                          setNewRepeatCategory(cat);
                        } else {
                          setNewTaskCategory(cat);
                          if (cat === 'Break') {
                            setNewTaskSubjectId('');
                            if (!newTaskTitle.trim()) {
                              setNewTaskTitle('Break');
                            }
                            onApplyDurationPreset(15);
                          }
                        }
                      }}
                      className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-[13px] font-sans font-semibold transition-colors cursor-pointer whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#181715]/30 ${
                        isSelected
                          ? 'bg-[#181715] border-[#181715] text-[#FFFDF9] shadow-[0_1px_2px_rgba(24,23,21,0.12)]'
                          : 'bg-[#FFFDF9] border-[#E4E0D8] text-[#181715] hover:border-[#C8C3B8]'
                      }`}
                    >
                      {cat}
                    </motion.button>
                  );
                })}
              </div>
            </section>
          ) : (
            newSubjId && (
              <section className="space-y-3">
                {subjLessons.length === 0 ? (
                  <div className="p-3.5 bg-[#FFFBEB] border border-[#FDE68A] rounded-2xl text-xs text-[#92400E] space-y-2">
                    <div className="flex items-center gap-1.5 font-bold">
                      <AlertCircle size={15} className="text-[#D97706] flex-shrink-0" />
                      <span>No lessons in this subject yet</span>
                    </div>
                    <p className="text-xs leading-relaxed m-0 text-[#B45309]">
                      Add lessons and parts in the Curriculum tab first before scheduling them.
                    </p>
                    <button
                      type="button"
                      onClick={() => onOpenCurriculumSubject(newSubjId)}
                      className="inline-flex items-center gap-1 min-h-[36px] text-xs font-bold text-[#92400E] underline hover:text-[#78350F] cursor-pointer"
                    >
                      <span>Open Curriculum tab to add lessons →</span>
                    </button>
                  </div>
                ) : (
                  <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl p-3.5 space-y-3">
                    <div>
                      <label className="block text-[13px] font-sans font-semibold text-[#57534E] mb-1.5">
                        Lesson
                      </label>
                      <select
                        required
                        value={newLessonId}
                        onChange={(e) => onSelectLesson(e.target.value)}
                        className="w-full min-h-[44px] bg-[#F6F4EF] border border-[#E4E0D8] rounded-xl px-3 py-2.5 text-sm font-medium focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none text-[#181715]"
                      >
                        <option value="">-- Choose Lesson --</option>
                        {subjLessons.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name} {l.done ? '✓ (Completed)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    {newLessonId &&
                      (lessonParts.length === 0 ? (
                        <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-xl text-xs text-[#92400E] space-y-2">
                          <div className="flex items-center gap-1.5 font-bold">
                            <AlertCircle size={15} className="text-[#D97706] flex-shrink-0" />
                            <span>No parts in this lesson yet</span>
                          </div>
                          <p className="text-xs leading-relaxed m-0 text-[#B45309]">
                            Add parts (e.g. Day 01, Day 02) to this lesson in the Curriculum tab first.
                          </p>
                          <button
                            type="button"
                            onClick={() => onOpenCurriculumSubject(newSubjId)}
                            className="inline-flex items-center gap-1 min-h-[36px] text-xs font-bold text-[#92400E] underline hover:text-[#78350F] cursor-pointer"
                          >
                            <span>Open Curriculum tab to add parts →</span>
                          </button>
                        </div>
                      ) : (
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <label className="block text-[13px] font-sans font-semibold text-[#57534E]">
                              Specific Part
                            </label>
                            <span className="text-xs font-sans font-medium text-[#78716C] tabular-nums">
                              {unwatchedCount} unwatched
                            </span>
                          </div>
                          <select
                            required
                            value={newPartId}
                            onChange={(e) => onSelectPart(e.target.value)}
                            className="w-full min-h-[44px] bg-[#F6F4EF] border border-[#E4E0D8] rounded-xl px-3 py-2.5 text-sm font-medium focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none text-[#181715]"
                          >
                            <option value="">-- Choose Part --</option>
                            {lessonParts.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} {p.watched ? '✓ (Watched)' : '(Unwatched)'}
                              </option>
                            ))}
                          </select>

                          {showLookupStatus && selectedPartObj && (
                            <div className="mt-2 flex items-center justify-between gap-2 text-xs font-sans text-[#57534E] min-h-[28px]">
                              {videoLookupState.status === 'loading' ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <Loader2 size={13} className="animate-spin text-[#181715]" />
                                  <span>Checking YouTube video length...</span>
                                </span>
                              ) : videoLookupState.status === 'ready' ? (
                                <span className="text-[#2B634B] font-semibold tabular-nums">
                                  YouTube length · {formatMinutesAsDuration(videoLookupState.minutes)}
                                </span>
                              ) : videoLookupState.status === 'live' ? (
                                <span>Live stream · set End Time manually</span>
                              ) : videoLookupState.status === 'non-youtube' ? (
                                <span>Non-YouTube link · set End Time manually</span>
                              ) : (
                                <span>YouTube length unavailable · set End Time manually</span>
                              )}

                              {videoLookupState.status !== 'loading' &&
                                videoLookupState.status !== 'non-youtube' && (
                                  <button
                                    type="button"
                                    onClick={() => onRefreshVideoDuration(newLessonId, selectedPartObj)}
                                    className="inline-flex items-center gap-1 min-h-[36px] px-2.5 -mr-1 rounded-lg text-xs font-semibold text-[#57534E] hover:text-[#181715] hover:bg-[#EDEAE2] transition-colors cursor-pointer whitespace-nowrap flex-shrink-0"
                                  >
                                    <RotateCcw size={12} />
                                    <span>Refresh</span>
                                  </button>
                                )}
                            </div>
                          )}
                        </div>
                      ))}
                  </div>
                )}
              </section>
            )
          )}

          {/* 5. Quick Duration Presets + Start / End Time */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[13px] font-sans font-semibold text-[#57534E]">
                Time & Duration
              </label>
              {activeDurationMins !== null ? (
                <span className="text-xs font-sans font-semibold text-[#181715] tabular-nums">
                  {formatMinutesAsDuration(activeDurationMins)}
                </span>
              ) : (
                <span className="text-xs font-sans font-semibold text-[#DC2626]">
                  End must be after start
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {DURATION_PRESETS.map((preset) => {
                const isActive = activeDurationMins === preset.minutes;
                return (
                  <motion.button
                    key={preset.minutes}
                    type="button"
                    aria-pressed={isActive}
                    whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                    transition={IOS_TAP_SPRING}
                    onClick={() => {
                      playUiSound('snap');
                      triggerHaptic('light');
                      onApplyDurationPreset(preset.minutes);
                    }}
                    className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-sans font-semibold tabular-nums transition-colors cursor-pointer whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#181715]/30 ${
                      isActive
                        ? 'bg-[#181715] border-[#181715] text-[#FFFDF9]'
                        : 'bg-[#FFFDF9] border-[#E4E0D8] text-[#57534E] hover:border-[#C8C3B8] hover:text-[#181715]'
                    }`}
                  >
                    {preset.label}
                  </motion.button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl px-3 py-2">
                <label className="block text-[11px] font-sans font-medium text-[#78716C] mb-1">
                  Starts
                </label>
                <input
                  type="time"
                  required
                  aria-label="Start Time"
                  value={newTaskStartTime}
                  onChange={(e) => onChangeStartTime(e.target.value)}
                  className="w-full bg-transparent text-sm font-semibold tabular-nums focus:outline-none text-[#181715] min-h-[36px]"
                />
              </div>

              <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl px-3 py-2">
                <label className="block text-[11px] font-sans font-medium text-[#78716C] mb-1">
                  Ends
                </label>
                <input
                  type="time"
                  required
                  aria-label="End Time"
                  value={activeEndTime}
                  onChange={(e) => {
                    if (addMode === 'subject') {
                      onChangeSubjEndTime(e.target.value);
                    } else {
                      onChangeTaskEndTime(e.target.value);
                    }
                  }}
                  className="w-full bg-transparent text-sm font-semibold tabular-nums focus:outline-none text-[#181715] min-h-[36px]"
                />
              </div>
            </div>
          </section>

          {/* 6. Title & Optional Notes (Positioned AFTER tap-first presets; zero autoFocus) */}
          {addMode !== 'subject' ? (
            <section className="space-y-3 pt-1 border-t border-[#E4E0D8]/80">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="text-[13px] font-sans font-semibold text-[#57534E]">
                    {addMode === 'repeating' ? 'Class / Event Title' : 'Task Title'}
                  </label>
                  {!newTaskTitle.trim() && suggestedQuickTitle && (
                    <motion.button
                      type="button"
                      whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                      transition={IOS_TAP_SPRING}
                      onClick={() => {
                        playUiSound('tap');
                        triggerHaptic('light');
                        setNewTaskTitle(suggestedQuickTitle);
                      }}
                      className="inline-flex items-center gap-1 min-h-[28px] px-2 rounded-lg text-xs font-sans font-semibold text-[#181715] bg-[#EDEAE2] hover:bg-[#E4E0D8] transition-colors cursor-pointer max-w-[60%]"
                    >
                      <Plus size={12} strokeWidth={2.3} className="flex-shrink-0 text-[#57534E]" aria-hidden="true" />
                      <span className="truncate">Use &ldquo;{suggestedQuickTitle}&rdquo;</span>
                    </motion.button>
                  )}
                </div>
                <AppInput
                  label={addMode === 'repeating' ? 'Class / Event Title' : 'Task Title'}
                  value={newTaskTitle}
                  onChange={setNewTaskTitle}
                  placeholder={
                    addMode === 'repeating'
                      ? suggestedQuickTitle
                        ? `e.g. ${suggestedQuickTitle}`
                        : 'e.g. Chemistry Theory Class'
                      : suggestedQuickTitle
                      ? `e.g. ${suggestedQuickTitle}`
                      : 'e.g. Physics Past Paper 2021'
                  }
                  className="min-h-[46px]"
                />
              </div>

              <div>
                <label className="block text-[13px] font-sans font-semibold text-[#57534E] mb-1.5">
                  Details / Notes (Optional)
                </label>
                <AppInput
                  label="Details / Notes"
                  value={newTaskDetail}
                  onChange={setNewTaskDetail}
                  placeholder={
                    addMode === 'repeating'
                      ? 'e.g. Hall 2 or Zoom link'
                      : 'e.g. Structured Essay questions 1 to 4'
                  }
                  className="min-h-[46px]"
                />
              </div>
            </section>
          ) : (
            <section className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl p-3.5 space-y-3">
              <AppCheckbox
                checked={newSubjStudied}
                onChange={setNewSubjStudied}
                className="sk-compact"
              >
                Watched / Done
              </AppCheckbox>

              <div>
                <label className="block text-[13px] font-sans font-semibold text-[#57534E] mb-1.5">
                  Confidence
                </label>
                <AppRadioGroup
                  label="Confidence"
                  value={newSubjConfidence}
                  onChange={(val) => setNewSubjConfidence(val as 'L' | 'M' | 'H')}
                  options={[
                    { value: 'L', label: 'Low' },
                    { value: 'M', label: 'Medium' },
                    { value: 'H', label: 'High' },
                  ]}
                  className="sk-inline"
                />
              </div>
            </section>
          )}
        </div>

        {/* Sticky Thumb-Zone Footer */}
        <div className="flex-shrink-0 px-4 sm:px-6 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:pb-5 bg-[#FFFDF9]/95 backdrop-blur-md border-t border-[#E4E0D8]">
          <AppButton
            type="submit"
            disabled={isSubmitDisabled}
            className="sk-full sk-lg"
          >
            {submitLabel}
          </AppButton>
        </div>
      </form>
    </SpringModal>
  );
};
