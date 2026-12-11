import React, { useCallback, useMemo } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Subject, Lesson } from '../../types';
import { useStore } from '../../store';
import { AppProgressBar } from '../ui/Controls';
import {
  IOS_TAP_SPRING,
  RollingNumber,
  RollingRatio,
  StaggerItem,
} from '../ui/MotionPrimitives';
import { useSakugaFeedback } from '../../sakugaFeedback';
import { ExamDateModal } from './ExamDateModal';
import {
  AddSubjectModal,
  SubjectActionSheetModal,
  SubjectEditModal,
  DeleteConfirmModal,
} from './SubjectEditModal';
import { useNavigation } from '../../navigation';
import {
  calculateSubjectMetrics,
  calculateCurriculumMetrics,
  calculateDaysRemaining,
} from '../../utils/subjectMetrics';
import { getSubjectColorById } from '../../utils/colors';
import { CrispPhotoBackdrop } from '../ui/CrispPhotoBackdrop';
import curriculumDawnRidge from '../../assets/images/curriculum_dawn_ridge_1796532524412.jpg';
import {
  Atom,
  BookOpen,
  Calculator,
  Calendar,
  Check,
  FlaskConical,
  MoreHorizontal,
  Pencil,
} from 'lucide-react';

function renderSubjectIcon(name: string, size = 16) {
  const lower = name.toLowerCase();
  if (lower.includes('chem')) return <FlaskConical size={size} strokeWidth={2.1} />;
  if (lower.includes('phys')) return <Atom size={size} strokeWidth={2.1} />;
  if (lower.includes('math') || lower.includes('comb')) {
    return <Calculator size={size} strokeWidth={2.1} />;
  }
  return <BookOpen size={size} strokeWidth={2.1} />;
}

interface SubjectCardProps {
  subj: Subject;
  lessons: Lesson[];
  onSelectSubject: (subjectId: string) => void;
  onLongPressSubject: (subject: Subject) => void;
}

const SubjectCard: React.FC<SubjectCardProps> = React.memo(({
  subj,
  lessons,
  onSelectSubject,
  onLongPressSubject,
}) => {
  const { triggerHaptic } = useSakugaFeedback();
  const prefersReduced = useReducedMotion();
  const metrics = useMemo(() => calculateSubjectMetrics(subj, lessons), [subj, lessons]);
  const isClean =
    metrics.totalPartsAdded > 0 && metrics.watchedPartsCount === metrics.totalPartsAdded;

  const accentColor = getSubjectColorById(subj.id, [subj]);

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
      onLongPressSubject(subj);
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
      onLongPressSubject(subj);
    }, 500);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (timerRef.current === null) return;
    const dx = e.clientX - mouseStartPos.current.x;
    const dy = e.clientY - mouseStartPos.current.y;
    if (Math.hypot(dx, dy) > 8) {
      clearTimer();
    }
  };

  const handleMouseUp = () => {
    clearTimer();
  };

  const handleClick = (e: React.MouseEvent) => {
    if (isLongPressTriggered.current) {
      e.preventDefault();
      e.stopPropagation();
      isLongPressTriggered.current = false;
      return;
    }
    onSelectSubject(subj.id);
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    clearTimer();
    onLongPressSubject(subj);
  };

  return (
    <motion.div
      whileTap={prefersReduced ? undefined : { scale: 0.96 }}
      transition={IOS_TAP_SPRING}
      onClick={handleClick}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={clearTimer}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={clearTimer}
      onContextMenu={handleContextMenu}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelectSubject(subj.id);
        }
      }}
      title={`Tap to view ${subj.name} lessons`}
      className="w-full px-4 sm:px-5 py-3.5 sm:py-4 hover:bg-[#FAF8F4] transition-colors cursor-pointer group flex flex-col gap-2.5 text-left select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#181715]"
    >
      {/* Top Row: Subject Icon + Name/Meta on left, Tabular Ratio + Options on right */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 border"
            style={{
              backgroundColor: `${accentColor}14`,
              borderColor: `${accentColor}2A`,
              color: accentColor,
            }}
          >
            {renderSubjectIcon(subj.name, 16)}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <h3 className="font-sans font-bold text-sm sm:text-[15px] text-[#181715] truncate m-0 leading-snug">
                {subj.name}
              </h3>
              {isClean && (
                <span
                  title="All caught up"
                  className="w-4 h-4 rounded-full bg-[#16A34A] text-[#FFFDF9] inline-flex items-center justify-center flex-shrink-0"
                >
                  <Check size={10} strokeWidth={3} />
                </span>
              )}
            </div>
            <p className="text-xs font-sans text-[#78716C] mt-0.5 m-0 tabular-nums truncate">
              {metrics.totalPartsAdded} {metrics.totalPartsAdded === 1 ? 'part' : 'parts'} ·{' '}
              {metrics.totalLessons} {metrics.totalLessons === 1 ? 'lesson' : 'lessons'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          <div className="text-right tabular-nums">
            <div className="font-sans text-sm font-extrabold text-[#181715] leading-none">
              <RollingNumber value={metrics.percentage} suffix="%" />
            </div>
            <div className="text-[11px] font-sans text-[#78716C] mt-1 leading-none">
              <RollingRatio
                numerator={metrics.watchedPartsCount}
                denominator={metrics.totalPartsAdded}
              />
            </div>
          </div>

          <motion.button
            type="button"
            whileTap={prefersReduced ? undefined : { scale: 0.92 }}
            transition={IOS_TAP_SPRING}
            onClick={(e) => {
              e.stopPropagation();
              onLongPressSubject(subj);
            }}
            aria-label={`Options for ${subj.name}`}
            title="Edit or delete subject"
            className="w-9 h-9 -mr-2 rounded-xl text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] flex items-center justify-center transition-colors cursor-pointer"
          >
            <MoreHorizontal size={16} />
          </motion.button>
        </div>
      </div>

      {/* Slim Progress Track */}
      <AppProgressBar
        percentage={metrics.percentage}
        color={isClean ? '#16A34A' : accentColor}
      />
    </motion.div>
  );
});

