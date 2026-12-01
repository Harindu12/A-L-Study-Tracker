import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useStore } from '../store';
import { CurriculumDashboard } from './curriculum/CurriculumDashboard';
import { SubjectLessonList } from './curriculum/SubjectLessonList';
import { useNavigation } from '../navigation';
import { useSakugaFeedback } from '../sakugaFeedback';

export const LessonsTab: React.FC = () => {
  const { subjects } = useStore();
  const { activeSubjectId, openSubject, closeSubject } = useNavigation();
  const { playUiSound, triggerHaptic } = useSakugaFeedback();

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
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBackToDashboard = () => {
    playUiSound('tab');
    triggerHaptic('light');
    closeSubject();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <AnimatePresence mode="wait" initial={false}>
      {activeSubject ? (
        <motion.div
          key={`subject_${activeSubject.id}`}
          initial={{ opacity: 0, x: 14 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -10 }}
          transition={{ duration: 0.17, ease: [0.22, 1, 0.36, 1] }}
        >
          <SubjectLessonList
            subject={activeSubject}
            onBack={handleBackToDashboard}
          />
        </motion.div>
      ) : (
        <motion.div
          key="curriculum_dashboard"
          initial={{ opacity: 0, x: -12 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 10 }}
          transition={{ duration: 0.17, ease: [0.22, 1, 0.36, 1] }}
        >
          <CurriculumDashboard onSelectSubject={handleSelectSubject} />
        </motion.div>
      )}
    </AnimatePresence>
  );
};

