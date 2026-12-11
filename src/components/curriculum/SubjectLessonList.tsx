import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Subject } from '../../types';
import { useStore } from '../../store';
import { ArrowLeft, Plus, X } from 'lucide-react';
import { useNavigation } from '../../navigation';
import { useSakugaFeedback } from '../../sakugaFeedback';
import { AppButton, AppInput, AppProgressBar } from '../ui/Controls';
import {
  IOS_TAP_SPRING,
  RollingNumber,
  RollingRatio,
  SpringModal,
  StaggerItem,
} from '../ui/MotionPrimitives';
import { LessonCardItem } from './LessonCardItem';
import { calculateSubjectMetrics } from '../../utils/subjectMetrics';
import { getSubjectColorById } from '../../utils/colors';

interface AddLessonModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAdd: (name: string) => void;
}

export const AddLessonModal: React.FC<AddLessonModalProps> = ({
  isOpen,
  onClose,
  onAdd,
}) => {
  const [name, setName] = useState('');
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    if (isOpen) {
      setName('');
    }
  }, [isOpen]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim()) {
      onAdd(name.trim());
    }
  };

  return (
    <SpringModal
      isOpen={isOpen}
      onClose={onClose}
      panelClassName="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-6 border border-[#E4E0D8] shadow-2xl bg-[#FFFDF9] max-h-[90dvh] overflow-y-auto"
    >
      <div className="flex justify-between items-center mb-4">
        <h3 className="font-sans text-lg font-extrabold text-[#181715] m-0">Add Lesson</h3>
        <motion.button
          type="button"
          whileTap={prefersReduced ? undefined : { scale: 0.96 }}
          transition={IOS_TAP_SPRING}
          onClick={onClose}
          className="w-9 h-9 rounded-full flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] transition-colors cursor-pointer"
          aria-label="Close"
        >
          <X size={18} />
        </motion.button>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div>
          <label className="block text-xs font-sans font-semibold text-[#57534E] mb-1.5">
            Lesson Name
          </label>
          <AppInput
            label="Lesson Name"
            value={name}
            onChange={setName}
            placeholder="e.g. Chemical Bonding"
            autoFocus
          />
        </div>

        <div className="flex gap-2.5 justify-end pt-1">
          <AppButton variant="secondary" onClick={onClose}>
            Cancel
          </AppButton>
          <AppButton type="submit" disabled={!name.trim()}>
            Add Lesson
          </AppButton>
        </div>
      </form>
    </SpringModal>
  );
};

interface SubjectLessonListProps {
  subject: Subject;
  onBack: () => void;
  isActive?: boolean;
}