interface CurriculumDashboardProps {
  onSelectSubject: (subjectId: string) => void;
}

export const CurriculumDashboard: React.FC<CurriculumDashboardProps> = React.memo(({
  onSelectSubject,
}) => {
  const {
    subjects,
    lessons,
    examDate,
    setExamDate,
    addSubject,
    updateSubject,
    deleteSubject,
  } = useStore();

  const { activeOverlay, overlayData, openOverlay, closeOverlay } = useNavigation();
  const { showToast } = useSakugaFeedback();
  const prefersReduced = useReducedMotion();

  const isAddModalOpen = activeOverlay === 'curriculum-add-subject';
  const isExamModalOpen = activeOverlay === 'curriculum-exam-date';
  const actionSheetSubject =
    activeOverlay === 'curriculum-subject-menu' ? (overlayData as Subject) : null;
  const editingSubject =
    activeOverlay === 'curriculum-edit-subject' ? (overlayData as Subject) : null;
  const deletingSubject =
    activeOverlay === 'curriculum-delete-subject' ? (overlayData as Subject) : null;

  const overallMetrics = useMemo(
    () => calculateCurriculumMetrics(subjects, lessons),
    [subjects, lessons]
  );

  const lessonsBySubject = useMemo(() => {
    const map = new Map<string, Lesson[]>();
    for (const lesson of lessons) {
      const bucket = map.get(lesson.subjectId);
      if (bucket) bucket.push(lesson);
      else map.set(lesson.subjectId, [lesson]);
    }
    return map;
  }, [lessons]);

  const handleLongPressSubject = useCallback(
    (s: Subject) => openOverlay('curriculum-subject-menu', s),
    [openOverlay]
  );

  const { daysRemainingText, weeksLeft } = useMemo(() => {
    let text = 'Set exam date';
    let weeks: number | null = null;
    if (examDate) {
      const diffDays = calculateDaysRemaining(examDate);
      if (diffDays > 1) text = `${diffDays} days`;
      else if (diffDays === 1) text = '1 day';
      else if (diffDays === 0) text = 'Today';
      else text = 'Passed';
      if (diffDays > 0) {
        weeks = Math.max(1, Math.ceil(diffDays / 7));
      }
    }
    return { daysRemainingText: text, weeksLeft: weeks };
  }, [examDate]);

  const overallPercent =
    overallMetrics.totalPartsAdded > 0
      ? Math.round((overallMetrics.totalWatchedVideos / overallMetrics.totalPartsAdded) * 100)
      : 0;

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      {/* Compact Crisp Dark Photo Summary Card (tappable to edit exam date) */}
      <motion.button
        type="button"
        whileTap={prefersReduced ? undefined : { scale: 0.96 }}
        transition={IOS_TAP_SPRING}
        onClick={() => openOverlay('curriculum-exam-date')}
        title="Tap to set or edit target exam date"
        className="group relative w-full text-left rounded-[22px] overflow-hidden bg-[#1D201B] text-[#FFFDF9] p-4 sm:p-5 shadow-[0_12px_28px_-14px_rgba(24,23,21,0.38)] cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#181715]"
      >
        <CrispPhotoBackdrop
          src={curriculumDawnRidge}
          objectPosition="center 56%"
          hoverZoom
        />

        <div className="relative z-10 flex flex-col gap-3.5">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-sans font-medium text-[#FFFDF9]/80">
                <Calendar size={12.5} strokeWidth={2.1} aria-hidden="true" />
                <span>Exam countdown</span>
                {weeksLeft !== null && (
                  <>
                    <span aria-hidden="true" className="opacity-60">
                      ·
                    </span>
                    <span className="tabular-nums">{weeksLeft}w left</span>
                  </>
                )}
              </div>

              {examDate ? (
                <div className="mt-1 font-sans text-2xl sm:text-[2rem] font-extrabold tracking-tight leading-none text-[#FFFDF9] tabular-nums">
                  {daysRemainingText}
                </div>
              ) : (
                <div className="mt-1.5 font-sans text-lg sm:text-xl font-bold tracking-tight leading-tight text-[#FFFDF9] underline decoration-[#FFFDF9]/50 underline-offset-4">
                  Set exam date
                </div>
              )}

              <p className="mt-1.5 text-xs font-sans text-[#FFFDF9]/80 m-0 tabular-nums truncate">
                {overallMetrics.totalWatchedVideos}/{overallMetrics.totalPartsAdded} videos ·{' '}
                {subjects.length} {subjects.length === 1 ? 'subject' : 'subjects'} ·{' '}
                {overallMetrics.videosRemaining} left
              </p>
            </div>

            <div className="flex flex-col items-end justify-between gap-2 flex-shrink-0">
              <span className="inline-flex items-center gap-1 text-[11.5px] font-sans font-medium text-[#FFFDF9]/82 group-hover:text-[#FFFDF9] transition-colors">
                <span>{examDate ? 'Edit date' : 'Set date'}</span>
                <Pencil size={11} strokeWidth={2.1} aria-hidden="true" />
              </span>
              <span className="text-xl sm:text-2xl font-sans font-extrabold text-[#FFFDF9] tabular-nums leading-none mt-1">
                <RollingNumber value={overallPercent} suffix="%" />
              </span>
            </div>
          </div>

          <div className="w-full h-[4px] rounded-full bg-[#FFFDF9]/25 overflow-hidden">
            <motion.div
              className="h-full w-full rounded-full bg-[#FFFDF9] origin-left"
              initial={false}
              animate={{ scaleX: Math.min(1, Math.max(0, overallPercent / 100)) }}
              transition={
                prefersReduced ? { duration: 0 } : { type: 'spring', stiffness: 260, damping: 28 }
              }
            />
          </div>
        </div>
      </motion.button>

      {/* Unified Sleek Flat Subject Rows */}
      <section className="flex flex-col gap-2.5">
        <div className="flex justify-between items-center px-0.5">
          <h2 className="font-sans text-[15px] sm:text-base font-bold text-[#181715] m-0 tracking-tight">
            Subjects
          </h2>
          <span className="text-xs font-sans text-[#78716C]">Tap to view lessons</span>
        </div>

        {subjects.length === 0 ? (
          <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl p-8 text-center text-sm font-sans text-[#78716C]">
            No subjects yet. Tap <strong className="text-[#181715]">Add Subject</strong> to start
            tracking your curriculum.
          </div>
        ) : (
          <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl divide-y divide-[#EFECE6] shadow-[0_1px_2px_rgba(24,23,21,0.03)] overflow-hidden">
            {subjects.map((subj, idx) => (
              <StaggerItem key={subj.id} index={idx}>
                <SubjectCard
                  subj={subj}
                  lessons={lessonsBySubject.get(subj.id) || []}
                  onSelectSubject={onSelectSubject}
                  onLongPressSubject={handleLongPressSubject}
                />
              </StaggerItem>
            ))}
          </div>
        )}
      </section>

      {/* Modals & Action Sheets */}
      <AddSubjectModal
        isOpen={isAddModalOpen}
        onClose={closeOverlay}
        onAdd={(data) => {
          addSubject(data);
          showToast('Subject added');
          closeOverlay();
        }}
      />

      <SubjectActionSheetModal
        subject={actionSheetSubject}
        isOpen={!!actionSheetSubject}
        onClose={closeOverlay}
        onEdit={(subj) => openOverlay('curriculum-edit-subject', subj)}
        onDelete={(subj) => openOverlay('curriculum-delete-subject', subj)}
      />

      <ExamDateModal
        currentDate={examDate}
        isOpen={isExamModalOpen}
        onClose={closeOverlay}
        onSave={(date) => {
          setExamDate(date);
          showToast('Exam date saved');
          closeOverlay();
        }}
      />

      <SubjectEditModal
        subject={editingSubject}
        isOpen={!!editingSubject}
        onClose={closeOverlay}
        onSave={(subjId, newName) => {
          updateSubject(subjId, { name: newName });
          showToast('Subject saved');
          closeOverlay();
        }}
      />

      <DeleteConfirmModal
        subject={deletingSubject}
        isOpen={!!deletingSubject}
        onClose={closeOverlay}
        onConfirm={(subjId) => {
          deleteSubject(subjId);
          showToast('Subject deleted');
          closeOverlay();
        }}
      />
    </div>
  );
});
