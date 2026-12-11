import React, { useState, useEffect } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Calendar, X } from 'lucide-react';
import { AppButton } from '../ui/Controls';
import { SpringModal, IOS_TAP_SPRING } from '../ui/MotionPrimitives';

interface ExamDateModalProps {
  currentDate?: string;
  isOpen: boolean;
  onClose: () => void;
  onSave: (date: string) => void;
}

export const ExamDateModal: React.FC<ExamDateModalProps> = ({
  currentDate,
  isOpen,
  onClose,
  onSave,
}) => {
  const prefersReduced = useReducedMotion();
  const [date, setDate] = useState(currentDate || '');

  useEffect(() => {
    if (isOpen) {
      setDate(currentDate || '');
    }
  }, [currentDate, isOpen]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (date) {
      onSave(date);
    }
  };

  return (
    <SpringModal
      isOpen={isOpen}
      onClose={onClose}
      panelClassName="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-6 border border-[#E4E0D8] shadow-2xl bg-[#FFFDF9] max-h-[90dvh] overflow-y-auto"
    >
      <div className="flex justify-between items-center mb-3">
        <div className="flex items-center gap-2">
          <Calendar size={17} className="text-[#181715]" />
          <h3 className="font-sans text-lg font-extrabold text-[#181715] m-0">
            Target Exam Date
          </h3>
        </div>
        <motion.button
          type="button"
          onClick={onClose}
          whileTap={prefersReduced ? undefined : { scale: 0.96 }}
          transition={IOS_TAP_SPRING}
          className="w-9 h-9 rounded-full flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] transition-colors cursor-pointer"
          aria-label="Close"
        >
          <X size={18} />
        </motion.button>
      </div>

      <p className="text-xs font-sans text-[#78716C] mb-4 leading-relaxed">
        Set your upcoming exam date to calculate days remaining and weekly pace targets.
      </p>

      <form onSubmit={handleSave} className="flex flex-col gap-4">
        <div>
          <label className="block text-xs font-sans font-semibold text-[#57534E] mb-1.5">
            Exam Date
          </label>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-full font-sans text-sm px-3.5 py-2.5 rounded-xl border border-[#E4E0D8] bg-[#F6F4EF] text-[#181715] focus:border-[#181715] focus:bg-[#FFFDF9]"
            required
          />
        </div>

        <div className="flex gap-2.5 justify-end pt-1">
          <AppButton variant="secondary" onClick={onClose}>
            Cancel
          </AppButton>
          <AppButton type="submit" disabled={!date}>
            Save Exam Date
          </AppButton>
        </div>
      </form>
    </SpringModal>
  );
};
