import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useStore, CUSTOM_TARGETS_STORAGE_KEY } from '../store';
import { useNavigation } from '../navigation';
import { useSakugaFeedback } from '../sakugaFeedback';
import {
  AppButton,
  AppCheckbox,
  AppInput,
  AppRadioGroup,
  AppSegmentedControl,
  AppSwitch,
} from './ui/Controls';
import { motion, useReducedMotion } from 'motion/react';
import {
  SpringModal,
  SmoothAccordion,
  RollingNumber,
  StaggerItem,
  IOS_TAP_SPRING,
} from './ui/MotionPrimitives';
import { CrispPhotoBackdrop } from './ui/CrispPhotoBackdrop';
import { AddTaskComposer } from './AddTaskComposer';
import { DailyEntry, DailySubjectLog, HourBlock, LessonPart } from '../types';
import { todayStr, uid, addDays } from '../utils';
import {
  SoftColorPalette,
  getSoftSubjectPaletteById,
  getSoftCategoryPalette,
} from '../utils/colors';
import {
  parseDurationToMinutes,
  formatMinutesAsDuration,
  calculateStudyStreak,
} from '../utils/duration';
import { isYouTubeUrl, fetchYouTubeVideoDuration } from '../utils/youtube';
import {
  WEEKDAY_OPTIONS,
  REPEATING_CATEGORIES,
  getWeekdayFromDateStr,
  getMergedHourBlocksForDate,
  hasRecurringBlocksForDate,
  materializeRecurringBlock,
  formatWeekdaysShort,
} from '../utils/recurring';
import {
  Plus,
  Check,
  X,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Search,
  PenTool,
  AlertCircle,
  Pencil,
  Trash2,
  AlertTriangle,
  BookOpen,
  MoreHorizontal,
  ArrowRight,
  RotateCcw,
  Loader2,
  Clock,
  Coffee,
  Download,
  Upload,
  GripVertical,
  Atom,
  FlaskConical,
  Calculator,
  FileText,
  GraduationCap,
  Play,
  Volume2,
  VolumeX,
  SlidersHorizontal,
  Smartphone,
  Repeat,
} from 'lucide-react';

interface CalendarTabProps {
  onNavigateToRevisit?: () => void;
}

const GENERAL_CATEGORIES = ['Study Block', 'Class', 'Revision', 'Past Paper', 'Tuition', 'Notes', 'Break'] as const;

function isValidHttpUrl(raw?: string): boolean {
  if (!raw || !raw.trim()) return false;
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function parseStartTimeToMinutes(startTime?: string, legacyTime?: string): number | null {
  const raw = (startTime || legacyTime || '').trim();
  if (!raw) return null;

  // Match 24-hour "HH:MM"
  const match24 = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (match24) {
    const h = parseInt(match24[1], 10);
    const m = parseInt(match24[2], 10);
    if (!isNaN(h) && !isNaN(m) && h >= 0 && h < 24 && m >= 0 && m < 60) {
      return h * 60 + m;
    }
  }

  // Match 12-hour "H:MM AM/PM" or "H AM/PM"
  const match12 = raw.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i);
  if (match12) {
    let h = parseInt(match12[1], 10);
    const m = match12[2] ? parseInt(match12[2], 10) : 0;
    const period = match12[3].toUpperCase();
    if (!isNaN(h) && !isNaN(m) && h >= 1 && h <= 12 && m >= 0 && m < 60) {
      if (period === 'AM' && h === 12) h = 0;
      else if (period === 'PM' && h !== 12) h += 12;
      return h * 60 + m;
    }
  }

  return null;
}

function minutesToHHMM(totalMins: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMins)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatClockTime12h(totalMins: number): { clock: string; period: 'AM' | 'PM' } {
  const normalized = ((Math.round(totalMins) % 1440) + 1440) % 1440;
  const h24 = Math.floor(normalized / 60);
  const m = normalized % 60;
  const period: 'AM' | 'PM' = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return {
    clock: `${h12}:${String(m).padStart(2, '0')}`,
    period,
  };
}

function formatTimeRange12h(startMin: number, durationMins: number): string {
  const start = formatClockTime12h(startMin);
  const end = formatClockTime12h(startMin + durationMins);
  if (start.period === end.period) {
    return `${start.clock} – ${end.clock} ${end.period}`;
  }
  return `${start.clock} ${start.period} – ${end.clock} ${end.period}`;
}

function getDefaultStartTimeForDate(
  targetDate: string,
  todayDate: string,
  dayEntry?: DailyEntry
): string {
  let maxEndMinutes: number | null = null;

  if (dayEntry) {
    if (Array.isArray(dayEntry.hours)) {
      for (const h of dayEntry.hours) {
        const startMin = parseStartTimeToMinutes(h.startTime, h.time);
        if (startMin !== null) {
          const isBreak = h.category?.toLowerCase().trim() === 'break';
          const durMin = Math.max(1, parseDurationToMinutes(h.duration) || (isBreak ? 15 : 50));
          const endMin = startMin + durMin;
          if (maxEndMinutes === null || endMin > maxEndMinutes) {
            maxEndMinutes = endMin;
          }
        }
      }
    }

    if (Array.isArray(dayEntry.subjects)) {
      for (const s of dayEntry.subjects) {
        const startMin = parseStartTimeToMinutes(s.startTime);
        if (startMin !== null) {
          const durMin = Math.max(1, parseDurationToMinutes(s.duration) || 45);
          const endMin = startMin + durMin;
          if (maxEndMinutes === null || endMin > maxEndMinutes) {
            maxEndMinutes = endMin;
          }
        }
      }
    }
  }

  if (maxEndMinutes !== null) {
    return minutesToHHMM(Math.min(23 * 60 + 58, maxEndMinutes));
  }

  if (targetDate === todayDate) {
    const now = new Date();
    const nextHour = Math.min(22, Math.max(8, now.getHours() + 1));
    return `${String(nextHour).padStart(2, '0')}:00`;
  }
  return '09:00';
}

function shiftHHMM(hhmm: string, deltaMinutes: number): string {
  const base = parseStartTimeToMinutes(hhmm);
  if (base === null) return hhmm;
  return minutesToHHMM(Math.max(0, Math.min(23 * 60 + 59, base + deltaMinutes)));
}

function getDurationMinutesFromRange(startHHMM: string, endHHMM: string): number | null {
  const start = parseStartTimeToMinutes(startHHMM);
  const end = parseStartTimeToMinutes(endHHMM);
  if (start === null || end === null || end <= start) return null;
  return end - start;
}

function preserveDurationOnStartShift(
  nextStart: string,
  prevStart: string,
  prevEnd: string,
  fallbackMins: number
): string {
  const activeDelta = getDurationMinutesFromRange(prevStart, prevEnd) ?? fallbackMins;
  return shiftHHMM(nextStart, activeDelta);
}

interface AgendaTask {
  id: string;
  source: 'hour' | 'subject' | 'revisit';
  originalId: string;
  date: string;
  title: string;
  detail?: string;
  subjectLabel: string;
  category?: string;
  duration?: string;
  startTime?: string;
  startMinutes: number | null;
  durationMinutes: number;
  timeRangeLabel?: string;
  done: boolean;
  accentColor: string;
  softPalette: SoftColorPalette;
  subjectId?: string;
  lessonId?: string;
  partId?: string;
  isBreak?: boolean;
  videoLink?: string;
  recurringId?: string;
  isVirtualRecurring?: boolean;
}

function useLongPressTask(
  task: AgendaTask,
  onToggle: (task: AgendaTask, sourceEl?: HTMLElement | null) => void,
  onLongPress: (task: AgendaTask) => void
) {
  const { triggerHaptic } = useSakugaFeedback();
  const timerRef = React.useRef<number | null>(null);
  const isLongPressTriggered = React.useRef(false);
  const touchStartPos = React.useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const mouseStartPos = React.useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    touchStartPos.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    isLongPressTriggered.current = false;
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      isLongPressTriggered.current = true;
      triggerHaptic('longpress');
      onLongPress(task);
    }, 500);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (timerRef.current === null) return;
    const dx = e.touches[0].clientX - touchStartPos.current.x;
    const dy = e.touches[0].clientY - touchStartPos.current.y;
    if (Math.hypot(dx, dy) > 10) {
      clearTimer();
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    clearTimer();
    if (isLongPressTriggered.current && e.cancelable) {
      e.preventDefault();
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    mouseStartPos.current = { x: e.clientX, y: e.clientY };
    isLongPressTriggered.current = false;
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      isLongPressTriggered.current = true;
      onLongPress(task);
    }, 500);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (timerRef.current === null) return;
    const dx = e.clientX - mouseStartPos.current.x;
    const dy = e.clientY - mouseStartPos.current.y;
    if (Math.hypot(dx, dy) > 10) {
      clearTimer();
    }
  };

  const handleMouseUp = () => clearTimer();
  const handleMouseLeave = () => clearTimer();

  const handleClick = (e: React.MouseEvent<HTMLElement>) => {
    if (isLongPressTriggered.current) {
      isLongPressTriggered.current = false;
      return;
    }
    onToggle(task, e.currentTarget);
  };

  return {
    onClick: handleClick,
    onTouchStart: handleTouchStart,
    onTouchMove: handleTouchMove,
    onTouchEnd: handleTouchEnd,
    onTouchCancel: clearTimer,
    onMouseDown: handleMouseDown,
    onMouseMove: handleMouseMove,
    onMouseUp: handleMouseUp,
    onMouseLeave: handleMouseLeave,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      clearTimer();
      onLongPress(task);
    },
  };
}

interface AgendaTaskRowProps {
  task: AgendaTask;
  onToggle: (task: AgendaTask, sourceEl?: HTMLElement | null) => void;
  onLongPress: (task: AgendaTask) => void;
}

const AgendaTaskRow: React.FC<AgendaTaskRowProps> = ({
  task,
  onToggle,
  onLongPress,
}) => {
  const prefersReduced = useReducedMotion();
  const isBreak = !!task.isBreak;
  const interactionProps = useLongPressTask(
    task,
    isBreak ? onLongPress : onToggle,
    onLongPress
  );
  const isWatched = task.done;

  return (
    <motion.div
      {...interactionProps}
      whileTap={prefersReduced ? undefined : { scale: 0.96 }}
      transition={IOS_TAP_SPRING}
      title={isBreak ? 'Tap to edit or delete' : 'Tap to toggle · Hold or use menu to edit or delete'}
      className={`group px-4 sm:px-5 py-3 transition-colors cursor-pointer flex items-start gap-3 select-none ${
        isWatched ? 'bg-[#F6F4EF]/70 hover:bg-[#F6F4EF]' : 'bg-[#FFFDF9] hover:bg-[#F6F4EF]/55'
      }`}
    >
      {/* Left Status Control: Non-interactive coffee badge for Breaks, Sakuga checkbox otherwise */}
      {isBreak ? (
        <div
          className="w-8 h-8 mt-0.5 rounded-[10px] border flex items-center justify-center flex-shrink-0 transition-colors"
          style={{
            backgroundColor: isWatched ? '#F6F4EF' : task.softPalette.bg,
            borderColor: isWatched ? '#E4E0D8' : task.softPalette.border,
            color: isWatched ? '#9C968D' : task.softPalette.accent,
          }}
          aria-hidden="true"
        >
          <Coffee size={14} strokeWidth={1.9} />
        </div>
      ) : (
        <AppCheckbox
          checked={isWatched}
          onChange={() => onToggle(task)}
          ariaLabel={isWatched ? 'Mark incomplete' : 'Mark watched'}
          title={isWatched ? 'Done (click to unmark)' : 'Click to mark done'}
          className="sk-row -ml-1 -my-0.5 flex-shrink-0"
          stopPropagation
        />
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <h3
            className={`font-sans font-semibold text-sm leading-snug tracking-tight break-words m-0 ${
              isWatched ? 'line-through text-[#78716C]' : 'text-[#181715]'
            }`}
          >
            {task.title}
          </h3>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            {task.timeRangeLabel && (
              <span className="text-[11px] font-sans font-medium text-[#78716C] tabular-nums whitespace-nowrap hidden sm:inline">
                {task.timeRangeLabel}
              </span>
            )}
            <motion.button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onLongPress(task);
              }}
              whileTap={prefersReduced ? undefined : { scale: 0.96 }}
              transition={IOS_TAP_SPRING}
              aria-label={`Task options for ${task.title}`}
              title="Edit or delete"
              className="w-8 h-8 -mr-1.5 -my-1 rounded-lg flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] transition-colors cursor-pointer flex-shrink-0"
            >
              <MoreHorizontal size={16} />
            </motion.button>
          </div>
        </div>

        {task.detail && (
          <p className="text-xs font-sans text-[#57534E] leading-snug line-clamp-2 mt-0.5 mb-0 break-words">
            {task.detail}
          </p>
        )}

        {/* Unboxed Metadata: Subject · Time · Duration */}
        <div className="flex items-center gap-1.5 flex-wrap text-xs font-sans text-[#78716C] tabular-nums mt-1">
          <span
            className="inline-flex items-center gap-1.5 font-semibold"
            style={{ color: task.accentColor }}
          >
            <span
              className="w-2 h-2 rounded-[3px] flex-shrink-0"
              style={{ backgroundColor: task.accentColor }}
              aria-hidden="true"
            />
            <span>{task.subjectLabel}</span>
          </span>
          {task.timeRangeLabel && (
            <span className="sm:hidden inline-flex items-center gap-1.5">
              <span aria-hidden="true">·</span>
              <span>{task.timeRangeLabel}</span>
            </span>
          )}
          {task.duration && (
            <>
              <span aria-hidden="true">·</span>
              <span>{task.duration}</span>
            </>
          )}
          {task.recurringId && (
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
    </motion.div>
  );
};

function renderTaskSubjectIcon(task: AgendaTask, size = 15): React.ReactNode {
  if (task.category?.toLowerCase().includes('break')) return <Coffee size={size} strokeWidth={1.9} />;
  const hint = `${task.subjectLabel} ${task.category || ''}`.toLowerCase();
  if (hint.includes('break')) return <Coffee size={size} strokeWidth={1.9} />;
  if (hint.includes('phys')) return <Atom size={size} strokeWidth={1.9} />;
  if (hint.includes('chem')) return <FlaskConical size={size} strokeWidth={1.9} />;
  if (hint.includes('math') || hint.includes('combined')) return <Calculator size={size} strokeWidth={1.9} />;
  if (hint.includes('past paper')) return <FileText size={size} strokeWidth={1.9} />;
  if (hint.includes('tuition')) return <GraduationCap size={size} strokeWidth={1.9} />;
  if (hint.includes('revision') || task.source === 'revisit') return <RotateCcw size={size} strokeWidth={1.9} />;
  if (hint.includes('notes')) return <PenTool size={size} strokeWidth={1.9} />;
  return <BookOpen size={size} strokeWidth={1.9} />;
}

interface TimelineTaskCardProps {
  task: AgendaTask;
  topPx: number;
  heightPx: number;
  isExpanded?: boolean;
  isDragging?: boolean;
  isSwapTarget?: boolean;
  isSnapTarget?: boolean;
  previewShiftPx?: number;
  onToggle: (task: AgendaTask, sourceEl?: HTMLElement | null) => void;
  onToggleExpand?: (task: AgendaTask) => void;
  onOpenMenu: (task: AgendaTask) => void;
  onGripPointerDown: (e: React.PointerEvent, task: AgendaTask) => void;
}

const TimelineTaskCard: React.FC<TimelineTaskCardProps> = ({
  task,
  topPx,
  heightPx,
  isExpanded = false,
  isDragging = false,
  isSwapTarget = false,
  isSnapTarget = false,
  previewShiftPx = 0,
  onToggle,
  onToggleExpand,
  onOpenMenu,
  onGripPointerDown,
}) => {
  const prefersReduced = useReducedMotion();
  const { playUiSound, triggerHaptic } = useSakugaFeedback();
  const isWatched = task.done;

  const isBreak = !!task.isBreak;
  const safeVideoLink = isValidHttpUrl(task.videoLink) ? task.videoLink!.trim() : '';
  const showDoneControl = !isBreak;
  const expanded = isExpanded && !isDragging && !isBreak;
  const isCompact = !expanded && heightPx < 64;
  const isTall = expanded || heightPx >= 104;
  const showDetail = !expanded && task.source === 'hour' && !!task.detail && heightPx >= 122;

  const cardSurfaceStyle: React.CSSProperties = expanded
    ? {
        backgroundColor: '#E8E8E0',
        backgroundImage: 'none',
        borderColor: '#D2D2C7',
        boxShadow: '0 10px 24px -10px rgba(24,23,21,0.18), 0 2px 6px rgba(24,23,21,0.06)',
      }
    : isWatched
    ? {
        backgroundColor: '#FAF8F4',
        backgroundImage:
          'repeating-linear-gradient(-45deg, #F6F4EF, #F6F4EF 6px, #EDE9DF 6px, #EDE9DF 12px)',
        borderColor: isSnapTarget ? task.softPalette.accent : '#E4E0D8',
        boxShadow: isDragging
          ? '0 14px 28px -8px rgba(24,23,21,0.16), 0 4px 10px -2px rgba(24,23,21,0.08)'
          : isSnapTarget
          ? `0 0 0 1px ${task.softPalette.accent}40`
          : 'none',
      }
    : {
        backgroundColor: task.softPalette.bg,
        backgroundImage: `linear-gradient(135deg, ${task.softPalette.bg} 0%, #FFFDF9 140%)`,
        borderColor:
          isDragging || isSwapTarget || isSnapTarget
            ? task.softPalette.accent
            : task.softPalette.border,
        boxShadow: isDragging
          ? '0 14px 28px -8px rgba(24,23,21,0.16), 0 4px 10px -2px rgba(24,23,21,0.08)'
          : isSwapTarget || isSnapTarget
          ? `0 0 0 1px ${task.softPalette.accent}40, inset 0 1px 0 rgba(255,255,255,0.75)`
          : 'inset 0 1px 0 rgba(255,255,255,0.75), 0 1px 2px rgba(24,23,21,0.03)',
      };

  const handleCardActivate = () => {
    if (isDragging) return;
    if (!isBreak && onToggleExpand) {
      playUiSound('tap');
      triggerHaptic('light');
      onToggleExpand(task);
    } else {
      onOpenMenu(task);
    }
  };

  return (
    <motion.div
      role="button"
      tabIndex={0}
      aria-expanded={!isBreak && onToggleExpand ? expanded : undefined}
      onClick={handleCardActivate}
      onContextMenu={(e) => {
        e.preventDefault();
        onOpenMenu(task);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleCardActivate();
        }
      }}
      animate={{
        scale: isDragging ? 1.015 : 1,
        y: !isDragging && previewShiftPx !== 0 ? previewShiftPx : 0,
      }}
      whileTap={prefersReduced || isDragging ? undefined : { scale: 0.96 }}
      transition={prefersReduced ? { duration: 0 } : IOS_TAP_SPRING}
      title={isBreak ? 'Drag grip to reorder · Tap for options' : 'Drag grip to reorder · Tap to expand notes · Chevron for options'}
      style={{
        top: `${topPx}px`,
        ...(expanded
          ? { minHeight: `${heightPx}px`, height: 'auto' }
          : { height: `${heightPx}px` }),
        left: '0%',
        width: '100%',
        zIndex: isDragging ? 40 : expanded ? 35 : isSwapTarget || isSnapTarget ? 20 : 10,
        transition: 'box-shadow 150ms ease, background-color 150ms ease, border-color 150ms ease',
        ...cardSurfaceStyle,
      }}
      className={`absolute ${expanded ? 'rounded-2xl' : 'rounded-xl'} border px-2 sm:px-3 ${
        expanded
          ? 'py-3 items-start'
          : isCompact
          ? 'py-1 items-center'
          : isTall
          ? 'py-2.5 items-start'
          : 'py-2 items-start'
      } flex gap-1.5 sm:gap-2 cursor-pointer select-none overflow-visible hover:shadow-[0_2px_8px_rgba(24,23,21,0.05)]`}
    >
      {/* Drag Grip Handle (touch-none so mobile drags cleanly) */}
      <button
        type="button"
        onPointerDown={(e) => onGripPointerDown(e, task)}
        onClick={(e) => e.stopPropagation()}
        aria-label={`Drag to reorder ${task.title}`}
        title="Drag to reorder"
        className={`w-5 sm:w-6 ${
          isCompact ? 'h-9 -ml-1' : 'h-10 -ml-1 -mt-0.5'
        } flex items-center justify-center rounded-md text-[#A8A29E] hover:text-[#57534E] hover:bg-[#181715]/5 touch-none cursor-grab active:cursor-grabbing flex-shrink-0 transition-colors`}
      >
        <GripVertical size={14} />
      </button>

      {/* Soft Subject / Category Icon Emblem */}
      <div
        className={`${
          isCompact ? 'w-7 h-7 rounded-[9px]' : 'w-8 h-8 rounded-[10px] mt-0.5'
        } border flex items-center justify-center flex-shrink-0 transition-colors`}
        style={{
          backgroundColor: expanded ? '#DCDCD3' : isWatched ? '#F6F4EF' : '#FFFDF9',
          borderColor: expanded ? '#C9C9BE' : isWatched ? '#E4E0D8' : task.softPalette.border,
          color: expanded ? '#3F3E38' : isWatched ? '#9C968D' : task.softPalette.accent,
          boxShadow: isWatched || expanded ? 'none' : '0 1px 2px rgba(24,23,21,0.04)',
        }}
        aria-hidden="true"
      >
        {renderTaskSubjectIcon(task, isCompact ? 13 : 15)}
      </div>

      {/* Center Content: Compact 2-line for <=35m blocks, 3-line stack for >=45m blocks, inline notes well when expanded */}
      <div className={`flex-1 min-w-0 ${isCompact ? '' : 'pt-0.5'}`}>
        <h3
          className={`font-sans font-semibold ${
            isCompact ? 'text-[12.5px] sm:text-[13px] leading-tight truncate' : 'text-[13px] sm:text-[13.5px] leading-snug'
          } tracking-tight m-0 min-w-0 ${
            expanded
              ? 'break-words'
              : !isCompact && (isTall ? 'line-clamp-2 break-words' : 'truncate')
          } ${isWatched ? 'line-through text-[#78716C]' : 'text-[#181715]'}`}
        >
          {task.title}
        </h3>

        {isCompact ? (
          <div className="flex items-center gap-1 text-[10.5px] sm:text-[11px] font-sans leading-tight mt-0.5 min-w-0 truncate">
            <span
              className="font-semibold truncate"
              style={{ color: isWatched ? '#78716C' : task.softPalette.accent }}
            >
              {task.subjectLabel}
            </span>
            {task.duration && (
              <span className="text-[#78716C] tabular-nums whitespace-nowrap flex-shrink-0">
                · {task.duration}
              </span>
            )}
            {task.timeRangeLabel && (
              <span
                className={`tabular-nums whitespace-nowrap truncate ${
                  isWatched ? 'text-[#8C857D]' : 'text-[#6D675E]'
                }`}
              >
                · {task.timeRangeLabel}
              </span>
            )}
          </div>
        ) : (
          <>
            {/* Line 2: Subject Name + Duration */}
            <div className="flex items-center gap-1.5 text-[11px] sm:text-[11.5px] font-sans leading-tight mt-0.5 min-w-0">
              <span
                className="font-semibold truncate"
                style={{
                  color: expanded
                    ? '#4F4E46'
                    : isWatched
                    ? '#78716C'
                    : task.softPalette.accent,
                }}
              >
                {task.subjectLabel}
              </span>

              {task.duration && (
                <span className="text-[#6D6B62] tabular-nums whitespace-nowrap flex-shrink-0">
                  · {task.duration}
                </span>
              )}
              {task.recurringId && (
                <span className="text-[#6D6B62] inline-flex items-center gap-0.5 whitespace-nowrap flex-shrink-0">
                  <span aria-hidden="true">·</span>
                  <Repeat size={10} strokeWidth={2.2} aria-hidden="true" />
                  <span>Weekly</span>
                </span>
              )}
            </div>

            {/* Line 3: Time Range on its own line below (hidden inside header if shown inside expanded footer) */}
            {!expanded && task.timeRangeLabel && (
              <p
                className={`text-[11px] font-sans font-medium tabular-nums leading-tight ${
                  isTall ? 'mt-1.5' : 'mt-1'
                } m-0 ${isWatched ? 'text-[#8C857D]' : 'text-[#6D675E]'}`}
              >
                {task.timeRangeLabel}
              </p>
            )}

            {showDetail && (
              <p className="text-[11px] font-sans text-[#6D675E] leading-snug line-clamp-2 mt-1 m-0">
                {task.detail}
              </p>
            )}

            {/* Nested Editorial Inline Notes Well when expanded */}
            {expanded && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="mt-2.5 rounded-[10px] bg-[#DCDCD3]/85 px-2.5 py-2 text-[11.5px] font-sans text-[#3F3E38] leading-relaxed whitespace-pre-wrap break-words"
              >
                {task.detail && task.detail.trim() ? (
                  <p className="m-0">{task.detail.trim()}</p>
                ) : (
                  <p className="m-0 text-[#6D6B62]">No notes added for this block yet.</p>
                )}
                <div className="mt-2 pt-1.5 border-t border-[#C9C9BE]/80 flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-medium text-[#5E5C54] tabular-nums truncate">
                    {task.timeRangeLabel || task.duration || 'Scheduled block'}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      playUiSound('tap');
                      triggerHaptic('light');
                      onOpenMenu(task);
                    }}
                    className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#181715] hover:text-[#44403C] whitespace-nowrap cursor-pointer"
                  >
                    <span>Edit / Options</span>
                    <ChevronRight size={12} strokeWidth={2.3} />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Right Controls: Completion Sakuga Checkbox + direct options chevron */}
      <div
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className={`${
          isCompact
            ? safeVideoLink
              ? '-mr-1 -mt-0.5 self-start'
              : '-mr-1'
            : '-mr-1 -mt-0.5'
        } relative z-10 flex items-center gap-0.5 flex-shrink-0`}
      >
        {showDoneControl && (
          <AppCheckbox
            checked={isWatched}
            onChange={() => onToggle(task)}
            ariaLabel={isWatched ? 'Mark incomplete' : 'Mark done'}
            title={isWatched ? 'Done (click to unmark)' : 'Click to mark done'}
            className="sk-row"
            stopPropagation
          />
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenMenu(task);
          }}
          aria-label={`Options for ${task.title}`}
          title="Edit or delete"
          className="w-6 h-7 rounded-md flex items-center justify-center text-[#8C857D] hover:text-[#181715] hover:bg-[#181715]/5 transition-colors cursor-pointer"
        >
          <ChevronRight size={14} strokeWidth={2.1} />
        </button>
      </div>

      {/* Minimal one-line corner arc handle matching card corner radius to open linked Curriculum video */}
      {safeVideoLink && (
        <a
          href={safeVideoLink}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => {
            e.stopPropagation();
            playUiSound('tap');
            triggerHaptic('light');
          }}
          onPointerDown={(e) => e.stopPropagation()}
          aria-label={`Open video for ${task.title}`}
          title="Open video link"
          style={{
            color: isWatched ? '#9C968D' : task.softPalette.accent,
          }}
          className={`group/handle absolute bottom-0 right-0 z-10 flex items-end justify-end rounded-br-[11px] cursor-pointer ${
            isCompact ? 'w-7 h-[18px]' : 'w-9 h-7'
          }`}
        >
          <svg
            width={isCompact ? 16 : 18}
            height={isCompact ? 16 : 18}
            viewBox="0 0 18 18"
            fill="none"
            aria-hidden="true"
            className="opacity-70 group-hover/handle:opacity-100 group-active/handle:scale-95 transition-[transform,opacity] duration-150 origin-bottom-right"
          >
            <path
              d="M 14.5 7 A 7.5 7.5 0 0 1 7 14.5"
              stroke="currentColor"
              strokeWidth={1.85}
              strokeLinecap="round"
            />
          </svg>
        </a>
      )}
    </motion.div>
  );
};

