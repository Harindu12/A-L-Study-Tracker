import React, { useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useStore } from '../store';
import { CurriculumDashboard } from './curriculum/CurriculumDashboard';
import { SubjectLessonList } from './curriculum/SubjectLessonList';
import { useNavigation } from '../navigation';
import { useSakugaFeedback } from '../sakugaFeedback';
import { IOS_SCREEN_SPRING } from './ui/MotionPrimitives';

export const LessonsTab: React.FC = () => {
  const { subjects } = useStore();
  const { activeSubjectId, openSubject, closeSubject } = useNavigation();
  const { playUiSound, triggerHaptic } = useSakugaFeedback();
  const prefersReduced = useReducedMotion();

  // If active subject was deleted, return to dashboard
  useEffect(() => {
    if (activeSubjectId && !subjects.some((s) => s.id === activeSubjectId)) {
      closeSubject();
    }
  }, [activeSubjectId, subjects, closeSubject]);

  const activeSubject = subjects.find((s) => s.id === activeSubjectId);

  const handleSelectSubject = (subjectId: string) => {
    playUiSound('tab');
    triggerHaptic('light');
    openSubject(subjectId);
    window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' });
  };

  const handleBackToDashboard = () => {
    playUiSound('tab');
    triggerHaptic('light');
    closeSubject();
    window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' });
  };

  return (
    <div className="relative w-full">
      <AnimatePresence mode="popLayout" initial={false}>
        {activeSubject ? (
          <motion.div
            key={`subject_${activeSubject.id}`}
            initial={prefersReduced ? false : { opacity: 0, x: '34%' }}
            animate={{ opacity: 1, x: 0 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, x: '34%' }}
            transition={prefersReduced ? { duration: 0 } : IOS_SCREEN_SPRING}
            className="w-full"
          >
            <SubjectLessonList
              subject={activeSubject}
              onBack={handleBackToDashboard}
            />
          </motion.div>
        ) : (
          <motion.div
            key="curriculum_dashboard"
            initial={prefersReduced ? false : { opacity: 0, x: '-16%' }}
            animate={{ opacity: 1, x: 0 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, x: '-16%' }}
            transition={prefersReduced ? { duration: 0 } : IOS_SCREEN_SPRING}
            className="w-full"
          >
            <CurriculumDashboard onSelectSubject={handleSelectSubject} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