export const SubjectLessonList: React.FC<SubjectLessonListProps> = React.memo(({ subject, onBack, isActive = true }) => {
  const { subjects, lessons, addLesson } = useStore();
  const { activeOverlay, openOverlay, closeOverlay } = useNavigation();
  const { playUiSound, triggerHaptic, showToast } = useSakugaFeedback();
  const prefersReduced = useReducedMotion();

  const [expandedLessonIds, setExpandedLessonIds] = useState<Record<string, boolean>>({});

  const toggleExpandLesson = useCallback((lessonId: string) => {
    setExpandedLessonIds((prev) => ({
      ...prev,
      [lessonId]: !prev[lessonId],
    }));
  }, []);

  const subjectLessons = useMemo(
    () => lessons.filter((l) => l.subjectId === subject.id),
    [lessons, subject.id]
  );
  const metrics = useMemo(
    () => calculateSubjectMetrics(subject, subjectLessons),
    [subject, subjectLessons]
  );
  const accentColor = useMemo(
    () => getSubjectColorById(subject.id, subjects),
    [subject.id, subjects]
  );
  const isAddModalOpen = isActive && activeOverlay === 'curriculum-add-lesson';

  const handleAddLesson = (name: string) => {
    addLesson({
      subjectId: subject.id,
      name: name.trim(),
    });
    showToast('Lesson added');
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Desktop Header Bar (Mobile uses App.tsx sticky bar with back arrow) */}
      <div className="hidden md:flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <motion.button
            type="button"
            whileTap={prefersReduced ? undefined : { scale: 0.96 }}
            transition={IOS_TAP_SPRING}
            onClick={() => {
              playUiSound('tab');
              triggerHaptic('light');
              onBack();
            }}
            className="min-h-[38px] inline-flex items-center gap-1.5 text-xs font-sans font-semibold text-[#181715] hover:bg-[#EDEAE2] py-2 px-3 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft size={15} strokeWidth={2.2} />
            <span>Curriculum</span>
          </motion.button>
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-3 h-3 rounded-[4px] flex-shrink-0"
              style={{ backgroundColor: accentColor }}
              aria-hidden="true"
            />
            <h1 className="font-sans text-2xl font-extrabold text-[#181715] tracking-tight truncate m-0">
              {subject.name}
            </h1>
          </div>
        </div>

        <AppButton
          onClick={() => openOverlay('curriculum-add-lesson')}
          className="flex-shrink-0"
        >
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <Plus size={15} strokeWidth={2.4} />
            <span>Add Lesson</span>
          </span>
        </AppButton>
      </div>

      {/* Flat Warm-Paper Subject Progress Summary Card */}
      <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(24,23,21,0.03)]">
        <div className="flex flex-col gap-3.5">
          <div className="flex items-end justify-between gap-4">
            <div className="min-w-0">
              <span className="text-xs font-sans font-medium text-[#78716C] tabular-nums">
                {metrics.totalLessons} {metrics.totalLessons === 1 ? 'lesson' : 'lessons'} ·{' '}
                {metrics.totalPartsAdded} {metrics.totalPartsAdded === 1 ? 'part' : 'parts'}
              </span>
              <div className="mt-1.5 flex items-baseline gap-1.5 tabular-nums">
                <span className="font-sans text-2xl sm:text-3xl font-extrabold text-[#181715] tracking-tight leading-none">
                  <RollingRatio
                    numerator={metrics.watchedPartsCount}
                    denominator={metrics.totalPartsAdded}
                  />
                </span>
                <span className="text-xs sm:text-sm font-sans font-medium text-[#78716C] leading-none">
                  watched
                </span>
              </div>
            </div>

            <div className="text-right flex-shrink-0 tabular-nums">
              <div className="text-lg sm:text-xl font-sans font-extrabold text-[#181715] leading-none">
                <RollingNumber value={metrics.percentage} suffix="%" />
              </div>
              <div className="text-[11.5px] font-sans text-[#78716C] mt-1">
                {metrics.totalPartsAdded === 0
                  ? 'No parts yet'
                  : `${metrics.partsRemaining} left`}
              </div>
            </div>
          </div>

          <AppProgressBar percentage={metrics.percentage} color={accentColor} />
        </div>
      </div>

      {/* Lesson List */}
      <div className="flex flex-col gap-3">
        {subjectLessons.length === 0 ? (
          <div className="rounded-2xl border border-[#E4E0D8] bg-[#FFFDF9] text-center py-10 px-4">
            <p className="text-sm font-sans text-[#78716C]">
              No lessons added yet. Tap <strong className="text-[#181715]">Add Lesson</strong> to
              create your first lesson.
            </p>
          </div>
        ) : (
          subjectLessons.map((lesson, idx) => (
            <StaggerItem key={lesson.id} index={idx}>
              <LessonCardItem
                lesson={lesson}
                isExpanded={!!expandedLessonIds[lesson.id]}
                onToggleExpand={toggleExpandLesson}
              />
            </StaggerItem>
          ))
        )}
      </div>

      <AddLessonModal
        isOpen={isAddModalOpen}
        onClose={closeOverlay}
        onAdd={(name) => {
          handleAddLesson(name);
          closeOverlay();
        }}
      />
    </div>
  );
});