interface DayTimelineViewProps {
  tasks: AgendaTask[];
  isViewingToday: boolean;
  nowMinutes: number;
  onToggle: (task: AgendaTask, sourceEl?: HTMLElement | null) => void;
  onOpenMenu: (task: AgendaTask) => void;
  onReorderTaskTime: (
    draggedTask: AgendaTask,
    newStartMinutes: number,
    swapWithTask?: AgendaTask | null
  ) => void;
}

const DayTimelineView: React.FC<DayTimelineViewProps> = ({
  tasks,
  isViewingToday,
  nowMinutes,
  onToggle,
  onOpenMenu,
  onReorderTaskTime,
}) => {
  const PX_PER_HOUR = 100;
  const PX_PER_MIN = PX_PER_HOUR / 60;
  const MIN_CARD_HEIGHT = 44;
  const MAX_CARD_HEIGHT = 114;
  const GAP_PX = 4;
  const TOP_PAD = 12;
  const MIN_HOUR_LABEL_GAP_PX = 28;
  const SNAP_THRESHOLD_PX = 12;

  const getTargetTaskHeightPx = (durationMinutes: number): number => {
    const safeDuration = Math.max(1, durationMinutes);
    if (safeDuration <= 60) {
      return Math.max(MIN_CARD_HEIGHT, Math.round(safeDuration * PX_PER_MIN - GAP_PX));
    }
    const base60Px = Math.round(60 * PX_PER_MIN - GAP_PX); // 96px
    const extraCapPx = MAX_CARD_HEIGHT - base60Px; // 18px
    const taperedExtra = Math.round(
      extraCapPx * (1 - Math.exp(-(safeDuration - 60) / 140))
    );
    return Math.min(MAX_CARD_HEIGHT, base60Px + taperedExtra);
  };

  const { emitDragTrailVfx, emitDragReleaseVfx, playUiSound, triggerHaptic } = useSakugaFeedback();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const justDraggedRef = useRef<boolean>(false);
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);

  const [dragState, setDragState] = useState<{
    taskId: string;
    originTopPx: number;
    originHeightPx: number;
    currentTopPx: number;
    targetMinutes: number;
    swapTaskId: string | null;
    snapTaskId: string | null;
    snapGuideTopPx: number | null;
  } | null>(null);

  const layout = useMemo(() => {
    const timed = tasks
      .filter((t) => t.startMinutes !== null)
      .sort((a, b) => {
        const diff = (a.startMinutes ?? 0) - (b.startMinutes ?? 0);
        if (diff !== 0) return diff;
        return b.durationMinutes - a.durationMinutes;
      });

    if (timed.length === 0) {
      const defaultStartHour = 8;
      const defaultEndHour = 18;
      const linearMinuteToY = (minute: number) =>
        TOP_PAD + ((minute - defaultStartHour * 60) / 60) * PX_PER_HOUR;
      const linearYToMinute = (y: number) =>
        defaultStartHour * 60 + ((y - TOP_PAD) / PX_PER_HOUR) * 60;

      return {
        startHour: defaultStartHour,
        endHour: defaultEndHour,
        railHeightPx: (defaultEndHour - defaultStartHour) * PX_PER_HOUR,
        totalHeightPx: (defaultEndHour - defaultStartHour) * PX_PER_HOUR + TOP_PAD * 2,
        placed: [] as {
          task: AgendaTask;
          topPx: number;
          heightPx: number;
        }[],
        minuteToY: linearMinuteToY,
        yToMinute: linearYToMinute,
      };
    }

    const earliestMin = Math.min(...timed.map((t) => t.startMinutes!));
    const latestEnd = Math.max(...timed.map((t) => t.startMinutes! + t.durationMinutes));

    let minHour = Math.floor(earliestMin / 60);
    let maxHour = Math.ceil(latestEnd / 60);

    if (isViewingToday) {
      const currentHour = Math.floor(nowMinutes / 60);
      minHour = Math.min(minHour, currentHour);
      maxHour = Math.max(maxHour, currentHour + 1);
    }

    // Ensure at least a 4-hour span for visual rhythm
    if (maxHour - minHour < 4) {
      const extra = 4 - (maxHour - minHour);
      const addBefore = Math.floor(extra / 2);
      const addAfter = extra - addBefore;
      minHour = Math.max(0, minHour - addBefore);
      maxHour = Math.min(24, maxHour + addAfter);
      if (maxHour - minHour < 4) {
        if (minHour === 0) maxHour = Math.min(24, 4);
        else minHour = Math.max(0, maxHour - 4);
      }
    }

    const startHour = Math.max(0, minHour);
    const endHour = Math.min(24, Math.max(startHour + 1, maxHour));
    const minBoundMin = startHour * 60;
    const maxBoundMin = endHour * 60;

    // Build piecewise time-to-Y anchors so <=60m blocks keep 100 px/hr and >60m blocks compress cleanly
    const boundarySet = new Set<number>();
    for (let h = startHour; h <= endHour; h++) {
      boundarySet.add(h * 60);
    }
    const taskSpans = timed.map((task) => {
      const s = task.startMinutes!;
      const e = s + task.durationMinutes;
      const targetSpanPx = getTargetTaskHeightPx(task.durationMinutes) + GAP_PX;
      const compressedRate =
        task.durationMinutes > 60 ? targetSpanPx / task.durationMinutes : PX_PER_MIN;
      return {
        start: s,
        end: e,
        isLong: task.durationMinutes > 60,
        rate: compressedRate,
      };
    });

    for (const span of taskSpans) {
      if (span.start > minBoundMin && span.start < maxBoundMin) boundarySet.add(span.start);
      if (span.end > minBoundMin && span.end < maxBoundMin) boundarySet.add(span.end);
    }

    const boundaries = Array.from(boundarySet).sort((a, b) => a - b);
    const anchors: { minute: number; y: number }[] = [{ minute: boundaries[0], y: TOP_PAD }];

    for (let i = 0; i < boundaries.length - 1; i++) {
      const segStart = boundaries[i];
      const segEnd = boundaries[i + 1];
      const covering = taskSpans.filter((sp) => sp.start <= segStart && sp.end >= segEnd);

      let segRate = PX_PER_MIN;
      if (covering.length > 0 && covering.every((sp) => sp.isLong)) {
        segRate = Math.max(...covering.map((sp) => sp.rate));
      }

      const prevY = anchors[anchors.length - 1].y;
      anchors.push({
        minute: segEnd,
        y: prevY + (segEnd - segStart) * segRate,
      });
    }

    const minuteToY = (minute: number): number => {
      if (anchors.length === 0) return TOP_PAD;
      if (minute <= anchors[0].minute) {
        return anchors[0].y - (anchors[0].minute - minute) * PX_PER_MIN;
      }
      const last = anchors[anchors.length - 1];
      if (minute >= last.minute) {
        return last.y + (minute - last.minute) * PX_PER_MIN;
      }
      for (let i = 0; i < anchors.length - 1; i++) {
        const a = anchors[i];
        const b = anchors[i + 1];
        if (minute >= a.minute && minute <= b.minute) {
          const span = b.minute - a.minute;
          if (span <= 0) return a.y;
          const ratio = (minute - a.minute) / span;
          return a.y + ratio * (b.y - a.y);
        }
      }
      return last.y;
    };

    const yToMinute = (y: number): number => {
      if (anchors.length === 0) return minBoundMin;
      if (y <= anchors[0].y) {
        return anchors[0].minute - (anchors[0].y - y) / PX_PER_MIN;
      }
      const last = anchors[anchors.length - 1];
      if (y >= last.y) {
        return last.minute + (y - last.y) / PX_PER_MIN;
      }
      for (let i = 0; i < anchors.length - 1; i++) {
        const a = anchors[i];
        const b = anchors[i + 1];
        if (y >= a.y && y <= b.y) {
          const dy = b.y - a.y;
          if (dy <= 0) return a.minute;
          const ratio = (y - a.y) / dy;
          return a.minute + ratio * (b.minute - a.minute);
        }
      }
      return last.minute;
    };

    // Always keep cards full width in one clean sequential stack
    let prevBottomPx = -Infinity;
    const placed: {
      task: AgendaTask;
      topPx: number;
      heightPx: number;
    }[] = [];

    for (const task of timed) {
      const startMin = task.startMinutes!;
      const endMin = startMin + task.durationMinutes;
      const idealTop = minuteToY(startMin) + 2;
      const topPx =
        prevBottomPx === -Infinity ? idealTop : Math.max(idealTop, prevBottomPx + GAP_PX);
      const naturalSpan = minuteToY(endMin) - minuteToY(startMin) - GAP_PX;
      const heightPx = Math.max(
        MIN_CARD_HEIGHT,
        Math.min(MAX_CARD_HEIGHT, Math.round(naturalSpan))
      );
      prevBottomPx = topPx + heightPx;
      placed.push({ task, topPx, heightPx });
    }

    const railEndY = minuteToY(endHour * 60);
    const maxBottomPx = placed.reduce((max, item) => Math.max(max, item.topPx + item.heightPx), 0);
    const railHeightPx = Math.max(0, Math.round(Math.max(railEndY - TOP_PAD, maxBottomPx - TOP_PAD)));
    const totalHeightPx = Math.max(railEndY + TOP_PAD, maxBottomPx + TOP_PAD);

    return {
      startHour,
      endHour,
      railHeightPx,
      totalHeightPx,
      placed,
      minuteToY,
      yToMinute,
    };
  }, [tasks, isViewingToday, nowMinutes, PX_PER_MIN]);

  const handleGripPointerDown = (e: React.PointerEvent, task: AgendaTask) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const containerEl = containerRef.current;
    if (!containerEl) return;

    const placedItem = layout.placed.find((p) => p.task.id === task.id);
    if (!placedItem) return;

    e.preventDefault();
    e.stopPropagation();

    const rect = containerEl.getBoundingClientRect();
    const pointerOffsetY = e.clientY - rect.top - placedItem.topPx;
    const minTop = TOP_PAD;
    const lastPlacedBottomPx = layout.placed.reduce(
      (max, p) => Math.max(max, p.topPx + p.heightPx),
      TOP_PAD
    );
    const maxTop = Math.max(
      TOP_PAD,
      layout.totalHeightPx - placedItem.heightPx - TOP_PAD,
      lastPlacedBottomPx + GAP_PX + SNAP_THRESHOLD_PX
    );
    const minMinutes = Math.max(0, layout.startHour * 60);
    const maxMinutes = Math.min(23 * 60 + 45, layout.endHour * 60 - 15);

    const initialMinutes = task.startMinutes ?? minMinutes;
    setDragState({
      taskId: task.id,
      originTopPx: placedItem.topPx,
      originHeightPx: placedItem.heightPx,
      currentTopPx: placedItem.topPx,
      targetMinutes: initialMinutes,
      swapTaskId: null,
      snapTaskId: null,
      snapGuideTopPx: null,
    });

    let latestState = {
      targetMinutes: initialMinutes,
      swapTaskId: null as string | null,
      snapTaskId: null as string | null,
      displayTopPx: placedItem.topPx,
      moved: false,
    };
    let lastDragPuffAt = 0;
    let lastDragTop = placedItem.topPx;
    let prevSnapKey: string | null = null;

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const currentRect = containerEl.getBoundingClientRect();
      const rawTop = moveEvent.clientY - currentRect.top - pointerOffsetY;
      const clampedTop = Math.max(minTop, Math.min(maxTop, rawTop));
      if (Math.abs(clampedTop - placedItem.topPx) > 4) {
        latestState.moved = true;
      }

      const dragCenterY = clampedTop + placedItem.heightPx / 2;

      // 1. Interior swap candidate (middle band of another card)
      const hoveredSwapItem = layout.placed.find((p) => {
        if (p.task.id === task.id || p.task.startMinutes === null) return false;
        const swapInset = Math.min(24, Math.max(8, p.heightPx * 0.24));
        return dragCenterY >= p.topPx + swapInset && dragCenterY <= p.topPx + p.heightPx - swapInset;
      });

      // 2. Tight magnetic snap candidate near another card's bottom edge
      let closestSnap: {
        item: (typeof layout.placed)[number];
        dist: number;
        anchorTopPx: number;
        guideTopPx: number;
        endMinutes: number;
      } | null = null;

      for (const p of layout.placed) {
        if (p.task.id === task.id || p.task.startMinutes === null) continue;
        const anchorTopPx = p.topPx + p.heightPx + GAP_PX;
        const dist = Math.abs(clampedTop - anchorTopPx);
        if (dist <= SNAP_THRESHOLD_PX && (!closestSnap || dist < closestSnap.dist)) {
          closestSnap = {
            item: p,
            dist,
            anchorTopPx,
            guideTopPx: p.topPx + p.heightPx + GAP_PX / 2,
            endMinutes: Math.min(23 * 60 + 59, p.task.startMinutes + p.task.durationMinutes),
          };
        }
      }

      const isDeadCenterOnSwap =
        Boolean(hoveredSwapItem) &&
        Math.abs(dragCenterY - (hoveredSwapItem!.topPx + hoveredSwapItem!.heightPx / 2)) <= 10;

      const shouldMagneticSnap =
        Boolean(closestSnap) &&
        (!hoveredSwapItem || (closestSnap!.dist <= 8 && !isDeadCenterOnSwap));

      let targetMinutes: number;
      let swapTaskId: string | null = null;
      let snapTaskId: string | null = null;
      let snapGuideTopPx: number | null = null;
      let displayTopPx = clampedTop;

      if (shouldMagneticSnap && closestSnap) {
        targetMinutes = closestSnap.endMinutes;
        snapTaskId = closestSnap.item.task.id;
        snapGuideTopPx = closestSnap.guideTopPx;
        displayTopPx = closestSnap.anchorTopPx;
      } else if (hoveredSwapItem && hoveredSwapItem.task.startMinutes !== null) {
        targetMinutes = hoveredSwapItem.task.startMinutes;
        swapTaskId = hoveredSwapItem.task.id;
      } else {
        const rawMin = layout.yToMinute(clampedTop - 2);
        const snapped = Math.round(rawMin / 15) * 15;
        targetMinutes = Math.max(minMinutes, Math.min(maxMinutes, snapped));
      }

      const nextSnapKey = snapTaskId
        ? `snap:${snapTaskId}`
        : swapTaskId
        ? `swap:${swapTaskId}`
        : null;
      if (nextSnapKey && nextSnapKey !== prevSnapKey) {
        playUiSound('snap');
        triggerHaptic('snap');
      }
      prevSnapKey = nextSnapKey;

      const dragDeltaY = displayTopPx - lastDragTop;
      const nowPerf = performance.now();
      if (Math.abs(dragDeltaY) >= 6 && nowPerf - lastDragPuffAt >= 55) {
        lastDragPuffAt = nowPerf;
        lastDragTop = displayTopPx;
        emitDragTrailVfx(
          currentRect.left + currentRect.width / 2 + 24,
          currentRect.top + displayTopPx + placedItem.heightPx / 2,
          dragDeltaY
        );
      }

      latestState = {
        targetMinutes,
        swapTaskId,
        snapTaskId,
        displayTopPx,
        moved: latestState.moved,
      };

      setDragState({
        taskId: task.id,
        originTopPx: placedItem.topPx,
        originHeightPx: placedItem.heightPx,
        currentTopPx: displayTopPx,
        targetMinutes,
        swapTaskId,
        snapTaskId,
        snapGuideTopPx,
      });
    };

    const handlePointerUpOrCancel = () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUpOrCancel);
      window.removeEventListener('pointercancel', handlePointerUpOrCancel);

      setDragState(null);

      if (latestState.moved) {
        justDraggedRef.current = true;
        window.setTimeout(() => {
          justDraggedRef.current = false;
        }, 80);

        const dropRect = containerEl.getBoundingClientRect();
        emitDragReleaseVfx(
          dropRect.left + dropRect.width / 2 + 24,
          dropRect.top + latestState.displayTopPx + placedItem.heightPx / 2,
          Boolean(latestState.snapTaskId || latestState.swapTaskId)
        );

        const swapTask = latestState.swapTaskId
          ? layout.placed.find((p) => p.task.id === latestState.swapTaskId)?.task ?? null
          : null;
        if (latestState.targetMinutes !== task.startMinutes || swapTask) {
          onReorderTaskTime(task, latestState.targetMinutes, swapTask);
        }
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUpOrCancel);
    window.addEventListener('pointercancel', handlePointerUpOrCancel);
  };

  const handleCardOpenMenu = (task: AgendaTask) => {
    if (justDraggedRef.current) return;
    onOpenMenu(task);
  };

  const hoursMeta = useMemo(() => {
    const endY = layout.minuteToY(layout.endHour * 60);
    const result: {
      hour: number;
      topPx: number;
      nextHourPx: number;
      showLabel: boolean;
      showHalfHour: boolean;
      isCompressedSpan: boolean;
    }[] = [];

    let lastShownLabelY = -Infinity;
    for (let h = layout.startHour; h <= layout.endHour; h++) {
      const topPx = layout.minuteToY(h * 60);
      const nextHourPx = h < layout.endHour ? layout.minuteToY((h + 1) * 60) : topPx + PX_PER_HOUR;
      const spanPx = nextHourPx - topPx;
      const isBoundary = h === layout.startHour || h === layout.endHour;
      const fitsAboveEnd = endY - topPx >= 24;
      const fitsBelowPrev = topPx - lastShownLabelY >= MIN_HOUR_LABEL_GAP_PX;
      const showLabel = isBoundary || (fitsBelowPrev && fitsAboveEnd);

      if (showLabel) {
        lastShownLabelY = topPx;
      }

      result.push({
        hour: h,
        topPx,
        nextHourPx,
        showLabel,
        showHalfHour: h < layout.endHour && spanPx >= 56,
        isCompressedSpan: h < layout.endHour && spanPx < 56,
      });
    }
    return result;
  }, [layout]);

  const showLiveLine =
    isViewingToday &&
    nowMinutes >= layout.startHour * 60 &&
    nowMinutes <= layout.endHour * 60;
  const liveTopPx = layout.minuteToY(nowMinutes);
  const liveClock = formatClockTime12h(nowMinutes).clock;

  const dragPreviewTopPx = dragState
    ? dragState.snapGuideTopPx ?? layout.minuteToY(dragState.targetMinutes)
    : 0;
  const dragPreviewClock = dragState ? formatClockTime12h(dragState.targetMinutes) : null;
  const draggedTaskObj = dragState
    ? layout.placed.find((p) => p.task.id === dragState.taskId)?.task
    : null;

  return (
    <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl pl-1.5 pr-2.5 sm:pl-2.5 sm:pr-4 py-2.5 shadow-[0_1px_2px_rgba(24,23,21,0.03)]">
      <div
        ref={containerRef}
        className="relative"
        style={{ height: `${layout.totalHeightPx}px` }}
      >
        {/* Continuous Vertical Rail Spine */}
        <div
          style={{
            top: `${TOP_PAD}px`,
            height: `${layout.railHeightPx}px`,
          }}
          className="absolute left-[40px] sm:left-[48px] w-px bg-[#E4E0D8] pointer-events-none"
          aria-hidden="true"
        />

        {/* Hour Rail Labels, Tick Marks & Half-Hour Dashed Guides */}
        {hoursMeta.map(({ hour: h, topPx, nextHourPx, showLabel, showHalfHour, isCompressedSpan }) => {
          const h24 = h % 24;
          const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
          const meridiem = h24 >= 12 ? 'PM' : 'AM';
          const isNearLive = showLiveLine && Math.abs(liveTopPx - topPx) <= 18;
          const isNearDrag = Boolean(dragState) && Math.abs(dragPreviewTopPx - topPx) <= 18;
          const hideLabel = !showLabel || isNearLive || isNearDrag;

          return (
            <React.Fragment key={h}>
              {showLabel && (
                <div
                  style={{ top: `${topPx - 7}px` }}
                  className={`absolute left-0 w-[36px] sm:w-[44px] pr-1 text-right pointer-events-none select-none transition-opacity ${
                    hideLabel ? 'opacity-0' : 'opacity-100'
                  }`}
                >
                  <span className="text-[11px] font-sans font-semibold text-[#57534E] tabular-nums leading-none">
                    {h12}
                  </span>
                  <span className="text-[9.5px] font-sans font-semibold text-[#A8A29E] uppercase ml-0.5 leading-none">
                    {meridiem}
                  </span>
                </div>
              )}

              {/* Hour tick nub on spine + subtle horizontal hairline (suppressed inside compressed spans) */}
              <div
                style={{ top: `${topPx}px` }}
                className={`absolute left-[37px] sm:left-[45px] w-[4px] h-px pointer-events-none ${
                  showLabel ? 'bg-[#D6D1C7]' : 'bg-[#E4E0D8]'
                }`}
              />
              {!isCompressedSpan && (
                <div
                  style={{ top: `${topPx}px` }}
                  className="absolute left-[41px] sm:left-[49px] right-0 border-t border-[#EFECE6] pointer-events-none"
                />
              )}

              {/* Half-hour tick & faint dashed guide for standard-scale spans */}
              {showHalfHour && (
                <>
                  <div
                    style={{ top: `${(topPx + nextHourPx) / 2}px` }}
                    className="absolute left-[38px] sm:left-[46px] w-[3px] h-px bg-[#E4E0D8] pointer-events-none"
                  />
                  <div
                    style={{ top: `${(topPx + nextHourPx) / 2}px` }}
                    className="absolute left-[41px] sm:left-[49px] right-0 border-t border-dashed border-[#EFECE6]/85 pointer-events-none"
                  />
                </>
              )}
            </React.Fragment>
          );
        })}

        {/* Non-Overlapping Live Current-Time Pill & Line (Today only) */}
        {showLiveLine && (
          <>
            <div
              style={{ top: `${liveTopPx - 9}px` }}
              className="absolute left-0 w-[37px] sm:w-[45px] pr-1 flex justify-end z-30 pointer-events-none select-none"
            >
              <span className="inline-flex items-center justify-center px-1 sm:px-1.5 py-0.5 rounded-md bg-[#C25954] text-[#FFFDF9] text-[10px] font-sans font-bold tabular-nums leading-none whitespace-nowrap shadow-xs">
                {liveClock}
              </span>
            </div>
            <div
              style={{ top: `${liveTopPx - 4}px` }}
              className="absolute left-[36.5px] sm:left-[44.5px] right-0 z-20 pointer-events-none flex items-center"
            >
              <span className="w-2 h-2 rounded-full bg-[#C25954] ring-2 ring-[#FFFDF9] flex-shrink-0" />
              <span className="flex-1 h-[1.5px] bg-[#C25954]/70" />
            </div>
          </>
        )}

        {/* Active Drag Snapped Target Clock & Drop Guide */}
        {dragState && dragPreviewClock && (
          <>
            <div
              style={{ top: `${dragPreviewTopPx - 9}px` }}
              className="absolute left-0 w-[37px] sm:w-[45px] pr-1 flex justify-end z-50 pointer-events-none select-none"
            >
              <span
                className="inline-block px-1 sm:px-1.5 py-0.5 rounded-md text-[10px] font-sans font-bold tabular-nums leading-none whitespace-nowrap shadow-sm text-[#FFFDF9]"
                style={{ backgroundColor: draggedTaskObj?.softPalette.accent || '#181715' }}
              >
                {dragPreviewClock.clock} {dragPreviewClock.period}
              </span>
            </div>
            <div
              style={{ top: `${dragPreviewTopPx - 4}px` }}
              className="absolute left-[36.5px] sm:left-[44.5px] right-0 z-30 pointer-events-none flex items-center"
            >
              <span
                className="w-2 h-2 rounded-full ring-2 ring-[#FFFDF9] flex-shrink-0"
                style={{ backgroundColor: draggedTaskObj?.softPalette.accent || '#181715' }}
              />
              <span
                className={dragState.snapTaskId ? 'flex-1 h-[2px]' : 'flex-1 h-[1.5px]'}
                style={{
                  backgroundColor: draggedTaskObj?.softPalette.accent || '#181715',
                  boxShadow: dragState.snapTaskId
                    ? `0 0 8px ${(draggedTaskObj?.softPalette.accent || '#181715')}55`
                    : undefined,
                }}
              />
            </div>
          </>
        )}

        {/* Single-Column Full-Width Timeline Cards */}
        <div className="absolute inset-y-0 left-[46px] sm:left-[55px] right-0 z-10">
          {layout.placed.map((item) => {
            const isDragging = dragState?.taskId === item.task.id;
            const isSwapTarget = dragState?.swapTaskId === item.task.id;
            const isSnapTarget = dragState?.snapTaskId === item.task.id;
            const previewShiftPx = isSwapTarget && dragState
              ? dragState.originTopPx > item.topPx
                ? Math.min(18, Math.max(8, (dragState.originTopPx - item.topPx) * 0.22))
                : -Math.min(18, Math.max(8, (item.topPx - dragState.originTopPx) * 0.22))
              : 0;

            return (
              <TimelineTaskCard
                key={item.task.id}
                task={item.task}
                topPx={isDragging && dragState ? dragState.currentTopPx : item.topPx}
                heightPx={item.heightPx}
                isExpanded={expandedTaskId === item.task.id && !isDragging}
                isDragging={isDragging}
                isSwapTarget={isSwapTarget}
                isSnapTarget={isSnapTarget}
                previewShiftPx={previewShiftPx}
                onToggle={onToggle}
                onToggleExpand={(t) => {
                  if (justDraggedRef.current) return;
                  setExpandedTaskId((prev) => (prev === t.id ? null : t.id));
                }}
                onOpenMenu={handleCardOpenMenu}
                onGripPointerDown={handleGripPointerDown}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
};

const CalendarTab: React.FC<CalendarTabProps> = ({ onNavigateToRevisit }) => {
  const {
    dailyEntries,
    recurringBlocks,
    saveDailyEntry,
    updateDailyEntry,
    addRecurringBlock,
    updateRecurringBlock,
    deleteRecurringBlock,
    subjects,
    lessons,
    revisits,
    examDate,
    updateRevisit,
    updateLesson,
    updateLessonParts,
    importState,
  } = useStore();
  const {
    soundEnabled,
    toggleSound,
    hapticsEnabled,
    toggleHaptics,
    playUiSound,
    triggerHaptic,
    triggerCompletionVfx,
    showToast,
  } = useSakugaFeedback();

  const prefersReduced = useReducedMotion();
  const today = todayStr();
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [filterMode, setFilterMode] = useState<'today' | 'tomorrow' | 'all' | 'custom'>('today');
  const [showAllCarryOver, setShowAllCarryOver] = useState<boolean>(false);

  // Mobile collapsible month grid
  const [isMonthGridExpanded, setIsMonthGridExpanded] = useState<boolean>(false);
  const [viewingYear, setViewingYear] = useState<number>(() => {
    const d = new Date(today.replace(/-/g, '/'));
    return !isNaN(d.getFullYear()) ? d.getFullYear() : new Date().getFullYear();
  });
  const [viewingMonth, setViewingMonth] = useState<number>(() => {
    const d = new Date(today.replace(/-/g, '/'));
    return !isNaN(d.getMonth()) ? d.getMonth() : new Date().getMonth();
  });

  const { activeOverlay, overlayData, openOverlay, closeOverlay, openSubject } = useNavigation();

  const isSearchOpen = activeOverlay === 'calendar-search';
  const [searchQuery, setSearchQuery] = useState('');
  const isToolsMenuOpen = activeOverlay === 'calendar-tools';
  const isNotesModalOpen = activeOverlay === 'calendar-notes';
  const isAddModalOpen = activeOverlay === 'calendar-add-task';
  const isBackupModalOpen = activeOverlay === 'calendar-backup';

  const backupFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isMonthGridExpanded) {
      const d = new Date(selectedDate.replace(/-/g, '/'));
      if (!isNaN(d.getFullYear())) {
        setViewingYear(d.getFullYear());
        setViewingMonth(d.getMonth());
      }
    }
  }, [selectedDate, isMonthGridExpanded]);

  useEffect(() => {
    if (selectedDate === today) {
      setFilterMode('today');
    } else if (selectedDate === addDays(today, 1)) {
      setFilterMode('tomorrow');
    }
  }, [selectedDate, today]);

  useEffect(() => {
    if (!isSearchOpen) {
      setSearchQuery('');
    }
  }, [isSearchOpen]);

  const viewingMonthName = useMemo(
    () => new Date(viewingYear, viewingMonth, 1).toLocaleDateString('en-US', { month: 'long' }),
    [viewingYear, viewingMonth]
  );

  const handlePrevMonth = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    playUiSound('tab');
    triggerHaptic('light');
    if (viewingMonth === 0) {
      setViewingMonth(11);
      setViewingYear((prev) => prev - 1);
    } else {
      setViewingMonth((prev) => prev - 1);
    }
  };

  const handleNextMonth = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    playUiSound('tab');
    triggerHaptic('light');
    if (viewingMonth === 11) {
      setViewingMonth(0);
      setViewingYear((prev) => prev + 1);
    } else {
      setViewingMonth((prev) => prev + 1);
    }
  };

  const handleToggleMonthGrid = () => {
    playUiSound(isMonthGridExpanded ? 'close' : 'open');
    triggerHaptic('light');
    if (!isMonthGridExpanded) {
      const d = new Date(selectedDate.replace(/-/g, '/'));
      if (!isNaN(d.getFullYear())) {
        setViewingYear(d.getFullYear());
        setViewingMonth(d.getMonth());
      }
    }
    setIsMonthGridExpanded((prev) => !prev);
  };

  const hasTasksForDate = (dateStr: string): boolean => {
    const dayEntry = dailyEntries[dateStr];
    if (dayEntry) {
      if (dayEntry.hours && dayEntry.hours.length > 0) return true;
      if (dayEntry.subjects && dayEntry.subjects.length > 0) return true;
    }
    if (hasRecurringBlocksForDate(dateStr, recurringBlocks)) return true;
    if (revisits && revisits.some((r) => r.date === dateStr)) return true;
    return false;
  };

  const calendarGridCells = useMemo(() => {
    const cells: {
      dateStr: string;
      dayNumber: number;
      isCurrentMonth: boolean;
      isSelected: boolean;
      isToday: boolean;
      hasTasks: boolean;
    }[] = [];

    const toDateKey = (year: number, monthIndex: number, day: number) =>
      `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

    const firstDayOfMonth = new Date(viewingYear, viewingMonth, 1);
    const firstDayIndex = (firstDayOfMonth.getDay() + 6) % 7;
    const daysInCurrentMonth = new Date(viewingYear, viewingMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(viewingYear, viewingMonth, 0).getDate();

    const prevYear = viewingMonth === 0 ? viewingYear - 1 : viewingYear;
    const prevMonth = viewingMonth === 0 ? 11 : viewingMonth - 1;

    for (let i = 0; i < firstDayIndex; i++) {
      const dayNum = daysInPrevMonth - firstDayIndex + 1 + i;
      const dateStr = toDateKey(prevYear, prevMonth, dayNum);
      cells.push({
        dateStr,
        dayNumber: dayNum,
        isCurrentMonth: false,
        isSelected: dateStr === selectedDate,
        isToday: dateStr === today,
        hasTasks: hasTasksForDate(dateStr),
      });
    }

    for (let d = 1; d <= daysInCurrentMonth; d++) {
      const dateStr = toDateKey(viewingYear, viewingMonth, d);
      cells.push({
        dateStr,
        dayNumber: d,
        isCurrentMonth: true,
        isSelected: dateStr === selectedDate,
        isToday: dateStr === today,
        hasTasks: hasTasksForDate(dateStr),
      });
    }

    const nextYear = viewingMonth === 11 ? viewingYear + 1 : viewingYear;
    const nextMonth = viewingMonth === 11 ? 0 : viewingMonth + 1;
    const totalSlots = Math.ceil(cells.length / 7) * 7;
    const remainingSlots = totalSlots - cells.length;
    for (let d = 1; d <= remainingSlots; d++) {
      const dateStr = toDateKey(nextYear, nextMonth, d);
      cells.push({
        dateStr,
        dayNumber: d,
        isCurrentMonth: false,
        isSelected: dateStr === selectedDate,
        isToday: dateStr === today,
        hasTasks: hasTasksForDate(dateStr),
      });
    }

    return cells;
  }, [viewingYear, viewingMonth, selectedDate, today, dailyEntries, recurringBlocks, revisits]);

  const handleSelectCalendarDate = (dateStr: string) => {
    playUiSound('tab');
    triggerHaptic('light');
    setSelectedDate(dateStr);
    const d = new Date(dateStr.replace(/-/g, '/'));
    if (!isNaN(d.getFullYear())) {
      setViewingYear(d.getFullYear());
      setViewingMonth(d.getMonth());
    }
    if (dateStr === today) {
      setFilterMode('today');
    } else if (dateStr === addDays(today, 1)) {
      setFilterMode('tomorrow');
    } else {
      setFilterMode('custom');
    }
    setIsMonthGridExpanded(false);
  };

  const handleShiftWeek = (daysDelta: number) => {
    playUiSound('tab');
    triggerHaptic('light');
    const baseDate = filterMode === 'tomorrow' ? addDays(today, 1) : selectedDate;
    const nextDate = addDays(baseDate, daysDelta);
    setSelectedDate(nextDate);
    const d = new Date(nextDate.replace(/-/g, '/'));
    if (!isNaN(d.getFullYear())) {
      setViewingYear(d.getFullYear());
      setViewingMonth(d.getMonth());
    }
    if (nextDate === today) {
      setFilterMode('today');
    } else if (nextDate === addDays(today, 1)) {
      setFilterMode('tomorrow');
    } else {
      setFilterMode('custom');
    }
  };

  // Live clock ticker for Today current-time indicator
  const [nowMinutes, setNowMinutes] = useState<number>(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });

  useEffect(() => {
    const updateNow = () => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
    };
    const id = window.setInterval(updateNow, 60000);
    return () => window.clearInterval(id);
  }, []);

  // Add modal state
  const [addMode, setAddMode] = useState<'task' | 'subject' | 'repeating'>('task');
  const [addTargetDate, setAddTargetDate] = useState<string>(today);
  const manualAddTimeRef = useRef(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDetail, setNewTaskDetail] = useState('');
  const [newTaskSubjectId, setNewTaskSubjectId] = useState('');
  const [newTaskCategory, setNewTaskCategory] = useState<string>('Study Block');
  const [newRepeatCategory, setNewRepeatCategory] = useState<string>('Class');
  const [newRepeatDays, setNewRepeatDays] = useState<number[]>(() => [
    getWeekdayFromDateStr(today),
  ]);
  const [newRepeatStartDate, setNewRepeatStartDate] = useState<string>(today);
  const [newTaskStartTime, setNewTaskStartTime] = useState(() =>
    getDefaultStartTimeForDate(today, today)
  );
  const [newTaskEndTime, setNewTaskEndTime] = useState(() =>
    shiftHHMM(getDefaultStartTimeForDate(today, today), 50)
  );

  const [newSubjId, setNewSubjId] = useState('');
  const [newLessonId, setNewLessonId] = useState('');
  const [newPartId, setNewPartId] = useState('');
  const [newSubjEndTime, setNewSubjEndTime] = useState(() =>
    shiftHHMM(getDefaultStartTimeForDate(today, today), 45)
  );
  const [newSubjStudied, setNewSubjStudied] = useState(true);
  const [newSubjConfidence, setNewSubjConfidence] = useState<'L' | 'M' | 'H' | ''>('');

  // Action Sheet & Edit/Delete Modals (driven by NavigationContext for back button & BottomNav hiding)
  const isActionMenuOpen = activeOverlay === 'calendar-task-menu';
  const isEditModalOpen = activeOverlay === 'calendar-task-edit';
  const isDeleteConfirmOpen = activeOverlay === 'calendar-task-delete';
  const actionTask =
    isActionMenuOpen || isEditModalOpen || isDeleteConfirmOpen
      ? (overlayData as AgendaTask | null)
      : null;
  const lastActionTaskRef = useRef<AgendaTask | null>(actionTask);
  if (actionTask) lastActionTaskRef.current = actionTask;
  const modalActionTask = actionTask || lastActionTaskRef.current;

  const [editScopePromptTask, setEditScopePromptTask] = useState<AgendaTask | null>(null);
  const [editScope, setEditScope] = useState<'single' | 'series'>('single');
  const [editRepeatDays, setEditRepeatDays] = useState<number[]>([]);
  const [editTaskTitle, setEditTaskTitle] = useState('');
  const [editTaskDetail, setEditTaskDetail] = useState('');
  const [editTaskSubjectId, setEditTaskSubjectId] = useState('');
  const [editTaskCategory, setEditTaskCategory] = useState<string>('Study Block');
  const [editStartTime, setEditStartTime] = useState('09:00');
  const [editEndTime, setEditEndTime] = useState('09:50');

  const [editSubjId, setEditSubjId] = useState('');
  const [editLessonId, setEditLessonId] = useState('');
  const [editPartId, setEditPartId] = useState('');
  const [editSubjStudied, setEditSubjStudied] = useState(false);
  const [editSubjConfidence, setEditSubjConfidence] = useState<'L' | 'M' | 'H' | ''>('');

  // Automatic YouTube video duration lookup state (Add / Edit Subject Log)
  type VideoLookupState =
    | { status: 'idle' }
    | { status: 'loading'; partId: string }
    | { status: 'ready'; partId: string; minutes: number; cached: boolean }
    | { status: 'live'; partId: string }
    | { status: 'unavailable'; partId: string }
    | { status: 'non-youtube'; partId: string };

  const [videoLookupState, setVideoLookupState] = useState<VideoLookupState>({ status: 'idle' });
  const videoFetchAbortRef = useRef<AbortController | null>(null);
  const videoFetchSeqRef = useRef(0);
  const manualEndOverrideRef = useRef(false);
  const lessonsRef = useRef(lessons);
  lessonsRef.current = lessons;
  const newTaskStartTimeRef = useRef(newTaskStartTime);
  newTaskStartTimeRef.current = newTaskStartTime;
  const editStartTimeRef = useRef(editStartTime);
  editStartTimeRef.current = editStartTime;

  const cancelPendingVideoLookup = () => {
    videoFetchSeqRef.current += 1;
    if (videoFetchAbortRef.current) {
      videoFetchAbortRef.current.abort();
      videoFetchAbortRef.current = null;
    }
    setVideoLookupState({ status: 'idle' });
  };

  const resolveVideoDurationForPart = (
    lessonId: string,
    part: LessonPart | undefined,
    mode: 'add' | 'edit',
    options?: { forceRefresh?: boolean; startTimeOverride?: string; fallbackToDefaultEnd?: boolean }
  ) => {
    videoFetchSeqRef.current += 1;
    const seq = videoFetchSeqRef.current;
    if (videoFetchAbortRef.current) {
      videoFetchAbortRef.current.abort();
      videoFetchAbortRef.current = null;
    }

    if (!options?.forceRefresh) {
      manualEndOverrideRef.current = false;
    }

    if (!part || !part.videoLink || !part.videoLink.trim()) {
      setVideoLookupState({ status: 'idle' });
      if (options?.fallbackToDefaultEnd) {
        const startBase =
          options?.startTimeOverride ||
          (mode === 'add' ? newTaskStartTimeRef.current : editStartTimeRef.current);
        const defaultEnd = shiftHHMM(startBase, 45);
        if (mode === 'add') setNewSubjEndTime(defaultEnd);
        else setEditEndTime(defaultEnd);
      }
      return;
    }

    const applyMinutes = (mins: number) => {
      if (manualEndOverrideRef.current && !options?.forceRefresh) return;
      const startBase =
        options?.startTimeOverride ||
        (mode === 'add' ? newTaskStartTimeRef.current : editStartTimeRef.current);
      const nextEnd = shiftHHMM(startBase, mins);
      if (mode === 'add') {
        setNewSubjEndTime(nextEnd);
      } else {
        setEditEndTime(nextEnd);
      }
    };

    if (!options?.forceRefresh && part.videoDurationMinutes && part.videoDurationMinutes > 0) {
      applyMinutes(part.videoDurationMinutes);
      setVideoLookupState({
        status: 'ready',
        partId: part.id,
        minutes: part.videoDurationMinutes,
        cached: true,
      });
      return;
    }

    if (!isYouTubeUrl(part.videoLink)) {
      setVideoLookupState({ status: 'non-youtube', partId: part.id });
      if (options?.fallbackToDefaultEnd) {
        const startBase =
          options?.startTimeOverride ||
          (mode === 'add' ? newTaskStartTimeRef.current : editStartTimeRef.current);
        const defaultEnd = shiftHHMM(startBase, 45);
        if (mode === 'add') setNewSubjEndTime(defaultEnd);
        else setEditEndTime(defaultEnd);
      }
      return;
    }

    const controller = new AbortController();
    videoFetchAbortRef.current = controller;
    setVideoLookupState({ status: 'loading', partId: part.id });

    fetchYouTubeVideoDuration(part.videoLink.trim(), {
      forceRefresh: options?.forceRefresh,
      signal: controller.signal,
    })
      .then((data) => {
        if (videoFetchSeqRef.current !== seq) return;
        if (!data?.supported) {
          setVideoLookupState({ status: 'non-youtube', partId: part.id });
          return;
        }
        if (data.isLive) {
          setVideoLookupState({ status: 'live', partId: part.id });
          return;
        }
        const mins =
          typeof data.durationMinutes === 'number' && data.durationMinutes > 0
            ? Math.round(data.durationMinutes)
            : null;
        if (!mins) {
          setVideoLookupState({ status: 'unavailable', partId: part.id });
          return;
        }

        applyMinutes(mins);
        setVideoLookupState({
          status: 'ready',
          partId: part.id,
          minutes: mins,
          cached: false,
        });

        const targetLesson = lessonsRef.current.find((l) => l.id === lessonId);
        if (targetLesson && targetLesson.parts) {
          const updatedParts = targetLesson.parts.map((p) =>
            p.id === part.id ? { ...p, videoDurationMinutes: mins } : p
          );
          updateLessonParts(lessonId, updatedParts);
        }
      })
      .catch((err) => {
        if (err?.name === 'AbortError' || videoFetchSeqRef.current !== seq) return;
        setVideoLookupState({ status: 'unavailable', partId: part.id });
      });
  };

  const activeTargetDate = filterMode === 'tomorrow' ? addDays(today, 1) : selectedDate;
  const currentTargetEntry: DailyEntry = dailyEntries[activeTargetDate] || {
    date: activeTargetDate,
    hours: [],
    subjects: [],
    teachback: '',
    notes: '',
  };

  // Prefill smart default start and end times whenever Add modal opens (without triggering keyboard)
  useEffect(() => {
    if (isAddModalOpen) {
      if (
        typeof document !== 'undefined' &&
        document.activeElement instanceof HTMLElement &&
        document.activeElement !== document.body
      ) {
        document.activeElement.blur();
      }
      const defaultStart = getDefaultStartTimeForDate(
        activeTargetDate,
        today,
        dailyEntries[activeTargetDate]
      );
      setAddTargetDate(activeTargetDate);
      manualAddTimeRef.current = false;
      setNewTaskStartTime(defaultStart);
      setNewTaskEndTime(
        shiftHHMM(
          defaultStart,
          addMode === 'repeating' ? 60 : newTaskCategory === 'Break' ? 15 : 50
        )
      );
      setNewSubjEndTime(shiftHHMM(defaultStart, 45));
      setNewRepeatStartDate(activeTargetDate);
      setNewRepeatDays([getWeekdayFromDateStr(activeTargetDate)]);
      manualEndOverrideRef.current = false;

      if (addMode === 'subject' && newLessonId && newPartId) {
        const lessonObj = lessonsRef.current.find((l) => l.id === newLessonId);
        const partObj = lessonObj?.parts?.find((p) => p.id === newPartId);
        resolveVideoDurationForPart(newLessonId, partObj, 'add', {
          startTimeOverride: defaultStart,
        });
      } else {
        cancelPendingVideoLookup();
      }
    } else if (!isEditModalOpen) {
      cancelPendingVideoLookup();
    }
  }, [isAddModalOpen, activeTargetDate, today]);

  useEffect(() => {
    if (!isAddModalOpen && !isEditModalOpen) {
      cancelPendingVideoLookup();
    }
  }, [isAddModalOpen, isEditModalOpen]);

  const updateEntryForDate = (targetDate: string, updates: Partial<DailyEntry>) => {
    const baseEntry = dailyEntries[targetDate] || {
      date: targetDate,
      hours: [],
      subjects: [],
      teachback: '',
      notes: '',
    };
    const saveFn = saveDailyEntry || updateDailyEntry;
    if (typeof saveFn === 'function') {
      saveFn(targetDate, { ...baseEntry, ...updates });
    }
  };

  const handleTaskLongPress = (task: AgendaTask) => {
    openOverlay('calendar-task-menu', task);
  };

  const openEditModalWithScope = (task: AgendaTask, scope: 'single' | 'series') => {
    cancelPendingVideoLookup();
    manualEndOverrideRef.current = false;
    setEditScope(scope);

    const startVal = task.startTime || getDefaultStartTimeForDate(task.date, today);

    if (task.source === 'subject') {
      const entry = dailyEntries[task.date];
      const log = (entry?.subjects || []).find((s) => s.id === task.originalId);
      const lessonObj = lessons.find((l) => l.id === (task.lessonId || log?.lessonId));
      const durMins = Math.max(1, parseDurationToMinutes(log?.duration || task.duration) || 45);
      setEditSubjId(task.subjectId || log?.subjectId || '');
      setEditLessonId(task.lessonId || log?.lessonId || '');
      setEditPartId(task.partId || log?.partId || '');
      setEditSubjStudied(task.done);
      setEditSubjConfidence(log?.confidence || lessonObj?.confidence || '');
      setEditStartTime(startVal);
      setEditEndTime(shiftHHMM(startVal, durMins));
    } else if (task.source === 'hour') {
      const recurringRule =
        task.recurringId ? recurringBlocks.find((r) => r.id === task.recurringId) : undefined;
      if (scope === 'series' && recurringRule) {
        let rTitle = recurringRule.task;
        let rDetail = '';
        const colonIdx = recurringRule.task.indexOf(':');
        if (colonIdx > -1) {
          rTitle = recurringRule.task.slice(0, colonIdx).trim();
          rDetail = recurringRule.task.slice(colonIdx + 1).trim();
        }
        const rStart = recurringRule.startTime || startVal;
        const rDurMins = Math.max(1, parseDurationToMinutes(recurringRule.duration) || 60);
        setEditTaskTitle(rTitle);
        setEditTaskDetail(rDetail);
        setEditTaskSubjectId(recurringRule.subjectId || '');
        setEditTaskCategory(recurringRule.category || 'Class');
        setEditStartTime(rStart);
        setEditEndTime(shiftHHMM(rStart, rDurMins));
        setEditRepeatDays(
          recurringRule.daysOfWeek.length > 0
            ? [...recurringRule.daysOfWeek]
            : [getWeekdayFromDateStr(task.date)]
        );
      } else {
        const entry = dailyEntries[task.date];
        const hourBlock = (entry?.hours || []).find((h) => h.id === task.originalId);
        const durMins = Math.max(1, parseDurationToMinutes(task.duration || hourBlock?.duration) || 50);
        setEditTaskTitle(task.title);
        setEditTaskDetail(task.detail || '');
        setEditTaskSubjectId(hourBlock?.subjectId || task.subjectId || '');
        setEditTaskCategory(hourBlock?.category || task.category || 'Study Block');
        setEditStartTime(startVal);
        setEditEndTime(shiftHHMM(startVal, durMins));
        setEditRepeatDays([]);
      }
    }

    openOverlay('calendar-task-edit', task);
  };

  const handleOpenEditModal = () => {
    if (!actionTask) return;
    const hasRule =
      Boolean(actionTask.recurringId) &&
      recurringBlocks.some((r) => r.id === actionTask.recurringId);
    if (hasRule) {
      const taskToPrompt = actionTask;
      closeOverlay();
      setEditScopePromptTask(taskToPrompt);
      return;
    }
    openEditModalWithScope(actionTask, 'single');
  };

  const handleSaveEditTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionTask) return;
    const computedDurationMins = getDurationMinutesFromRange(editStartTime, editEndTime);
    if (computedDurationMins === null) return;
    const formattedDuration = formatMinutesAsDuration(computedDurationMins);

    const targetDate = actionTask.date;
    const baseEntry = dailyEntries[targetDate] || {
      date: targetDate,
      hours: [],
      subjects: [],
      teachback: '',
      notes: '',
    };

    if (actionTask.source === 'subject') {
      if (!editSubjId || !editLessonId) return;
      const confValue = editSubjConfidence || undefined;
      const updatedSubjects = (baseEntry.subjects || []).map((s) => {
        if (s.id === actionTask.originalId) {
          return {
            ...s,
            subjectId: editSubjId,
            lessonId: editLessonId,
            partId: editPartId || undefined,
            studied: editSubjStudied,
            confidence: confValue,
            startTime: editStartTime || undefined,
            duration: formattedDuration,
          };
        }
        return s;
      });
      updateEntryForDate(targetDate, { subjects: updatedSubjects });

      if (editLessonId && confValue) {
        updateLesson(editLessonId, { confidence: confValue });
      }

      if (editLessonId && editPartId) {
        const lessonObj = lessons.find((l) => l.id === editLessonId);
        if (lessonObj && lessonObj.parts) {
          const updatedParts = lessonObj.parts.map((p) =>
            p.id === editPartId ? { ...p, watched: editSubjStudied } : p
          );
          updateLessonParts(editLessonId, updatedParts);
        }
      }
    } else if (actionTask.source === 'hour') {
      if (!editTaskTitle.trim()) return;
      const fullTaskStr = editTaskDetail.trim()
        ? `${editTaskTitle.trim()}: ${editTaskDetail.trim()}`
        : editTaskTitle.trim();

      if (editScope === 'series' && actionTask.recurringId) {
        if (editRepeatDays.length === 0) return;
        updateRecurringBlock(actionTask.recurringId, {
          task: fullTaskStr,
          subjectId: editTaskCategory === 'Break' ? undefined : editTaskSubjectId || undefined,
          category: editTaskCategory || 'Class',
          startTime: editStartTime || undefined,
          duration: formattedDuration,
          daysOfWeek: editRepeatDays,
        });
      } else if (actionTask.isVirtualRecurring && actionTask.recurringId) {
        const rule = recurringBlocks.find((r) => r.id === actionTask.recurringId);
        const materialized: HourBlock = rule
          ? materializeRecurringBlock(rule, {
              task: fullTaskStr,
              subjectId: editTaskCategory === 'Break' ? undefined : editTaskSubjectId || undefined,
              category: editTaskCategory || 'Class',
              startTime: editStartTime || undefined,
              duration: formattedDuration,
              done: actionTask.done,
              isRecurringOverride: true,
            })
          : {
              id: uid(),
              task: fullTaskStr,
              subjectId: editTaskCategory === 'Break' ? undefined : editTaskSubjectId || undefined,
              category: editTaskCategory || 'Class',
              startTime: editStartTime || undefined,
              duration: formattedDuration,
              done: actionTask.done,
              recurringId: actionTask.recurringId,
              isRecurringOverride: true,
            };
        updateEntryForDate(targetDate, {
          hours: [...(baseEntry.hours || []), materialized],
        });
      } else {
        const updatedHours = (baseEntry.hours || []).map((h) => {
          if (h.id === actionTask.originalId) {
            return {
              ...h,
              task: fullTaskStr,
              subjectId: editTaskCategory === 'Break' ? undefined : editTaskSubjectId || undefined,
              category: editTaskCategory || undefined,
              startTime: editStartTime || undefined,
              duration: formattedDuration,
              ...(h.recurringId ? { isRecurringOverride: true } : {}),
            };
          }
          return h;
        });
        updateEntryForDate(targetDate, { hours: updatedHours });
      }
    }
    showToast('Task saved');
    closeOverlay();
  };

  const handleConfirmDelete = (scope: 'single' | 'series' = 'single') => {
    if (!actionTask) return;
    playUiSound('delete');
    triggerHaptic('warning');
    const targetDate = actionTask.date;

    if (actionTask.source === 'hour' && actionTask.recurringId) {
      if (scope === 'series') {
        deleteRecurringBlock(actionTask.recurringId);
        showToast('Repeating series deleted');
        closeOverlay();
        return;
      }

      // Single-day skip: exclude this date on the rule and drop any materialized copy for this day
      const rule = recurringBlocks.find((r) => r.id === actionTask.recurringId);
      if (rule) {
        const nextExcluded = Array.from(new Set([...(rule.excludedDates || []), targetDate]));
        updateRecurringBlock(rule.id, { excludedDates: nextExcluded });
      }
      const baseEntry = dailyEntries[targetDate];
      if (baseEntry && !actionTask.isVirtualRecurring) {
        const updatedHours = (baseEntry.hours || []).filter(
          (h) => h.id !== actionTask.originalId && h.recurringId !== actionTask.recurringId
        );
        updateEntryForDate(targetDate, { hours: updatedHours });
      }
      showToast('Skipped for this day');
      closeOverlay();
      return;
    }

    const baseEntry = dailyEntries[targetDate];
    if (!baseEntry) {
      closeOverlay();
      return;
    }

    if (actionTask.source === 'subject') {
      const updatedSubjects = (baseEntry.subjects || []).filter((s) => s.id !== actionTask.originalId);
      updateEntryForDate(targetDate, { subjects: updatedSubjects });
    } else if (actionTask.source === 'hour') {
      const updatedHours = (baseEntry.hours || []).filter((h) => h.id !== actionTask.originalId);
      updateEntryForDate(targetDate, { hours: updatedHours });
    }
    showToast('Task deleted');
    closeOverlay();
  };

  const getTasksForDate = (dateStr: string): AgendaTask[] => {
    const dayEntry = dailyEntries[dateStr];
    const result: AgendaTask[] = [];
    const mergedHours = getMergedHourBlocksForDate(dateStr, dailyEntries, recurringBlocks);

    if (mergedHours.length > 0) {
      mergedHours.forEach((h) => {
        let title = h.task;
        let detail: string | undefined = undefined;
        const colonIdx = h.task.indexOf(':');
        if (colonIdx > -1) {
          title = h.task.slice(0, colonIdx).trim();
          detail = h.task.slice(colonIdx + 1).trim();
        }

        const explicitSubj = h.subjectId
          ? subjects.find((s) => s.id === h.subjectId)
          : undefined;

        const category = h.category || 'Study Block';
        const isBreak = category.toLowerCase().trim() === 'break';

        const keywordSubj =
          !h.subjectId && !isBreak
            ? subjects.find(
                (s) =>
                  title.toLowerCase().includes(s.name.toLowerCase()) ||
                  (detail && detail.toLowerCase().includes(s.name.toLowerCase()))
              )
            : undefined;

        const resolvedSubj = isBreak ? undefined : explicitSubj || keywordSubj;

        const softPalette = isBreak
          ? getSoftCategoryPalette('break')
          : resolvedSubj
          ? getSoftSubjectPaletteById(resolvedSubj.id, subjects)
          : getSoftCategoryPalette(category);

        const subjectLabel = isBreak
          ? 'Break'
          : resolvedSubj
          ? category !== 'Study Block'
            ? `${resolvedSubj.name} · ${category}`
            : resolvedSubj.name
          : category === 'Study Block'
          ? 'General'
          : category;

        const durationStr = h.duration || (isBreak ? '15 min' : '50 min');
        const durationMinutes = Math.max(1, parseDurationToMinutes(durationStr) || (isBreak ? 15 : 50));
        const startMinutes = parseStartTimeToMinutes(h.startTime, h.time);
        const startTime = startMinutes !== null ? minutesToHHMM(startMinutes) : undefined;
        const timeRangeLabel =
          startMinutes !== null ? formatTimeRange12h(startMinutes, durationMinutes) : undefined;
        const isBreakAutoDone = isBreak
          ? dateStr < today
            ? true
            : dateStr > today
            ? false
            : startMinutes !== null && nowMinutes >= startMinutes + durationMinutes
          : false;

        result.push({
          id: `h_${dateStr}_${h.id}`,
          source: 'hour',
          originalId: h.id,
          date: dateStr,
          title,
          detail,
          subjectLabel,
          category,
          duration: durationStr,
          startTime,
          startMinutes,
          durationMinutes,
          timeRangeLabel,
          done: isBreak ? isBreakAutoDone : !!h.done,
          accentColor: softPalette.accent,
          softPalette,
          subjectId: resolvedSubj?.id,
          isBreak,
          recurringId: h.recurringId,
          isVirtualRecurring: h.isVirtualRecurring,
        });
      });
    }

    if (dayEntry && dayEntry.subjects) {
      dayEntry.subjects.forEach((s) => {
        const subj = subjects.find((sub) => sub.id === s.subjectId);
        const lesson = lessons.find((l) => l.id === s.lessonId);
        const subjName = subj ? subj.name : 'Subject';
        const lessonName = lesson ? lesson.name : 'Lesson';
        const part = lesson?.parts?.find((p) => p.id === s.partId);
        const partName = part ? part.name : '';

        const isWatched = part ? !!part.watched : !!s.studied;
        const safeVideoLink =
          part?.videoLink && isValidHttpUrl(part.videoLink) ? part.videoLink.trim() : undefined;

        const title = partName ? `${lessonName} · ${partName}` : lessonName;
        const softPalette = getSoftSubjectPaletteById(s.subjectId, subjects);
        const durationStr = s.duration || '45 min';
        const durationMinutes = Math.max(
          1,
          parseDurationToMinutes(durationStr) || 45
        );
        const startMinutes = parseStartTimeToMinutes(s.startTime);
        const startTime = startMinutes !== null ? minutesToHHMM(startMinutes) : undefined;
        const timeRangeLabel =
          startMinutes !== null ? formatTimeRange12h(startMinutes, durationMinutes) : undefined;

        result.push({
          id: `s_${dateStr}_${s.id}`,
          source: 'subject',
          originalId: s.id,
          date: dateStr,
          title,
          subjectLabel: subjName,
          duration: durationStr,
          startTime,
          startMinutes,
          durationMinutes,
          timeRangeLabel,
          done: isWatched,
          accentColor: softPalette.accent,
          softPalette,
          subjectId: s.subjectId,
          lessonId: s.lessonId,
          partId: s.partId,
          videoLink: safeVideoLink,
        });
      });
    }

    // Future scheduled revisits (or already completed revisits for this date); pending due/overdue
    // revisits on Today are shown in the unified "Due for Review" card without duplication.
    (revisits || [])
      .filter((r) => r.date === dateStr && (dateStr > today || r.done))
      .forEach((r) => {
        const subj = subjects.find((sub) => sub.id === r.subjectId);
        const lesson = lessons.find((l) => l.id === r.lessonId);
        const subjName = subj ? subj.name : 'Subject';
        const lessonName = lesson ? lesson.name : 'Lesson Revisit';
        const softPalette = getSoftSubjectPaletteById(r.subjectId, subjects);

        result.push({
          id: `r_${dateStr}_${r.id}`,
          source: 'revisit',
          originalId: r.id,
          date: dateStr,
          title: lessonName,
          subjectLabel: `${subjName} · ${r.type}`,
          duration: '30 min',
          startMinutes: null,
          durationMinutes: 30,
          done: !!r.done,
          accentColor: softPalette.accent,
          softPalette,
        });
      });

    return result.sort((a, b) => {
      if (a.startMinutes !== null && b.startMinutes !== null) {
        return a.startMinutes - b.startMinutes;
      }
      if (a.startMinutes !== null) return -1;
      if (b.startMinutes !== null) return 1;
      return 0;
    });
  };

  const handleToggleTask = (task: AgendaTask, sourceEl?: HTMLElement | null) => {
    if (task.isBreak) return;

    const markingDone = !task.done;

    if (task.source === 'revisit') {
      if (typeof updateRevisit === 'function') {
        updateRevisit(task.originalId, { done: markingDone });
      }
      if (markingDone) {
        triggerCompletionVfx({
          targetEl: sourceEl,
          color: task.accentColor,
          variant: 'tick',
        });
      } else {
        playUiSound('tap');
        triggerHaptic('light');
      }
      return;
    }

    const targetDate = task.date || selectedDate;
    const targetEntry = dailyEntries[targetDate] || {
      date: targetDate,
      hours: [],
      subjects: [],
      teachback: '',
      notes: '',
    };

    const saveFn = saveDailyEntry || updateDailyEntry;
    if (typeof saveFn !== 'function') return;

    if (task.source === 'hour') {
      if (task.isVirtualRecurring && task.recurringId) {
        const rule = recurringBlocks.find((r) => r.id === task.recurringId);
        if (rule) {
          const materialized = materializeRecurringBlock(rule, { done: markingDone });
          saveFn(targetDate, {
            ...targetEntry,
            hours: [...(targetEntry.hours || []), materialized],
          });
        }
      } else {
        const updatedHours = (targetEntry.hours || []).map((h) =>
          h.id === task.originalId ? { ...h, done: markingDone } : h
        );
        saveFn(targetDate, { ...targetEntry, hours: updatedHours });
      }
    } else {
      if (task.lessonId && task.partId) {
        const lesson = lessons.find((l) => l.id === task.lessonId);
        if (lesson && lesson.parts) {
          const updatedParts = lesson.parts.map((p) =>
            p.id === task.partId ? { ...p, watched: markingDone } : p
          );
          updateLessonParts(task.lessonId, updatedParts);
        }
      }

      const updatedSubjects = (targetEntry.subjects || []).map((s) =>
        s.id === task.originalId ? { ...s, studied: markingDone } : s
      );
      saveFn(targetDate, { ...targetEntry, subjects: updatedSubjects });
    }

    if (markingDone) {
      const todayCountable =
        targetDate === today ? getTasksForDate(today).filter((t) => !t.isBreak) : [];
      const remainingToday = todayCountable.filter((t) => !t.done && t.id !== task.id);
      const completesToday =
        targetDate === today && todayCountable.length > 0 && remainingToday.length === 0;

      const linkedLesson = task.lessonId ? lessons.find((l) => l.id === task.lessonId) : undefined;
      const completesLesson = Boolean(
        linkedLesson &&
          !linkedLesson.done &&
          linkedLesson.parts &&
          linkedLesson.parts.length > 0 &&
          linkedLesson.parts.every((p) => (p.id === task.partId ? true : p.watched))
      );

      if (completesToday) {
        triggerCompletionVfx({
          targetEl: sourceEl,
          color: '#16A34A',
          variant: 'milestone',
          title: "All Today's Tasks Complete!",
          subtitle: `${todayCountable.length} study ${todayCountable.length === 1 ? 'task' : 'tasks'} finished · ${Math.max(1, streak)}d streak`,
        });
      } else if (completesLesson && linkedLesson) {
        triggerCompletionVfx({
          targetEl: sourceEl,
          color: '#16A34A',
          variant: 'milestone',
          title: `${linkedLesson.name} Mastered!`,
          subtitle: 'All lesson parts watched · Revisits scheduled',
        });
      } else {
        triggerCompletionVfx({
          targetEl: sourceEl,
          color: task.accentColor,
          variant: 'tick',
        });
      }
    } else {
      playUiSound('tap');
      triggerHaptic('light');
    }
  };

  const handleMoveCarryOverToToday = (tasksToMove: AgendaTask[]) => {
    const saveFn = saveDailyEntry || updateDailyEntry;
    if (typeof saveFn !== 'function' || tasksToMove.length === 0) return;

    const entriesDraft: Record<string, DailyEntry> = { ...dailyEntries };
    let nextTodayEntry: DailyEntry = entriesDraft[today]
      ? {
          ...entriesDraft[today],
          hours: [...(entriesDraft[today].hours || [])],
          subjects: [...(entriesDraft[today].subjects || [])],
        }
      : {
          date: today,
          hours: [],
          subjects: [],
          teachback: '',
          notes: '',
        };

    const touchedPastDates = new Set<string>();

    for (const task of tasksToMove) {
      const pastEntry = entriesDraft[task.date];
      if (!pastEntry) continue;

      const nextStartTime = getDefaultStartTimeForDate(today, today, nextTodayEntry);

      if (task.source === 'hour') {
        const existingHour = (pastEntry.hours || []).find((h) => h.id === task.originalId);
        if (!existingHour) continue;

        entriesDraft[task.date] = {
          ...pastEntry,
          hours: (pastEntry.hours || []).filter((h) => h.id !== task.originalId),
        };
        touchedPastDates.add(task.date);

        nextTodayEntry = {
          ...nextTodayEntry,
          hours: [
            ...(nextTodayEntry.hours || []),
            {
              ...existingHour,
              id: uid(),
              startTime: nextStartTime,
              done: false,
            },
          ],
        };
      } else if (task.source === 'subject') {
        const existingSubj = (pastEntry.subjects || []).find((s) => s.id === task.originalId);
        if (!existingSubj) continue;

        entriesDraft[task.date] = {
          ...pastEntry,
          subjects: (pastEntry.subjects || []).filter((s) => s.id !== task.originalId),
        };
        touchedPastDates.add(task.date);

        nextTodayEntry = {
          ...nextTodayEntry,
          subjects: [
            ...(nextTodayEntry.subjects || []),
            {
              ...existingSubj,
              id: uid(),
              startTime: nextStartTime,
            },
          ],
        };
      }
    }

    touchedPastDates.forEach((d) => {
      saveFn(d, entriesDraft[d]);
    });
    saveFn(today, nextTodayEntry);
    showToast(
      tasksToMove.length > 1 ? `Moved ${tasksToMove.length} tasks` : 'Moved to Today'
    );
  };

  const handleDismissCarryOver = (task: AgendaTask) => {
    const pastEntry = dailyEntries[task.date];
    if (!pastEntry) return;
    playUiSound('delete');
    triggerHaptic('warning');
    if (task.source === 'hour') {
      updateEntryForDate(task.date, {
        hours: (pastEntry.hours || []).filter((h) => h.id !== task.originalId),
      });
    } else if (task.source === 'subject') {
      updateEntryForDate(task.date, {
        subjects: (pastEntry.subjects || []).filter((s) => s.id !== task.originalId),
      });
    }
    showToast('Task dismissed');
  };

  const handleReorderTimelineTask = (
    draggedTask: AgendaTask,
    newStartMinutes: number,
    swapWithTask?: AgendaTask | null
  ) => {
    const targetDate = draggedTask.date;
    const baseEntry = dailyEntries[targetDate] || {
      date: targetDate,
      hours: [],
      subjects: [],
      teachback: '',
      notes: '',
    };

    const nextDraggedStart = minutesToHHMM(newStartMinutes);
    let nextSwapStart: string | undefined;

    if (swapWithTask && swapWithTask.id !== draggedTask.id && draggedTask.startMinutes !== null) {
      if (swapWithTask.startMinutes === newStartMinutes && draggedTask.startMinutes === newStartMinutes) {
        nextSwapStart = minutesToHHMM(Math.min(23 * 60 + 45, newStartMinutes + 15));
      } else {
        nextSwapStart = minutesToHHMM(draggedTask.startMinutes);
      }
    }

    let updatedHours = [...(baseEntry.hours || [])];
    let updatedSubjects = [...(baseEntry.subjects || [])];

    const applyTimeToTask = (t: AgendaTask, timeStr: string) => {
      if (t.source === 'hour') {
        if (t.isVirtualRecurring && t.recurringId) {
          const rule = recurringBlocks.find((r) => r.id === t.recurringId);
          if (rule) {
            updatedHours.push(
              materializeRecurringBlock(rule, {
                startTime: timeStr,
                isRecurringOverride: true,
              })
            );
          }
        } else {
          updatedHours = updatedHours.map((h) =>
            h.id === t.originalId
              ? {
                  ...h,
                  startTime: timeStr,
                  ...(h.recurringId ? { isRecurringOverride: true } : {}),
                }
              : h
          );
        }
      } else if (t.source === 'subject') {
        updatedSubjects = updatedSubjects.map((s) =>
          s.id === t.originalId ? { ...s, startTime: timeStr } : s
        );
      }
    };

    applyTimeToTask(draggedTask, nextDraggedStart);
    if (swapWithTask && nextSwapStart) {
      applyTimeToTask(swapWithTask, nextSwapStart);
    }

    updateEntryForDate(targetDate, {
      hours: updatedHours,
      subjects: updatedSubjects,
    });
  };

  // Due & overdue revisits for the unified Today view
  const dueRevisits = useMemo(() => {
    return (revisits || [])
      .filter((r) => !r.done && r.date <= today && lessons.some((l) => l.id === r.lessonId))
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [revisits, today, lessons]);

  const showDueRevisitsStrip =
    (filterMode === 'today' || (filterMode === 'custom' && selectedDate === today)) &&
    dueRevisits.length > 0;

  // Unfinished non-break study tasks from previous days
  const carryOverTasks = useMemo(() => {
    const items: AgendaTask[] = [];
    const pastDates = Object.keys(dailyEntries)
      .filter((d) => d < today)
      .sort((a, b) => b.localeCompare(a));

    for (const dateStr of pastDates) {
      const dayTasks = getTasksForDate(dateStr);
      for (const t of dayTasks) {
        if (t.isBreak || t.done || t.source === 'revisit' || t.recurringId) continue;
        if (t.source === 'subject' && t.lessonId && !lessons.some((l) => l.id === t.lessonId)) {
          continue;
        }
        items.push(t);
      }
    }
    return items;
  }, [dailyEntries, recurringBlocks, today, lessons, subjects, revisits, nowMinutes]);

  const showCarryOverStrip =
    (filterMode === 'today' || (filterMode === 'custom' && selectedDate === today)) &&
    carryOverTasks.length > 0;

  const streak = useMemo(
    () => calculateStudyStreak(dailyEntries, revisits || [], today, lessons),
    [dailyEntries, revisits, today, lessons]
  );

  const handleDownloadBackup = () => {
    try {
      let customWeeklyTargets: Record<string, number> | undefined;
      try {
        const rawTargets = localStorage.getItem(CUSTOM_TARGETS_STORAGE_KEY);
        if (rawTargets) {
          const parsed = JSON.parse(rawTargets);
          if (parsed && typeof parsed === 'object') {
            customWeeklyTargets = parsed;
          }
        }
      } catch {
        // Ignore storage read errors
      }

      const payload = {
        version: 1,
        exportedAt: new Date().toISOString(),
        data: {
          subjects,
          lessons,
          revisits,
          dailyEntries,
          recurringBlocks,
          examDate,
        },
        ...(customWeeklyTargets ? { customWeeklyTargets } : {}),
      };

      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `al-study-tracker-backup-${today}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showToast('Backup downloaded');
    } catch {
      showToast('Backup failed');
    }
  };

  const handleRestoreBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const result = importState(parsed);
      if (result.ok && result.counts) {
        showToast(`Restored ${result.counts.lessons} lessons`);
      } else {
        showToast(result.error || 'Restore failed');
      }
    } catch {
      showToast('Invalid backup file');
    }
  };

  const displayedTasks = useMemo(() => {
    if (filterMode === 'today') return getTasksForDate(today);
    if (filterMode === 'tomorrow') return getTasksForDate(addDays(today, 1));
    if (filterMode === 'custom') return getTasksForDate(selectedDate);

    const upcomingTasks: AgendaTask[] = [];
    const next14Days = Array.from({ length: 14 }, (_, i) => addDays(today, i));
    const dateKeys = Array.from(
      new Set([
        ...next14Days,
        ...Object.keys(dailyEntries).filter((d) => d >= today),
      ])
    ).sort();

    dateKeys.forEach((d) => {
      const dTasks = getTasksForDate(d);
      dTasks.forEach((t) => {
        const dateObj = new Date(d.replace(/-/g, '/'));
        const dayLabel =
          d === today
            ? 'Today'
            : d === addDays(today, 1)
            ? 'Tomorrow'
            : dateObj.toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric' });
        upcomingTasks.push({
          ...t,
          subjectLabel: `${t.subjectLabel} · ${dayLabel}`,
        });
      });
    });

    return upcomingTasks;
  }, [filterMode, selectedDate, today, nowMinutes, dailyEntries, recurringBlocks, subjects, lessons, revisits]);

  const tasksToRender = useMemo(() => {
    if (!searchQuery.trim()) return displayedTasks;
    const q = searchQuery.toLowerCase();
    return displayedTasks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        (t.detail && t.detail.toLowerCase().includes(q)) ||
        t.subjectLabel.toLowerCase().includes(q) ||
        (t.duration && t.duration.toLowerCase().includes(q))
    );
  }, [displayedTasks, searchQuery]);

  const countableTasks = tasksToRender.filter((t) => !t.isBreak);
  const tasksCompletedCount = countableTasks.filter((t) => t.done).length;
  const tasksTotalCount = countableTasks.length;

  const activeDisplayDate =
    filterMode === 'tomorrow' ? addDays(today, 1) : filterMode === 'all' ? today : selectedDate;

  const activeDateObj = new Date(activeDisplayDate.replace(/-/g, '/'));
  const formattedHeaderDate =
    filterMode === 'all'
      ? 'Upcoming'
      : activeDateObj.toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        });
  const formattedHeaderDateLong =
    filterMode === 'all'
      ? 'Next 7 days & upcoming'
      : activeDateObj.toLocaleDateString('en-US', {
          weekday: 'long',
          month: 'short',
          day: 'numeric',
        });

  // 7-day Monday-Sunday week strip centered around activeDisplayDate
  const weekStripDays = useMemo(() => {
    const base = new Date(activeDisplayDate.replace(/-/g, '/'));
    const mondayOffset = -((base.getDay() + 6) % 7);
    const mondayStr = addDays(activeDisplayDate, mondayOffset);

    return Array.from({ length: 7 }, (_, i) => {
      const dateStr = addDays(mondayStr, i);
      const d = new Date(dateStr.replace(/-/g, '/'));
      return {
        dateStr,
        dayShort: d.toLocaleDateString('en-US', { weekday: 'narrow' }),
        dayNumber: d.getDate(),
        isToday: dateStr === today,
        isSelected: filterMode !== 'all' && dateStr === activeDisplayDate,
        hasTasks: hasTasksForDate(dateStr),
      };
    });
  }, [activeDisplayDate, filterMode, today, dailyEntries, recurringBlocks, revisits]);

  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    const targetDate = addTargetDate || activeTargetDate;
    const tomorrow = addDays(today, 1);
    const addedDateToast =
      targetDate === today
        ? 'Task added'
        : targetDate === tomorrow
        ? 'Added for Tomorrow'
        : `Added for ${new Date(targetDate.replace(/-/g, '/')).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
          })}`;

    if (addMode === 'task') {
      const rangeMins = getDurationMinutesFromRange(newTaskStartTime, newTaskEndTime);
      if (!newTaskTitle.trim() || rangeMins === null) return;
      const fullTaskStr = newTaskDetail.trim()
        ? `${newTaskTitle.trim()}: ${newTaskDetail.trim()}`
        : newTaskTitle.trim();

      const newHour: HourBlock = {
        id: uid(),
        task: fullTaskStr,
        done: false,
        subjectId: newTaskCategory === 'Break' ? undefined : newTaskSubjectId || undefined,
        category: newTaskCategory || undefined,
        startTime: newTaskStartTime || undefined,
        duration: formatMinutesAsDuration(rangeMins),
      };

      const baseEntry = dailyEntries[targetDate] || {
        date: targetDate,
        hours: [],
        subjects: [],
        teachback: '',
        notes: '',
      };

      updateEntryForDate(targetDate, { hours: [...(baseEntry.hours || []), newHour] });
      showToast(addedDateToast);
      setNewTaskTitle('');
      setNewTaskDetail('');
      setNewTaskSubjectId('');
      setNewTaskCategory('Study Block');
      closeOverlay();
    } else if (addMode === 'repeating') {
      const rangeMins = getDurationMinutesFromRange(newTaskStartTime, newTaskEndTime);
      if (!newTaskTitle.trim() || newRepeatDays.length === 0 || rangeMins === null) return;
      const fullTaskStr = newTaskDetail.trim()
        ? `${newTaskTitle.trim()}: ${newTaskDetail.trim()}`
        : newTaskTitle.trim();

      addRecurringBlock({
        task: fullTaskStr,
        subjectId: newTaskSubjectId || undefined,
        category: newRepeatCategory || 'Class',
        startTime: newTaskStartTime || undefined,
        duration: formatMinutesAsDuration(rangeMins),
        daysOfWeek: [...newRepeatDays],
        startDate: newRepeatStartDate || targetDate,
      });

      showToast(`Repeats ${formatWeekdaysShort(newRepeatDays)}`);
      setNewTaskTitle('');
      setNewTaskDetail('');
      setNewTaskSubjectId('');
      setNewRepeatCategory('Class');
      closeOverlay();
    } else {
      const rangeMins = getDurationMinutesFromRange(newTaskStartTime, newSubjEndTime);
      if (!newSubjId || !newLessonId || rangeMins === null) return;
      const confValue = newSubjConfidence || undefined;
      const newLog: DailySubjectLog = {
        id: uid(),
        subjectId: newSubjId,
        lessonId: newLessonId,
        partId: newPartId || undefined,
        studied: newSubjStudied,
        pastPaper: false,
        confidence: confValue,
        startTime: newTaskStartTime || undefined,
        duration: formatMinutesAsDuration(rangeMins),
      };

      const baseEntry = dailyEntries[targetDate] || {
        date: targetDate,
        hours: [],
        subjects: [],
        teachback: '',
        notes: '',
      };

      updateEntryForDate(targetDate, { subjects: [...(baseEntry.subjects || []), newLog] });

      if (newLessonId && confValue) {
        updateLesson(newLessonId, { confidence: confValue });
      }

      if (newLessonId && newPartId) {
        const lessonObj = lessons.find((l) => l.id === newLessonId);
        if (lessonObj && lessonObj.parts) {
          const updatedParts = lessonObj.parts.map((p) =>
            p.id === newPartId ? { ...p, watched: newSubjStudied } : p
          );
          updateLessonParts(newLessonId, updatedParts);
        }
      }
      showToast(addedDateToast);
      setNewSubjId('');
      setNewLessonId('');
      setNewPartId('');
      setNewSubjConfidence('');
      closeOverlay();
    }
  };

  const monthCalendarCard = (
    <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl p-4 shadow-[0_1px_2px_rgba(24,23,21,0.03)]">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-baseline gap-1.5">
          <span className="font-sans font-bold text-sm text-[#181715]">{viewingMonthName}</span>
          <span className="font-sans font-semibold text-xs text-[#78716C] tabular-nums">
            {viewingYear}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <motion.button
            type="button"
            onClick={handlePrevMonth}
            whileTap={prefersReduced ? undefined : { scale: 0.96 }}
            transition={IOS_TAP_SPRING}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] transition-colors cursor-pointer"
            aria-label="Previous month"
          >
            <ChevronLeft size={16} />
          </motion.button>
          <motion.button
            type="button"
            onClick={handleNextMonth}
            whileTap={prefersReduced ? undefined : { scale: 0.96 }}
            transition={IOS_TAP_SPRING}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] transition-colors cursor-pointer"
            aria-label="Next month"
          >
            <ChevronRight size={16} />
          </motion.button>
        </div>
      </div>

      <div className="grid grid-cols-7 text-center pb-1.5 border-b border-[#EFECE6]">
        {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((wd) => (
          <span key={wd} className="text-[11px] font-sans font-semibold text-[#78716C] py-0.5">
            {wd}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-y-1 text-center pt-2 tabular-nums">
        {calendarGridCells.map((cell) => (
          <div key={cell.dateStr} className="flex items-center justify-center">
            <motion.button
              type="button"
              onClick={() => handleSelectCalendarDate(cell.dateStr)}
              whileTap={prefersReduced ? undefined : { scale: 0.96 }}
              transition={IOS_TAP_SPRING}
              className={`w-8 h-8 rounded-full flex flex-col items-center justify-center text-xs font-sans transition-colors cursor-pointer relative select-none ${
                cell.isSelected
                  ? 'bg-[#181715] text-[#FFFDF9] font-bold'
                  : cell.isToday
                  ? 'border border-[#181715] text-[#181715] font-bold hover:bg-[#EDEAE2]'
                  : !cell.isCurrentMonth
                  ? 'text-[#B5AFA4] hover:bg-[#EDEAE2] hover:text-[#57534E]'
                  : 'text-[#181715] font-medium hover:bg-[#EDEAE2]'
              }`}
            >
              <span className={cell.hasTasks ? '-mt-0.5' : ''}>{cell.dayNumber}</span>
              {cell.hasTasks && (
                <span
                  className={`w-1 h-1 rounded-full absolute bottom-1 left-1/2 -translate-x-1/2 ${
                    cell.isSelected ? 'bg-[#FFFDF9]' : 'bg-[#181715]'
                  }`}
                />
              )}
            </motion.button>
          </div>
        ))}
      </div>
    </div>
  );

  const dueRevisitsCard = showDueRevisitsStrip && (
    <section className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl overflow-visible shadow-[0_1px_2px_rgba(24,23,21,0.03)]">
      <div className="px-4 sm:px-5 py-3 border-b border-[#EFECE6] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <RotateCcw size={15} className="text-[#181715] flex-shrink-0" />
          <h2 className="font-sans text-sm font-bold text-[#181715] m-0">
            Due for Review
          </h2>
          <span className="text-xs font-sans font-semibold text-[#78716C] tabular-nums">
            ({dueRevisits.length})
          </span>
        </div>
        {onNavigateToRevisit && (
          <button
            type="button"
            onClick={onNavigateToRevisit}
            className="inline-flex items-center gap-1 text-xs font-sans font-semibold text-[#57534E] hover:text-[#181715] transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>View all</span>
            <ArrowRight size={13} />
          </button>
        )}
      </div>

      <div className="divide-y divide-[#EFECE6]">
        {dueRevisits.slice(0, 4).map((r, idx) => {
          const isOverdue = r.date < today;
          const subject = subjects.find((s) => s.id === r.subjectId);
          const lesson = lessons.find((l) => l.id === r.lessonId);
          const accentColor = getSoftSubjectPaletteById(r.subjectId, subjects).accent;

          return (
            <StaggerItem key={r.id} index={idx}>
              <div className="px-4 sm:px-5 py-3 hover:bg-[#F6F4EF]/55 transition-colors flex items-center gap-3">
                <AppCheckbox
                  checked={false}
                  onChange={(_checked, el) => {
                    const isClearingAll = dueRevisits.length === 1;
                    updateRevisit(r.id, { done: true });
                    triggerCompletionVfx({
                      targetEl: el,
                      color: isClearingAll ? '#16A34A' : accentColor,
                      variant: isClearingAll ? 'milestone' : 'tick',
                      title: isClearingAll ? 'All Due Reviews Done!' : undefined,
                    });
                  }}
                  ariaLabel={`Complete review for ${lesson?.name || 'lesson'}`}
                  className="sk-row -ml-1 flex-shrink-0"
                  stopPropagation
                />

                <div className="flex-1 min-w-0">
                  <div className="font-sans font-semibold text-sm text-[#181715] leading-snug break-words">
                    {lesson?.name || 'Lesson Revisit'}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap mt-0.5 text-xs font-sans text-[#78716C] tabular-nums">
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
                    {isOverdue ? (
                      <span className="inline-flex items-center gap-1 text-[#DC2626] font-semibold">
                        <AlertCircle size={12} />
                        <span>Overdue</span>
                      </span>
                    ) : (
                      <span className="text-[#181715] font-semibold">Due today</span>
                    )}
                  </div>
                </div>
              </div>
            </StaggerItem>
          );
        })}
      </div>
    </section>
  );

  const visibleCarryOverTasks = showAllCarryOver ? carryOverTasks : carryOverTasks.slice(0, 4);

  const carryOverCard = showCarryOverStrip && (
    <section className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl overflow-visible shadow-[0_1px_2px_rgba(24,23,21,0.03)]">
      <div className="px-4 sm:px-5 py-3 border-b border-[#EFECE6] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Clock size={15} className="text-[#D97706] flex-shrink-0" />
          <h2 className="font-sans text-sm font-bold text-[#181715] m-0 truncate">
            Carry-Over
          </h2>
          <span className="text-xs font-sans font-semibold text-[#78716C] tabular-nums">
            ({carryOverTasks.length})
          </span>
        </div>

        <AppButton
          variant="secondary"
          onClick={() => handleMoveCarryOverToToday(carryOverTasks)}
          className="sk-header flex-shrink-0"
        >
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span>{carryOverTasks.length > 1 ? 'Move all' : 'Move to Today'}</span>
            <ArrowRight size={13} />
          </span>
        </AppButton>
      </div>

      <div className="divide-y divide-[#EFECE6]">
        {visibleCarryOverTasks.map((task, idx) => {
          const missedDateLabel = new Date(task.date.replace(/-/g, '/')).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
          });

          return (
            <StaggerItem key={task.id} index={idx}>
              <div className="px-4 sm:px-5 py-3 hover:bg-[#F6F4EF]/55 transition-colors flex items-center gap-2.5 sm:gap-3">
                <AppCheckbox
                  checked={false}
                  onChange={() => handleToggleTask(task)}
                  ariaLabel={`Mark ${task.title} complete`}
                  title="Mark complete"
                  className="sk-row -ml-1 flex-shrink-0"
                  stopPropagation
                />

                <div className="flex-1 min-w-0">
                  <div className="font-sans font-semibold text-sm text-[#181715] leading-snug break-words">
                    {task.title}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap mt-0.5 text-xs font-sans text-[#78716C] tabular-nums">
                    <span
                      className="inline-flex items-center gap-1.5 font-semibold"
                      style={{ color: task.accentColor }}
                    >
                      <span
                        className="w-2 h-2 rounded-[3px] flex-shrink-0"
                        style={{ backgroundColor: task.accentColor }}
                        aria-hidden="true"
                      />
                      <span>{task.subjectLabel}</span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#D97706] font-semibold">{missedDateLabel}</span>
                    {task.duration && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{task.duration}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <AppButton
                    variant="secondary"
                    onClick={() => handleMoveCarryOverToToday([task])}
                    title="Move to Today's schedule"
                    className="sk-header"
                  >
                    Move
                  </AppButton>
                  <motion.button
                    type="button"
                    onClick={() => handleDismissCarryOver(task)}
                    whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                    transition={IOS_TAP_SPRING}
                    aria-label={`Dismiss ${task.title}`}
                    title="Dismiss missed task"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-[#A8A29E] hover:text-[#DC2626] hover:bg-[#DC2626]/8 transition-colors cursor-pointer"
                  >
                    <X size={15} />
                  </motion.button>
                </div>
              </div>
            </StaggerItem>
          );
        })}
      </div>

      {carryOverTasks.length > 4 && (
        <motion.button
          type="button"
          onClick={() => setShowAllCarryOver((prev) => !prev)}
          whileTap={prefersReduced ? undefined : { scale: 0.96 }}
          transition={IOS_TAP_SPRING}
          className="w-full py-2.5 border-t border-[#EFECE6] text-xs font-sans font-semibold text-[#57534E] hover:text-[#181715] hover:bg-[#F6F4EF]/60 transition-colors cursor-pointer"
        >
          {showAllCarryOver ? 'Show fewer' : `Show all ${carryOverTasks.length} unfinished tasks`}
        </motion.button>
      )}
    </section>
  );

  return (
    <div className="flex flex-col gap-3.5 sm:gap-4.5">
      {/* Top Workspace Strip: Date Summary, Segmented Switcher & Tools Menu */}
      <div className="flex flex-col gap-2.5 sm:gap-3">
        <div className="flex items-center justify-between gap-2 py-0.5">
          <div className="min-w-0">
            <div className="font-sans text-[15px] sm:text-[17px] font-bold text-[#181715] tracking-tight leading-tight truncate">
              <span className="sm:hidden">{formattedHeaderDate}</span>
              <span className="hidden sm:inline">{formattedHeaderDateLong}</span>
            </div>
            <div className="text-[12px] sm:text-[12.5px] font-sans font-medium text-[#78716C] tabular-nums mt-0.5 leading-tight truncate">
              {tasksTotalCount > 0 ? (
                <>
                  <RollingNumber value={tasksCompletedCount} />/
                  <RollingNumber value={tasksTotalCount} /> done ·{' '}
                </>
              ) : null}
              <RollingNumber value={streak} suffix="d streak" />
            </div>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            {/* Segmented View Filter */}
            <AppSegmentedControl
              label="Agenda view"
              value={filterMode === 'custom' ? '' : filterMode}
              onChange={(nextId) => {
                if (nextId === 'today') {
                  setSelectedDate(today);
                  setFilterMode('today');
                } else if (nextId === 'tomorrow') {
                  setSelectedDate(addDays(today, 1));
                  setFilterMode('tomorrow');
                } else if (nextId === 'all') {
                  setFilterMode('all');
                }
              }}
              options={[
                { id: 'today', label: 'Today' },
                { id: 'tomorrow', label: 'Tomorrow' },
                { id: 'all', label: 'Upcoming' },
              ]}
            />

            {/* Desktop Utility Icon Actions */}
            <div className="hidden lg:flex items-center gap-1">
              <motion.button
                type="button"
                onClick={() => {
                  playUiSound(isSearchOpen ? 'close' : 'open');
                  triggerHaptic('light');
                  if (isSearchOpen) closeOverlay();
                  else openOverlay('calendar-search');
                }}
                whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                transition={IOS_TAP_SPRING}
                className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                  isSearchOpen
                    ? 'bg-[#181715] text-[#FFFDF9] border-[#181715]'
                    : 'bg-[#FFFDF9] text-[#57534E] border-[#E4E0D8] hover:text-[#181715] hover:bg-[#EDEAE2]'
                }`}
                title="Search tasks"
                aria-label="Search tasks"
              >
                <Search size={16} />
              </motion.button>

              <motion.button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  openOverlay('calendar-notes');
                }}
                whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                transition={IOS_TAP_SPRING}
                className="w-9 h-9 rounded-xl border bg-[#FFFDF9] text-[#57534E] border-[#E4E0D8] hover:text-[#181715] hover:bg-[#EDEAE2] flex items-center justify-center transition-colors cursor-pointer"
                title="Daily Reflections"
                aria-label="Daily Reflections"
              >
                <PenTool size={16} />
              </motion.button>

              <motion.button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  openOverlay('calendar-backup');
                }}
                whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                transition={IOS_TAP_SPRING}
                className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                  isBackupModalOpen
                    ? 'bg-[#181715] text-[#FFFDF9] border-[#181715]'
                    : 'bg-[#FFFDF9] text-[#57534E] border-[#E4E0D8] hover:text-[#181715] hover:bg-[#EDEAE2]'
                }`}
                title="Backup & Restore"
                aria-label="Backup & Restore"
              >
                <Download size={16} />
              </motion.button>

              <motion.button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  openOverlay('calendar-tools');
                }}
                whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                transition={IOS_TAP_SPRING}
                className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                  isToolsMenuOpen
                    ? 'bg-[#181715] text-[#FFFDF9] border-[#181715]'
                    : 'bg-[#FFFDF9] text-[#57534E] border-[#E4E0D8] hover:text-[#181715] hover:bg-[#EDEAE2]'
                }`}
                title="Effects & Sound"
                aria-label="Effects & Sound"
              >
                <SlidersHorizontal size={16} />
              </motion.button>
            </div>

            {/* Mobile / Tablet Overflow Tools Button */}
            <motion.button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                openOverlay('calendar-tools');
              }}
              whileTap={prefersReduced ? undefined : { scale: 0.96 }}
              transition={IOS_TAP_SPRING}
              className={`lg:hidden w-[38px] h-[38px] rounded-[14px] border flex items-center justify-center flex-shrink-0 transition-colors cursor-pointer ${
                isToolsMenuOpen || isSearchOpen || isBackupModalOpen
                  ? 'bg-[#181715] text-[#FFFDF9] border-[#181715]'
                  : 'bg-[#FFFDF9] text-[#44403C] border-[#DFDAD0] hover:text-[#181715] hover:bg-[#EDEAE2]'
              }`}
              title="Tools & Calendar options"
              aria-label="Tools & Calendar options"
            >
              <MoreHorizontal size={17} strokeWidth={2.2} />
            </motion.button>
          </div>
        </div>

        {/* Collapsible Search Input */}
        <SmoothAccordion isOpen={isSearchOpen}>
          <div className="flex items-center gap-2 py-1">
            <AppInput
              label="Search"
              type="search"
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search tasks, lessons, or subjects..."
              autoFocus
              className="sk-block flex-1"
            />
            <button
              type="button"
              onClick={() => (searchQuery ? setSearchQuery('') : closeOverlay())}
              className="w-9 h-9 rounded-xl flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] cursor-pointer flex-shrink-0"
              aria-label={searchQuery ? 'Clear search' : 'Close search'}
            >
              <X size={16} />
            </button>
          </div>
        </SmoothAccordion>

        {/* Frameless Editorial 7-Day Week Strip */}
        <div className="space-y-2.5 pt-0.5">
          <div className="px-0.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={handleToggleMonthGrid}
                aria-expanded={isMonthGridExpanded}
                className="lg:pointer-events-none lg:cursor-default inline-flex items-center gap-1.5 text-[17px] font-sans font-bold text-[#181715] tracking-tight hover:text-[#57534E] transition-colors cursor-pointer"
              >
                <span>
                  {viewingMonthName}{' '}
                  <span className="font-bold text-[#181715] tabular-nums">{viewingYear}</span>
                </span>
                <ChevronDown
                  size={15}
                  strokeWidth={2.2}
                  className={`lg:hidden text-[#57534E] transition-transform duration-200 ${
                    isMonthGridExpanded ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {activeDisplayDate !== today && filterMode !== 'all' && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDate(today);
                    setFilterMode('today');
                  }}
                  className="text-xs font-sans font-semibold text-[#57534E] hover:text-[#181715] underline underline-offset-2 cursor-pointer"
                >
                  Today
                </button>
              )}
            </div>

            <div className="flex items-center gap-1">
              <motion.button
                type="button"
                onClick={() => handleShiftWeek(-7)}
                whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                transition={IOS_TAP_SPRING}
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EAE6DC] transition-colors cursor-pointer"
                aria-label="Previous week"
                title="Previous week"
              >
                <ChevronLeft size={16} />
              </motion.button>
              <motion.button
                type="button"
                onClick={() => handleShiftWeek(7)}
                whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                transition={IOS_TAP_SPRING}
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EAE6DC] transition-colors cursor-pointer"
                aria-label="Next week"
                title="Next week"
              >
                <ChevronRight size={16} />
              </motion.button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1">
            {weekStripDays.map((day) => (
              <motion.button
                key={day.dateStr}
                type="button"
                onClick={() => handleSelectCalendarDate(day.dateStr)}
                whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                transition={IOS_TAP_SPRING}
                className={`min-h-[56px] py-2 rounded-[14px] flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer select-none ${
                  day.isSelected
                    ? 'bg-[#181715] text-[#FFFDF9] shadow-[0_6px_14px_-6px_rgba(24,23,21,0.34)]'
                    : day.isToday
                    ? 'bg-[#E8E4DA] text-[#181715]'
                    : 'text-[#57534E] hover:bg-[#EDEAE2]/80 hover:text-[#181715]'
                }`}
              >
                <span
                  className={`text-[11px] font-sans font-medium leading-none ${
                    day.isSelected ? 'text-[#FFFDF9]/75' : 'text-[#78716C]'
                  }`}
                >
                  {day.dayShort}
                </span>
                <span className="text-[15px] font-sans font-bold tabular-nums leading-none">
                  {day.dayNumber}
                </span>
                <span
                  className={`w-1 h-1 rounded-full ${
                    day.hasTasks
                      ? day.isSelected
                        ? 'bg-[#FFFDF9]'
                        : 'bg-[#181715]/70'
                      : 'bg-transparent'
                  }`}
                />
              </motion.button>
            ))}
          </div>
        </div>
      </div>

      {/* Responsive 2-Column Workspace Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
        {/* Mobile Collapsible Month Picker */}
        <div className="lg:hidden">
          <SmoothAccordion isOpen={isMonthGridExpanded}>
            {monthCalendarCard}
          </SmoothAccordion>
        </div>

        {/* Left Column: Desktop Month Picker + Reflections Preview */}
        <div className="hidden lg:flex lg:col-span-5 xl:col-span-4 flex-col gap-4">
          {monthCalendarCard}

          {/* Desktop Reflections Card */}
          <div className="hidden lg:flex flex-col gap-3 bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl p-4 shadow-[0_1px_2px_rgba(24,23,21,0.03)]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <PenTool size={14} className="text-[#181715]" />
                <h3 className="font-sans text-sm font-bold text-[#181715] m-0">
                  Daily Reflections
                </h3>
              </div>
              <button
                type="button"
                onClick={() => openOverlay('calendar-notes')}
                className="text-xs font-sans font-semibold text-[#57534E] hover:text-[#181715] cursor-pointer"
              >
                Edit
              </button>
            </div>

            {currentTargetEntry.teachback || currentTargetEntry.notes ? (
              <p className="text-xs font-sans text-[#57534E] leading-relaxed line-clamp-3 m-0">
                {currentTargetEntry.teachback || currentTargetEntry.notes}
              </p>
            ) : (
              <p className="text-xs font-sans text-[#78716C] leading-relaxed m-0">
                Summarize what you learned today or log mistakes to revisit.
              </p>
            )}
          </div>
        </div>

        {/* Right / Main Column: Carry-Over + Unified Due for Review + Agenda */}
        <div className="lg:col-span-7 xl:col-span-8 flex flex-col gap-4 sm:gap-5 min-w-0">
          {carryOverCard}
          {dueRevisitsCard}

          {tasksToRender.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#D6D1C7] p-7 sm:p-10 text-center bg-[#FFFDF9] flex flex-col items-center justify-center">
              <div className="w-11 h-11 mb-3 rounded-xl bg-[#F6F4EF] border border-[#E4E0D8] flex items-center justify-center text-[#78716C]">
                <CalendarIcon size={20} />
              </div>
              <h3 className="font-sans text-sm font-bold text-[#181715] m-0">
                {searchQuery.trim()
                  ? 'No matching tasks'
                  : filterMode === 'tomorrow'
                  ? 'Nothing planned for tomorrow'
                  : filterMode === 'all'
                  ? 'No upcoming tasks'
                  : filterMode === 'custom' && selectedDate !== today
                  ? `Nothing planned for ${activeDateObj.toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                    })}`
                  : 'Nothing planned for today'}
              </h3>
              <p className="font-sans text-xs text-[#78716C] mt-1 mb-4 max-w-[260px]">
                {searchQuery.trim()
                  ? 'Try a different search keyword or clear the filter.'
                  : 'Schedule a lesson part or study block to build your day.'}
              </p>
              {!searchQuery.trim() && (
                <AppButton
                  onClick={() => openOverlay('calendar-add-task')}
                  className="sk-compact sk-primary-solid"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Plus size={14} strokeWidth={2.4} />
                    <span>Add Task</span>
                  </span>
                </AppButton>
              )}
            </div>
          ) : filterMode !== 'all' && !searchQuery.trim() ? (
            (() => {
              const timedTasks = tasksToRender.filter((t) => t.startMinutes !== null);
              const unscheduledTasks = tasksToRender.filter((t) => t.startMinutes === null);
              const isViewingToday = activeTargetDate === today;
              const nonBreakTasks = tasksToRender.filter((t) => !t.isBreak);
              const unfinishedTimed = nonBreakTasks
                .filter((t) => !t.done && t.startMinutes !== null)
                .sort((a, b) => (a.startMinutes ?? 0) - (b.startMinutes ?? 0));
              const nextTask =
                unfinishedTimed[0] ?? nonBreakTasks.find((t) => !t.done) ?? null;
              const nextTaskStartLabel = nextTask
                ? nextTask.timeRangeLabel?.split('–')[0]?.trim() ||
                  nextTask.timeRangeLabel ||
                  nextTask.startTime ||
                  'Unscheduled'
                : '';

              return (
                <section className="flex flex-col gap-3">
                  {/* Single compact dark photo "Next up" card above the timeline */}
                  {nonBreakTasks.length > 0 && (
                    <div className="relative rounded-2xl overflow-hidden bg-[#1D201B] text-[#FFFDF9] px-4 py-3.5 shadow-[0_10px_24px_-14px_rgba(24,23,21,0.36)]">
                      <CrispPhotoBackdrop objectPosition="center 52%" />
                      <div className="relative z-10 min-w-0">
                        <div className="text-[11px] font-sans font-medium text-[#FFFDF9]/75 leading-none">
                          Next up
                        </div>
                        {nextTask ? (
                          <>
                            <div className="mt-1.5 font-sans text-sm sm:text-[15px] font-bold text-[#FFFDF9] leading-snug truncate">
                              {nextTask.title}
                            </div>
                            <div className="mt-1 flex items-center gap-1.5 text-xs font-sans text-[#FFFDF9]/80 tabular-nums truncate">
                              <span className="truncate">{nextTask.subjectLabel}</span>
                              <span aria-hidden="true" className="opacity-60">
                                ·
                              </span>
                              <span className="whitespace-nowrap">{nextTaskStartLabel}</span>
                            </div>
                          </>
                        ) : (
                          <div className="mt-1.5 font-sans text-sm sm:text-[15px] font-bold text-[#FFFDF9] leading-snug">
                            All done for today
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between px-1 select-none">
                    <h2 className="font-sans font-bold text-xs uppercase tracking-wider text-[#78716C] m-0">
                      Schedule
                    </h2>
                    {tasksTotalCount > 0 && (
                      <span className="text-xs font-sans font-semibold text-[#78716C] tabular-nums">
                        <RollingNumber value={tasksCompletedCount} />/
                        <RollingNumber value={tasksTotalCount} />
                      </span>
                    )}
                  </div>

                  {unscheduledTasks.length > 0 && (
                    <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl overflow-visible shadow-[0_1px_2px_rgba(24,23,21,0.03)]">
                      <div className="px-4 sm:px-5 py-2.5 border-b border-[#EFECE6] flex items-center justify-between gap-2 bg-[#F6F4EF]/60 rounded-t-2xl">
                        <div className="flex items-center gap-1.5 text-xs font-sans font-semibold text-[#57534E]">
                          <Clock size={13} className="text-[#78716C]" />
                          <span>Unscheduled</span>
                        </div>
                        <span className="text-[11px] font-sans text-[#78716C]">
                          Tap ··· to set a time
                        </span>
                      </div>
                      <div className="divide-y divide-[#EFECE6]">
                        {unscheduledTasks.map((task, idx) => (
                          <StaggerItem key={task.id} index={idx}>
                            <AgendaTaskRow
                              task={task}
                              onToggle={handleToggleTask}
                              onLongPress={handleTaskLongPress}
                            />
                          </StaggerItem>
                        ))}
                      </div>
                    </div>
                  )}

                  {timedTasks.length > 0 && (
                    <DayTimelineView
                      tasks={timedTasks}
                      isViewingToday={isViewingToday}
                      nowMinutes={nowMinutes}
                      onToggle={handleToggleTask}
                      onOpenMenu={handleTaskLongPress}
                      onReorderTaskTime={handleReorderTimelineTask}
                    />
                  )}
                </section>
              );
            })()
          ) : (
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-1 select-none">
                <h2 className="font-sans font-bold text-xs uppercase tracking-wider text-[#78716C] m-0">
                  Agenda
                </h2>
                {tasksTotalCount > 0 && (
                  <span className="text-xs font-sans font-semibold text-[#78716C] tabular-nums">
                    <RollingNumber value={tasksCompletedCount} />/
                    <RollingNumber value={tasksTotalCount} />
                  </span>
                )}
              </div>

              <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl overflow-visible divide-y divide-[#EFECE6] shadow-[0_1px_2px_rgba(24,23,21,0.03)]">
                {tasksToRender.map((task, idx) => (
                  <StaggerItem key={task.id} index={idx}>
                    <AgendaTaskRow
                      task={task}
                      onToggle={handleToggleTask}
                      onLongPress={handleTaskLongPress}
                    />
                  </StaggerItem>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Today Tools & Effects Preferences Sheet */}
      <SpringModal
        isOpen={isToolsMenuOpen}
        onClose={closeOverlay}
        panelClassName="bg-[#FFFDF9] rounded-t-3xl sm:rounded-3xl shadow-2xl border border-[#E4E0D8] w-full sm:max-w-sm p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-6 max-h-[90dvh] overflow-y-auto"
      >
        <div className="flex items-center justify-between pb-3 mb-3 border-b border-[#EFECE6]">
          <div>
            <h3 className="font-sans text-base font-extrabold text-[#181715] m-0">
              Today Tools
            </h3>
            <p className="text-xs font-sans text-[#78716C] m-0 mt-0.5">
              Sound, haptics &amp; agenda utilities
            </p>
          </div>
          <motion.button
            type="button"
            onClick={closeOverlay}
            whileTap={prefersReduced ? undefined : { scale: 0.96 }}
            transition={IOS_TAP_SPRING}
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] cursor-pointer"
            aria-label="Close"
          >
            <X size={18} />
          </motion.button>
        </div>

        <div className="flex flex-col gap-2">
          <motion.button
            type="button"
            onClick={() => {
              playUiSound('tap');
              triggerHaptic('light');
              openOverlay('calendar-search');
            }}
            whileTap={prefersReduced ? undefined : { scale: 0.96 }}
            transition={IOS_TAP_SPRING}
            className="lg:hidden w-full min-h-[52px] flex items-center gap-3 p-3 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] hover:bg-[#F6F4EF] hover:border-[#181715] text-left transition-colors cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl bg-[#F6F4EF] border border-[#E4E0D8] text-[#181715] flex items-center justify-center flex-shrink-0">
              <Search size={16} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-sans font-bold text-sm text-[#181715]">Search Tasks</div>
              <div className="text-xs font-sans text-[#78716C]">
                Filter today&apos;s agenda by title or subject
              </div>
            </div>
          </motion.button>

          <motion.button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              openOverlay('calendar-notes');
            }}
            whileTap={prefersReduced ? undefined : { scale: 0.96 }}
            transition={IOS_TAP_SPRING}
            className="lg:hidden w-full min-h-[52px] flex items-center gap-3 p-3 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] hover:bg-[#F6F4EF] hover:border-[#181715] text-left transition-colors cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl bg-[#F6F4EF] border border-[#E4E0D8] text-[#181715] flex items-center justify-center flex-shrink-0">
              <PenTool size={16} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-sans font-bold text-sm text-[#181715]">
                Daily Reflections
              </div>
              <div className="text-xs font-sans text-[#78716C] truncate">
                {currentTargetEntry.teachback || currentTargetEntry.notes
                  ? currentTargetEntry.teachback || currentTargetEntry.notes
                  : 'Teach-back summary & mistake log'}
              </div>
            </div>
          </motion.button>

          <div className="w-full min-h-[52px] flex items-center gap-3 p-3 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9]">
            <div className="w-9 h-9 rounded-xl bg-[#F6F4EF] border border-[#E4E0D8] text-[#181715] flex items-center justify-center flex-shrink-0">
              {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-sans font-bold text-sm text-[#181715]">
                Sound Effects
              </div>
              <div className="text-xs font-sans text-[#78716C]">
                {soundEnabled
                  ? 'On · Marimba chimes & tactile clicks'
                  : 'Muted · Visual & haptic feedback only'}
              </div>
            </div>
            <AppSwitch
              checked={soundEnabled}
              onToggle={toggleSound}
              ariaLabel="Toggle sound effects"
            />
          </div>

          <div className="w-full min-h-[52px] flex items-center gap-3 p-3 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9]">
            <div className="w-9 h-9 rounded-xl bg-[#F6F4EF] border border-[#E4E0D8] text-[#181715] flex items-center justify-center flex-shrink-0">
              <Smartphone size={16} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-sans font-bold text-sm text-[#181715]">
                Haptic Vibrations
              </div>
              <div className="text-xs font-sans text-[#78716C]">
                {hapticsEnabled
                  ? 'On · Tactile taps, snaps & completions'
                  : 'Off · No device vibration'}
              </div>
            </div>
            <AppSwitch
              checked={hapticsEnabled}
              onToggle={toggleHaptics}
              ariaLabel="Toggle haptic vibrations"
            />
          </div>

          <motion.button
            type="button"
            onClick={() => {
              handleToggleMonthGrid();
              closeOverlay();
            }}
            whileTap={prefersReduced ? undefined : { scale: 0.96 }}
            transition={IOS_TAP_SPRING}
            className="lg:hidden w-full min-h-[52px] flex items-center gap-3 p-3 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] hover:bg-[#F6F4EF] hover:border-[#181715] text-left transition-colors cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl bg-[#F6F4EF] border border-[#E4E0D8] text-[#181715] flex items-center justify-center flex-shrink-0">
              <ChevronDown
                size={16}
                className={isMonthGridExpanded ? 'rotate-180' : ''}
              />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-sans font-bold text-sm text-[#181715]">
                {isMonthGridExpanded ? 'Hide Month Calendar' : 'Show Month Calendar'}
              </div>
              <div className="text-xs font-sans text-[#78716C]">
                Jump to any day in {viewingMonthName} {viewingYear}
              </div>
            </div>
          </motion.button>

          <motion.button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              openOverlay('calendar-backup');
            }}
            whileTap={prefersReduced ? undefined : { scale: 0.96 }}
            transition={IOS_TAP_SPRING}
            className="lg:hidden w-full min-h-[52px] flex items-center gap-3 p-3 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] hover:bg-[#F6F4EF] hover:border-[#181715] text-left transition-colors cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl bg-[#F6F4EF] border border-[#E4E0D8] text-[#181715] flex items-center justify-center flex-shrink-0">
              <Download size={16} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-sans font-bold text-sm text-[#181715]">
                Backup &amp; Restore
              </div>
              <div className="text-xs font-sans text-[#78716C]">
                Export or restore your study data (.json)
              </div>
            </div>
          </motion.button>
        </div>
      </SpringModal>

      {/* Backup & Restore Modal */}
      <SpringModal
        isOpen={isBackupModalOpen}
        onClose={closeOverlay}
        panelClassName="bg-[#FFFDF9] rounded-t-3xl sm:rounded-3xl shadow-2xl border border-[#E4E0D8] w-full sm:max-w-md p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-6 flex flex-col max-h-[90dvh] overflow-y-auto"
      >
        <div className="flex justify-between items-center pb-3 mb-4 border-b border-[#EFECE6]">
          <div>
            <h3 className="font-sans text-lg font-extrabold text-[#181715] m-0">
              Backup &amp; Restore
            </h3>
            <p className="text-xs font-sans text-[#78716C] mt-0.5 m-0">
              Save a copy of your study data or restore from a file
            </p>
          </div>
          <motion.button
            type="button"
            onClick={closeOverlay}
            whileTap={prefersReduced ? undefined : { scale: 0.96 }}
            transition={IOS_TAP_SPRING}
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] cursor-pointer"
            aria-label="Close"
          >
            <X size={18} />
          </motion.button>
        </div>

        <div className="space-y-4">
          {/* Current Stored Data Snapshot */}
          <div className="bg-[#F6F4EF] border border-[#E4E0D8] rounded-xl px-4 py-3 flex items-center justify-between gap-3">
            <span className="text-xs font-sans font-semibold text-[#57534E]">
              Stored on this device
            </span>
            <span className="text-xs font-sans font-bold text-[#181715] tabular-nums">
              {subjects.length} {subjects.length === 1 ? 'subject' : 'subjects'} ·{' '}
              {lessons.length} {lessons.length === 1 ? 'lesson' : 'lessons'} ·{' '}
              {Object.keys(dailyEntries).length}d logged
            </span>
          </div>

          <div className="flex flex-col gap-3">
            <AppButton
              onClick={handleDownloadBackup}
              className="sk-full sk-primary-solid"
            >
              <span className="inline-flex items-center justify-center gap-2">
                <Download size={16} />
                <span>Download Backup (.json)</span>
              </span>
            </AppButton>

            <input
              ref={backupFileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleRestoreBackupFile}
              className="hidden"
            />

            <AppButton
              variant="secondary"
              onClick={() => backupFileInputRef.current?.click()}
              className="sk-full"
            >
              <span className="inline-flex items-center justify-center gap-2">
                <Upload size={16} />
                <span>Restore from File (.json)</span>
              </span>
            </AppButton>
          </div>

          <p className="text-[11px] font-sans text-[#78716C] leading-relaxed m-0">
            Restoring replaces current subjects, lessons, schedules, and revisits with the contents of your backup file.
          </p>
        </div>
      </SpringModal>

      {/* Daily Reflections Modal */}
      <SpringModal
        isOpen={isNotesModalOpen}
        onClose={closeOverlay}
        panelClassName="bg-[#FFFDF9] rounded-t-3xl sm:rounded-3xl shadow-2xl border border-[#E4E0D8] w-full sm:max-w-md p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-6 flex flex-col max-h-[90dvh] overflow-y-auto"
      >
        <div className="flex justify-between items-center mb-4">
          <div className="flex items-center gap-2">
            <PenTool size={17} className="text-[#181715]" />
            <h3 className="font-sans text-lg font-extrabold text-[#181715] m-0">
              Daily Reflections
            </h3>
          </div>
          <motion.button
            type="button"
            onClick={closeOverlay}
            whileTap={prefersReduced ? undefined : { scale: 0.96 }}
            transition={IOS_TAP_SPRING}
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] cursor-pointer"
            aria-label="Close"
          >
            <X size={18} />
          </motion.button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-[11px] font-sans font-bold text-[#78716C] uppercase tracking-wider mb-1.5">
              Teach-back Summary
            </label>
            <textarea
              value={currentTargetEntry.teachback || ''}
              onChange={(e) => updateEntryForDate(activeTargetDate, { teachback: e.target.value })}
              placeholder="Explain today's core concept in your own words (Feynman technique)..."
              rows={4}
              className="w-full bg-[#F6F4EF] border border-[#E4E0D8] rounded-xl p-3 text-sm focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none resize-none text-[#181715]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-sans font-bold text-[#78716C] uppercase tracking-wider mb-1.5">
              Personal Notes / Mistake Log
            </label>
            <textarea
              value={currentTargetEntry.notes || ''}
              onChange={(e) => updateEntryForDate(activeTargetDate, { notes: e.target.value })}
              placeholder="What went well? What needs more attention tomorrow?"
              rows={3}
              className="w-full bg-[#F6F4EF] border border-[#E4E0D8] rounded-xl p-3 text-sm focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none resize-none text-[#181715]"
            />
          </div>
        </div>

        <div className="mt-6">
          <AppButton
            onClick={() => {
              showToast('Reflections saved');
              closeOverlay();
            }}
            className="sk-full sk-primary-solid"
          >
            Done
          </AppButton>
        </div>
      </SpringModal>

      {/* Full-Screen Tap-First Add Task Composer */}
      <AddTaskComposer
        isOpen={isAddModalOpen}
        onClose={closeOverlay}
        today={today}
        targetDate={addTargetDate}
        onChangeTargetDate={(nextDate) => {
          setAddTargetDate(nextDate);
          setNewRepeatStartDate(nextDate);
          if (!manualAddTimeRef.current) {
            const nextDefaultStart = getDefaultStartTimeForDate(
              nextDate,
              today,
              dailyEntries[nextDate]
            );
            setNewTaskStartTime(nextDefaultStart);
            setNewTaskEndTime(
              shiftHHMM(
                nextDefaultStart,
                addMode === 'repeating' ? 60 : newTaskCategory === 'Break' ? 15 : 50
              )
            );
            const subjMins =
              videoLookupState.status === 'ready' ? videoLookupState.minutes : 45;
            setNewSubjEndTime(shiftHHMM(nextDefaultStart, subjMins));
          }
        }}
        addMode={addMode}
        onChangeAddMode={(nextMode) => {
          setAddMode(nextMode);
          if (nextMode === 'task' || nextMode === 'repeating') {
            cancelPendingVideoLookup();
            if (nextMode === 'repeating') {
              if (newRepeatDays.length === 0) {
                setNewRepeatDays([getWeekdayFromDateStr(addTargetDate)]);
              }
              if (!manualAddTimeRef.current) {
                setNewTaskEndTime(shiftHHMM(newTaskStartTime, 60));
              }
            } else if (!manualAddTimeRef.current) {
              setNewTaskEndTime(
                shiftHHMM(newTaskStartTime, newTaskCategory === 'Break' ? 15 : 50)
              );
            }
          } else if (newLessonId && newPartId) {
            const lessonObj = lessonsRef.current.find((l) => l.id === newLessonId);
            const partObj = lessonObj?.parts?.find((p) => p.id === newPartId);
            resolveVideoDurationForPart(newLessonId, partObj, 'add');
          }
        }}
        subjects={subjects}
        lessons={lessons}
        newTaskTitle={newTaskTitle}
        setNewTaskTitle={setNewTaskTitle}
        newTaskDetail={newTaskDetail}
        setNewTaskDetail={setNewTaskDetail}
        newTaskSubjectId={newTaskSubjectId}
        setNewTaskSubjectId={setNewTaskSubjectId}
        newTaskCategory={newTaskCategory}
        setNewTaskCategory={setNewTaskCategory}
        newRepeatCategory={newRepeatCategory}
        setNewRepeatCategory={setNewRepeatCategory}
        newRepeatDays={newRepeatDays}
        setNewRepeatDays={setNewRepeatDays}
        newRepeatStartDate={newRepeatStartDate}
        setNewRepeatStartDate={setNewRepeatStartDate}
        newTaskStartTime={newTaskStartTime}
        onChangeStartTime={(nextStart) => {
          manualAddTimeRef.current = true;
          setNewTaskStartTime(nextStart);
          if (addMode === 'subject') {
            setNewSubjEndTime(
              preserveDurationOnStartShift(
                nextStart,
                newTaskStartTime,
                newSubjEndTime,
                45
              )
            );
          } else {
            setNewTaskEndTime(
              preserveDurationOnStartShift(
                nextStart,
                newTaskStartTime,
                newTaskEndTime,
                addMode === 'repeating' ? 60 : newTaskCategory === 'Break' ? 15 : 50
              )
            );
          }
        }}
        newTaskEndTime={newTaskEndTime}
        onChangeTaskEndTime={(nextEnd) => {
          manualAddTimeRef.current = true;
          setNewTaskEndTime(nextEnd);
        }}
        onApplyDurationPreset={(mins) => {
          manualAddTimeRef.current = true;
          const nextEnd = shiftHHMM(newTaskStartTime, mins);
          if (addMode === 'subject') {
            manualEndOverrideRef.current = true;
            setNewSubjEndTime(nextEnd);
          } else {
            setNewTaskEndTime(nextEnd);
          }
        }}
        newSubjId={newSubjId}
        onSelectLessonSubject={(sId) => {
          setNewSubjId(sId);
          setNewLessonId('');
          setNewPartId('');
          cancelPendingVideoLookup();
          if (!manualAddTimeRef.current) {
            setNewSubjEndTime(shiftHHMM(newTaskStartTime, 45));
          }
        }}
        newLessonId={newLessonId}
        onSelectLesson={(lId) => {
          setNewLessonId(lId);
          const chosen = lessons.find((l) => l.id === lId);
          const parts = chosen?.parts || [];
          const firstUnwatched = parts.find((p) => !p.watched);
          const initialPart = firstUnwatched || parts[0];
          const initialPartId = initialPart ? initialPart.id : '';
          setNewPartId(initialPartId);
          setNewSubjStudied(initialPart ? !!initialPart.watched : false);
          setNewSubjConfidence(chosen?.confidence || '');
          resolveVideoDurationForPart(lId, initialPart, 'add', {
            fallbackToDefaultEnd: true,
          });
        }}
        newPartId={newPartId}
        onSelectPart={(pId) => {
          setNewPartId(pId);
          const chosen = lessons.find((l) => l.id === newLessonId);
          const pObj = (chosen?.parts || []).find((p) => p.id === pId);
          if (pObj) {
            setNewSubjStudied(pObj.watched);
          }
          resolveVideoDurationForPart(newLessonId, pObj, 'add', {
            fallbackToDefaultEnd: true,
          });
        }}
        newSubjEndTime={newSubjEndTime}
        onChangeSubjEndTime={(nextEnd) => {
          manualAddTimeRef.current = true;
          manualEndOverrideRef.current = true;
          setNewSubjEndTime(nextEnd);
        }}
        newSubjStudied={newSubjStudied}
        setNewSubjStudied={setNewSubjStudied}
        newSubjConfidence={newSubjConfidence}
        setNewSubjConfidence={setNewSubjConfidence}
        videoLookupState={videoLookupState}
        onRefreshVideoDuration={(lId, partObj) =>
          resolveVideoDurationForPart(lId, partObj, 'add', { forceRefresh: true })
        }
        onOpenCurriculumSubject={(sId) => openSubject(sId)}
        getDurationMinutesFromRange={getDurationMinutesFromRange}
        formatTimeRangeSummary={(startHHMM, durMins) => {
          const mins = parseStartTimeToMinutes(startHHMM);
          return mins !== null ? formatTimeRange12h(mins, durMins) : '';
        }}
        onSubmit={handleCreateTask}
      />

      {/* Task Action Sheet Modal */}
      <SpringModal
        isOpen={isActionMenuOpen && !!actionTask}
        onClose={closeOverlay}
        panelClassName="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-6 border border-[#E4E0D8] shadow-2xl bg-[#FFFDF9] max-h-[90dvh] overflow-y-auto"
      >
        {(() => {
          if (!modalActionTask) return null;
          const liveActionTask =
            displayedTasks.find((t) => t.id === modalActionTask.id) || modalActionTask;
          const isWatched = liveActionTask.done;
          const safeActionVideoLink = isValidHttpUrl(liveActionTask.videoLink)
            ? liveActionTask.videoLink!.trim()
            : '';

          return (
            <>
              <div className="flex justify-between items-center pb-3 mb-4 border-b border-[#EFECE6]">
                <div className="flex items-center gap-2.5 min-w-0 pr-2">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 border"
                    style={{
                      backgroundColor: liveActionTask.softPalette.bg,
                      borderColor: liveActionTask.softPalette.border,
                      color: liveActionTask.softPalette.accent,
                    }}
                  >
                    {renderTaskSubjectIcon(liveActionTask, 16)}
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-sans text-sm sm:text-base font-bold text-[#181715] truncate m-0">
                      {liveActionTask.title}
                    </h3>
                    <p className="text-xs font-sans text-[#78716C] m-0 truncate tabular-nums">
                      {liveActionTask.subjectLabel}
                      {liveActionTask.timeRangeLabel ? ` · ${liveActionTask.timeRangeLabel}` : ''}
                      {liveActionTask.duration ? ` · ${liveActionTask.duration}` : ''}
                    </p>
                  </div>
                </div>
                <motion.button
                  type="button"
                  onClick={closeOverlay}
                  whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                  transition={IOS_TAP_SPRING}
                  className="w-9 h-9 rounded-full flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] transition-colors cursor-pointer"
                  aria-label="Close"
                >
                  <X size={18} />
                </motion.button>
              </div>

              <div className="flex flex-col gap-2">
                {/* Quick Toggle: Watched / Done (hidden for auto-completing Break cards) */}
                {!liveActionTask.isBreak && (
                  <motion.button
                    type="button"
                    onClick={(e) => handleToggleTask(liveActionTask, e.currentTarget)}
                    whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                    transition={IOS_TAP_SPRING}
                    className="w-full flex items-center gap-3 p-3 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] hover:bg-[#F6F4EF] hover:border-[#181715] text-left transition-colors cursor-pointer"
                  >
                    <div
                      className="w-9 h-9 rounded-xl border flex items-center justify-center flex-shrink-0 transition-colors"
                      style={{
                        backgroundColor: isWatched ? liveActionTask.softPalette.accent : '#F6F4EF',
                        borderColor: isWatched ? liveActionTask.softPalette.accent : '#E4E0D8',
                        color: isWatched ? '#FFFDF9' : '#78716C',
                      }}
                    >
                      <Check size={16} strokeWidth={2.5} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-sans font-bold text-sm text-[#181715]">
                        {liveActionTask.source === 'subject'
                          ? isWatched
                            ? 'Watched'
                            : 'Mark as Watched'
                          : isWatched
                          ? 'Completed'
                          : 'Mark as Done'}
                      </div>
                      <div className="text-xs font-sans text-[#78716C]">
                        {isWatched ? 'Tap to mark incomplete' : 'Tap to complete this task'}
                      </div>
                    </div>
                  </motion.button>
                )}

                {safeActionVideoLink && (
                  <motion.a
                    href={safeActionVideoLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      playUiSound('tap');
                      triggerHaptic('light');
                      closeOverlay();
                    }}
                    whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                    transition={IOS_TAP_SPRING}
                    className="w-full flex items-center gap-3 p-3 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] hover:bg-[#F6F4EF] hover:border-[#181715] text-left transition-colors cursor-pointer group"
                  >
                    <div
                      className="w-9 h-9 rounded-xl border flex items-center justify-center flex-shrink-0 transition-colors"
                      style={{
                        backgroundColor: liveActionTask.softPalette.bg,
                        borderColor: liveActionTask.softPalette.border,
                        color: liveActionTask.softPalette.accent,
                      }}
                    >
                      <Play size={16} className="fill-current ml-0.5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-sans font-bold text-sm text-[#181715]">Open Video</div>
                      <div className="text-xs font-sans text-[#78716C]">
                        Watch lesson part in a new tab
                      </div>
                    </div>
                  </motion.a>
                )}

                {liveActionTask.source !== 'revisit' && (
                  <motion.button
                    type="button"
                    onClick={() => {
                      playUiSound('tap');
                      triggerHaptic('light');
                      handleOpenEditModal();
                    }}
                    whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                    transition={IOS_TAP_SPRING}
                    className="w-full flex items-center gap-3 p-3 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] hover:bg-[#F6F4EF] hover:border-[#181715] text-left transition-colors cursor-pointer group"
                  >
                    <div className="w-9 h-9 rounded-xl bg-[#F6F4EF] border border-[#E4E0D8] text-[#181715] flex items-center justify-center flex-shrink-0 group-hover:bg-[#181715] group-hover:text-[#FFFDF9] transition-colors">
                      <Pencil size={16} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-sans font-bold text-sm text-[#181715]">Edit</div>
                      <div className="text-xs font-sans text-[#78716C]">
                        Modify time, duration, or details
                      </div>
                    </div>
                  </motion.button>
                )}

                {liveActionTask.source !== 'revisit' && (
                  <motion.button
                    type="button"
                    onClick={() => {
                      playUiSound('tap');
                      triggerHaptic('light');
                      openOverlay('calendar-task-delete', liveActionTask);
                    }}
                    whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                    transition={IOS_TAP_SPRING}
                    className="w-full flex items-center gap-3 p-3 rounded-xl border border-[#DC2626]/25 bg-[#FFFDF9] hover:bg-[#DC2626]/5 hover:border-[#DC2626]/50 text-left transition-colors cursor-pointer group"
                  >
                    <div className="w-9 h-9 rounded-xl bg-[#DC2626]/10 text-[#DC2626] flex items-center justify-center flex-shrink-0 group-hover:bg-[#DC2626] group-hover:text-[#FFFDF9] transition-colors">
                      <Trash2 size={16} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-sans font-bold text-sm text-[#DC2626]">Delete</div>
                      <div className="text-xs font-sans text-[#DC2626]/80">
                        Remove from agenda
                      </div>
                    </div>
                  </motion.button>
                )}
              </div>

              <div className="mt-4 pt-2 border-t border-[#EFECE6]">
                <motion.button
                  type="button"
                  onClick={closeOverlay}
                  whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                  transition={IOS_TAP_SPRING}
                  className="w-full min-h-[40px] py-2 text-center text-xs font-sans font-semibold text-[#78716C] hover:text-[#181715] transition-colors cursor-pointer"
                >
                  Cancel
                </motion.button>
              </div>
            </>
          );
        })()}
      </SpringModal>

      {/* Edit Repeating Scope Picker Modal */}
      <SpringModal
        isOpen={!!editScopePromptTask}
        onClose={() => setEditScopePromptTask(null)}
        panelClassName="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-6 border border-[#E4E0D8] shadow-2xl bg-[#FFFDF9]"
      >
        {editScopePromptTask && (
          <>
            <div className="flex items-start gap-3 mb-4">
              <div className="p-2.5 rounded-xl bg-[#F6F4EF] border border-[#E4E0D8] text-[#181715] flex-shrink-0">
                <Repeat size={18} />
              </div>
              <div className="min-w-0">
                <h3 className="font-sans text-base font-bold text-[#181715] m-0">
                  Edit repeating item
                </h3>
                <p className="text-xs font-sans text-[#78716C] mt-1 leading-relaxed truncate m-0">
                  {editScopePromptTask.title}
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              <motion.button
                type="button"
                onClick={() => {
                  const t = editScopePromptTask;
                  setEditScopePromptTask(null);
                  openEditModalWithScope(t, 'single');
                }}
                whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                transition={IOS_TAP_SPRING}
                className="w-full p-3 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] hover:bg-[#F6F4EF] hover:border-[#181715] text-left transition-colors cursor-pointer"
              >
                <div className="font-sans font-bold text-sm text-[#181715]">This day only</div>
                <div className="text-xs font-sans text-[#78716C] mt-0.5">
                  Change time or details without affecting other weeks
                </div>
              </motion.button>

              <motion.button
                type="button"
                onClick={() => {
                  const t = editScopePromptTask;
                  setEditScopePromptTask(null);
                  openEditModalWithScope(t, 'series');
                }}
                whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                transition={IOS_TAP_SPRING}
                className="w-full p-3 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] hover:bg-[#F6F4EF] hover:border-[#181715] text-left transition-colors cursor-pointer"
              >
                <div className="font-sans font-bold text-sm text-[#181715]">Entire series</div>
                <div className="text-xs font-sans text-[#78716C] mt-0.5">
                  Update weekdays, time, or title for every week
                </div>
              </motion.button>
            </div>

            <div className="mt-4 pt-2 border-t border-[#EFECE6]">
              <motion.button
                type="button"
                onClick={() => setEditScopePromptTask(null)}
                whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                transition={IOS_TAP_SPRING}
                className="w-full min-h-[40px] py-2 text-center text-xs font-sans font-semibold text-[#78716C] hover:text-[#181715] transition-colors cursor-pointer"
              >
                Cancel
              </motion.button>
            </div>
          </>
        )}
      </SpringModal>

      {/* Edit Task Modal */}
      <SpringModal
        isOpen={isEditModalOpen && !!actionTask}
        onClose={closeOverlay}
        panelClassName="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-6 border border-[#E4E0D8] shadow-2xl bg-[#FFFDF9] max-h-[90dvh] overflow-y-auto"
      >
        {modalActionTask && (
          <>
            <div className="flex justify-between items-center mb-4">
              <div className="flex items-center gap-2">
                {editScope === 'series' && modalActionTask.recurringId ? (
                  <Repeat size={18} className="text-[#181715]" />
                ) : (
                  <Pencil size={18} className="text-[#181715]" />
                )}
                <h3 className="font-sans text-lg font-extrabold text-[#181715] m-0">
                  {editScope === 'series' && modalActionTask.recurringId
                    ? 'Edit Repeating Series'
                    : modalActionTask.recurringId
                    ? 'Edit This Day'
                    : 'Edit Task'}
                </h3>
              </div>
              <motion.button
                type="button"
                onClick={closeOverlay}
                whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                transition={IOS_TAP_SPRING}
                className="w-9 h-9 rounded-full flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] transition-colors cursor-pointer"
                aria-label="Close"
              >
                <X size={18} />
              </motion.button>
            </div>

            <form onSubmit={handleSaveEditTask} className="space-y-3.5">
              {modalActionTask.source === 'subject' ? (
                  <>
                    <div>
                      <label className="block text-[11px] font-sans font-bold text-[#78716C] uppercase tracking-wider mb-1">
                        Subject
                      </label>
                      <select
                        required
                        value={editSubjId}
                        onChange={(e) => {
                          const sId = e.target.value;
                          setEditSubjId(sId);
                          const subjLessons = lessons.filter((l) => l.subjectId === sId);
                          const firstL = subjLessons[0];
                          setEditLessonId(firstL ? firstL.id : '');
                          const parts = firstL?.parts || [];
                          const firstP = parts.find((p) => !p.watched) || parts[0];
                          setEditPartId(firstP ? firstP.id : '');
                          if (firstL) {
                            resolveVideoDurationForPart(firstL.id, firstP, 'edit');
                          } else {
                            cancelPendingVideoLookup();
                          }
                        }}
                        className="w-full bg-[#F6F4EF] border border-[#E4E0D8] rounded-xl px-3 py-2.5 text-sm focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none text-[#181715]"
                      >
                        <option value="">-- Choose Subject --</option>
                        {subjects.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {editSubjId &&
                      (() => {
                        const subjLessons = lessons.filter((l) => l.subjectId === editSubjId);
                        if (subjLessons.length === 0) {
                          return (
                            <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-xl text-xs text-[#92400E]">
                              No lessons found for this subject.
                            </div>
                          );
                        }

                        const selectedLessonObj = lessons.find((l) => l.id === editLessonId);
                        const lessonParts = selectedLessonObj?.parts || [];

                        return (
                          <>
                            <div>
                              <label className="block text-[11px] font-sans font-bold text-[#78716C] uppercase tracking-wider mb-1">
                                Lesson
                              </label>
                              <select
                                required
                                value={editLessonId}
                                onChange={(e) => {
                                  const lId = e.target.value;
                                  setEditLessonId(lId);
                                  const chosen = lessons.find((l) => l.id === lId);
                                  const parts = chosen?.parts || [];
                                  const firstP = parts.find((p) => !p.watched) || parts[0];
                                  setEditPartId(firstP ? firstP.id : '');
                                  resolveVideoDurationForPart(lId, firstP, 'edit');
                                }}
                                className="w-full bg-[#F6F4EF] border border-[#E4E0D8] rounded-xl px-3 py-2.5 text-sm focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none text-[#181715]"
                              >
                                <option value="">-- Choose Lesson --</option>
                                {subjLessons.map((l) => (
                                  <option key={l.id} value={l.id}>
                                    {l.name} {l.done ? '✓ (Completed)' : ''}
                                  </option>
                                ))}
                              </select>
                            </div>

                            {editLessonId &&
                              (() => {
                                if (lessonParts.length === 0) {
                                  return (
                                    <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-xl text-xs text-[#92400E]">
                                      No parts found in this lesson.
                                    </div>
                                  );
                                }
                                const selectedEditPartObj = lessonParts.find((p) => p.id === editPartId);
                                const showEditLookupStatus =
                                  Boolean(selectedEditPartObj?.videoLink) &&
                                  videoLookupState.status !== 'idle' &&
                                  videoLookupState.partId === selectedEditPartObj?.id;

                                return (
                                  <div>
                                    <label className="block text-[11px] font-sans font-bold text-[#78716C] uppercase tracking-wider mb-1">
                                      Specific Part
                                    </label>
                                    <select
                                      required
                                      value={editPartId}
                                      onChange={(e) => {
                                        const pId = e.target.value;
                                        setEditPartId(pId);
                                        const pObj = lessonParts.find((p) => p.id === pId);
                                        if (pObj) {
                                          setEditSubjStudied(pObj.watched);
                                        }
                                        resolveVideoDurationForPart(editLessonId, pObj, 'edit');
                                      }}
                                      className="w-full bg-[#F6F4EF] border border-[#E4E0D8] rounded-xl px-3 py-2.5 text-sm focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none text-[#181715]"
                                    >
                                      <option value="">-- Choose Part --</option>
                                      {lessonParts.map((p) => (
                                        <option key={p.id} value={p.id}>
                                          {p.name} {p.watched ? '✓ (Watched)' : '(Unwatched)'}
                                        </option>
                                      ))}
                                    </select>

                                    {showEditLookupStatus && selectedEditPartObj && (
                                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] font-sans text-[#57534E] min-h-[24px]">
                                        {videoLookupState.status === 'loading' ? (
                                          <span className="inline-flex items-center gap-1.5 text-[#57534E]">
                                            <Loader2 size={12} className="animate-spin text-[#181715]" />
                                            <span>Checking YouTube video length...</span>
                                          </span>
                                        ) : videoLookupState.status === 'ready' ? (
                                          <span className="text-[#2B634B] font-medium tabular-nums">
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
                                              onClick={() =>
                                                resolveVideoDurationForPart(
                                                  editLessonId,
                                                  selectedEditPartObj,
                                                  'edit',
                                                  { forceRefresh: true }
                                                )
                                              }
                                              className="inline-flex items-center gap-1 min-h-[32px] px-2 -mr-1 rounded-lg text-[11px] font-semibold text-[#57534E] hover:text-[#181715] hover:bg-[#EDEAE2] transition-colors cursor-pointer whitespace-nowrap flex-shrink-0"
                                            >
                                              <RotateCcw size={11} />
                                              <span>Refresh</span>
                                            </button>
                                          )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                          </>
                        );
                      })()}

                    <div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-sans font-bold text-[#78716C] uppercase tracking-wider mb-1">
                            Start Time
                          </label>
                          <input
                            type="time"
                            required
                            value={editStartTime}
                            onChange={(e) => {
                              const nextStart = e.target.value;
                              setEditStartTime(nextStart);
                              setEditEndTime(
                                preserveDurationOnStartShift(nextStart, editStartTime, editEndTime, 45)
                              );
                            }}
                            className="w-full bg-[#F6F4EF] border border-[#E4E0D8] rounded-xl px-3 py-2.5 text-sm tabular-nums focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none text-[#181715]"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-sans font-bold text-[#78716C] uppercase tracking-wider mb-1">
                            End Time
                          </label>
                          <input
                            type="time"
                            required
                            value={editEndTime}
                            onChange={(e) => {
                              manualEndOverrideRef.current = true;
                              setEditEndTime(e.target.value);
                            }}
                            className="w-full bg-[#F6F4EF] border border-[#E4E0D8] rounded-xl px-3 py-2.5 text-sm tabular-nums focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none text-[#181715]"
                          />
                        </div>
                      </div>
                      {(() => {
                        const mins = getDurationMinutesFromRange(editStartTime, editEndTime);
                        return mins !== null ? (
                          <p className="text-[11px] font-sans text-[#57534E] tabular-nums mt-1.5 mb-0">
                            Duration: <span className="font-semibold text-[#181715]">{formatMinutesAsDuration(mins)}</span>
                          </p>
                        ) : (
                          <p className="text-[11px] font-sans font-semibold text-[#DC2626] mt-1.5 mb-0">
                            End time must be after start time
                          </p>
                        );
                      })()}
                    </div>

                    <div className="pt-2 border-t border-[#EFECE6] space-y-3">
                      <AppCheckbox
                        checked={editSubjStudied}
                        onChange={setEditSubjStudied}
                        className="sk-compact"
                      >
                        Watched / Done
                      </AppCheckbox>

                      <div>
                        <label className="block text-[11px] font-sans font-bold text-[#78716C] uppercase tracking-wider mb-1.5">
                          Confidence
                        </label>
                        <AppRadioGroup
                          label="Confidence"
                          value={editSubjConfidence}
                          onChange={(val) => setEditSubjConfidence(val as 'L' | 'M' | 'H')}
                          options={[
                            { value: 'L', label: 'Low' },
                            { value: 'M', label: 'Medium' },
                            { value: 'H', label: 'High' },
                          ]}
                          className="sk-inline"
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <label className="block text-[11px] font-sans font-bold text-[#78716C] uppercase tracking-wider mb-1">
                        Task Title
                      </label>
                      <AppInput
                        label="Task Title"
                        value={editTaskTitle}
                        onChange={setEditTaskTitle}
                        placeholder="e.g. Physics Revision"
                        autoFocus
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-sans font-bold text-[#78716C] uppercase tracking-wider mb-1">
                        Details / Notes (Optional)
                      </label>
                      <AppInput
                        label="Details / Notes"
                        value={editTaskDetail}
                        onChange={setEditTaskDetail}
                        placeholder="e.g. Questions 1 to 5"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-sans font-bold text-[#78716C] uppercase tracking-wider mb-1">
                          Subject
                        </label>
                        <select
                          value={editTaskCategory === 'Break' ? '' : editTaskSubjectId}
                          disabled={editTaskCategory === 'Break'}
                          onChange={(e) => setEditTaskSubjectId(e.target.value)}
                          className="w-full bg-[#F6F4EF] border border-[#E4E0D8] rounded-xl px-3 py-2.5 text-sm focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none text-[#181715] disabled:opacity-60"
                        >
                          <option value="">General</option>
                          {subjects.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-sans font-bold text-[#78716C] uppercase tracking-wider mb-1">
                          Category
                        </label>
                        <select
                          value={editTaskCategory}
                          onChange={(e) => {
                            const nextCat = e.target.value;
                            setEditTaskCategory(nextCat);
                            if (nextCat === 'Break') {
                              setEditTaskSubjectId('');
                              if (!editTaskTitle.trim()) {
                                setEditTaskTitle('Break');
                              }
                            }
                          }}
                          className="w-full bg-[#F6F4EF] border border-[#E4E0D8] rounded-xl px-3 py-2.5 text-sm focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none text-[#181715]"
                        >
                          {GENERAL_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {editScope === 'series' && modalActionTask.recurringId && (
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="block text-[11px] font-sans font-bold text-[#78716C] uppercase tracking-wider">
                            Repeats every week
                          </label>
                          <span className="text-[11px] font-sans font-medium text-[#57534E]">
                            {editRepeatDays.length > 0
                              ? formatWeekdaysShort(editRepeatDays)
                              : 'Select a day'}
                          </span>
                        </div>
                        <div className="grid grid-cols-7 gap-1.5">
                          {WEEKDAY_OPTIONS.map((day) => {
                            const selected = editRepeatDays.includes(day.value);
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
                                  setEditRepeatDays((prev) =>
                                    prev.includes(day.value)
                                      ? prev.filter((d) => d !== day.value)
                                      : [...prev, day.value]
                                  );
                                }}
                                className={`min-h-[40px] rounded-xl text-xs font-sans font-bold transition-colors cursor-pointer border ${
                                  selected
                                    ? 'bg-[#181715] border-[#181715] text-[#FFFDF9]'
                                    : 'bg-[#F6F4EF] border-[#E4E0D8] text-[#57534E] hover:border-[#181715]/40'
                                }`}
                              >
                                {day.short}
                              </motion.button>
                            );
                          })}
                        </div>
                        {editRepeatDays.length === 0 && (
                          <p className="text-[11px] font-sans font-semibold text-[#DC2626] mt-1 mb-0">
                            Pick at least one weekday
                          </p>
                        )}
                      </div>
                    )}

                    <div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-sans font-bold text-[#78716C] uppercase tracking-wider mb-1">
                            Start Time
                          </label>
                          <input
                            type="time"
                            required
                            value={editStartTime}
                            onChange={(e) => {
                              const nextStart = e.target.value;
                              setEditStartTime(nextStart);
                              setEditEndTime(
                                preserveDurationOnStartShift(nextStart, editStartTime, editEndTime, 50)
                              );
                            }}
                            className="w-full bg-[#F6F4EF] border border-[#E4E0D8] rounded-xl px-3 py-2.5 text-sm tabular-nums focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none text-[#181715]"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-sans font-bold text-[#78716C] uppercase tracking-wider mb-1">
                            End Time
                          </label>
                          <input
                            type="time"
                            required
                            value={editEndTime}
                            onChange={(e) => setEditEndTime(e.target.value)}
                            className="w-full bg-[#F6F4EF] border border-[#E4E0D8] rounded-xl px-3 py-2.5 text-sm tabular-nums focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none text-[#181715]"
                          />
                        </div>
                      </div>
                      {(() => {
                        const mins = getDurationMinutesFromRange(editStartTime, editEndTime);
                        return mins !== null ? (
                          <p className="text-[11px] font-sans text-[#57534E] tabular-nums mt-1.5 mb-0">
                            Duration: <span className="font-semibold text-[#181715]">{formatMinutesAsDuration(mins)}</span>
                          </p>
                        ) : (
                          <p className="text-[11px] font-sans font-semibold text-[#DC2626] mt-1.5 mb-0">
                            End time must be after start time
                          </p>
                        );
                      })()}
                    </div>
                  </>
                )}

                <div className="flex gap-2.5 justify-end pt-3 border-t border-[#EFECE6]">
                  <AppButton
                    variant="secondary"
                    onClick={closeOverlay}
                    className="sk-compact"
                  >
                    Cancel
                  </AppButton>
                  <AppButton
                    type="submit"
                    disabled={
                      getDurationMinutesFromRange(editStartTime, editEndTime) === null ||
                      (modalActionTask.source === 'hour' && !editTaskTitle.trim()) ||
                      (editScope === 'series' &&
                        Boolean(modalActionTask.recurringId) &&
                        editRepeatDays.length === 0)
                    }
                    className="sk-compact sk-primary-solid"
                  >
                    Save Changes
                  </AppButton>
                </div>
              </form>
            </>
          )}
      </SpringModal>

      {/* Delete Task Confirmation Modal */}
      <SpringModal
        isOpen={isDeleteConfirmOpen && !!actionTask}
        onClose={closeOverlay}
        panelClassName="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-6 border border-[#E4E0D8] shadow-2xl bg-[#FFFDF9] max-h-[90dvh] overflow-y-auto"
      >
        {modalActionTask && (
          <>
            <div className="flex items-start gap-3 mb-3">
              <div className="p-2.5 rounded-xl bg-[#DC2626]/10 text-[#DC2626] flex-shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 className="font-sans text-base font-bold text-[#181715] m-0">
                  {modalActionTask.recurringId ? 'Delete repeating item?' : 'Delete Task?'}
                </h3>
                <p className="text-xs font-sans text-[#78716C] mt-1.5 leading-relaxed">
                  {modalActionTask.recurringId ? (
                    <>
                      Choose whether to skip{' '}
                      <strong className="text-[#181715] font-semibold">
                        {modalActionTask.title}
                      </strong>{' '}
                      just on this day or remove the entire weekly series.
                    </>
                  ) : (
                    <>
                      Remove{' '}
                      <strong className="text-[#181715] font-semibold">
                        {modalActionTask.title}
                      </strong>{' '}
                      from this day&apos;s agenda?
                    </>
                  )}
                </p>
                <p className="text-[11px] font-sans text-[#78716C] mt-1 leading-relaxed">
                  {modalActionTask.recurringId
                    ? 'Past days you already checked off remain saved in your study stats.'
                    : 'Completed study progress in your Curriculum will remain intact.'}
                </p>
              </div>
            </div>

            {modalActionTask.recurringId ? (
              <div className="space-y-2 mt-4">
                <motion.button
                  type="button"
                  onClick={() => handleConfirmDelete('single')}
                  whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                  transition={IOS_TAP_SPRING}
                  className="w-full p-3 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] hover:bg-[#F6F4EF] hover:border-[#181715] text-left transition-colors cursor-pointer"
                >
                  <div className="font-sans font-bold text-sm text-[#181715]">This day only</div>
                  <div className="text-xs font-sans text-[#78716C] mt-0.5">
                    Skip just this occurrence, keep other weeks
                  </div>
                </motion.button>
                <motion.button
                  type="button"
                  onClick={() => handleConfirmDelete('series')}
                  whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                  transition={IOS_TAP_SPRING}
                  className="w-full p-3 rounded-xl border border-[#DC2626]/30 bg-[#FFFDF9] hover:bg-[#DC2626]/5 hover:border-[#DC2626]/60 text-left transition-colors cursor-pointer"
                >
                  <div className="font-sans font-bold text-sm text-[#DC2626]">Entire series</div>
                  <div className="text-xs font-sans text-[#DC2626]/80 mt-0.5">
                    Stop repeating every week
                  </div>
                </motion.button>
                <div className="pt-1">
                  <motion.button
                    type="button"
                    onClick={closeOverlay}
                    whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                    transition={IOS_TAP_SPRING}
                    className="w-full min-h-[40px] py-2 text-center text-xs font-sans font-semibold text-[#78716C] hover:text-[#181715] transition-colors cursor-pointer"
                  >
                    Cancel
                  </motion.button>
                </div>
              </div>
            ) : (
              <div className="flex gap-2.5 justify-end mt-5">
                <AppButton
                  variant="secondary"
                  onClick={closeOverlay}
                  className="sk-compact"
                >
                  Cancel
                </AppButton>
                <AppButton
                  onClick={() => handleConfirmDelete('single')}
                  className="sk-compact sk-danger"
                >
                  Delete
                </AppButton>
              </div>
            )}
          </>
        )}
      </SpringModal>
    </div>
  );
};

const MemoCalendarTab = React.memo(CalendarTab);
export { MemoCalendarTab as CalendarTab };
export default MemoCalendarTab;
