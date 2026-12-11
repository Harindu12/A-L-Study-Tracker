import React, { useState, useEffect, useRef } from 'react';
import { Lesson, LessonPart, StudySheetSourceMode } from '../../types';
import { useStore } from '../../store';
import { useSakugaFeedback } from '../../sakugaFeedback';
import { motion, useReducedMotion } from 'motion/react';
import { AppButton } from '../ui/Controls';
import { SpringModal, IOS_TAP_SPRING, IOS_BOUNCE_SPRING } from '../ui/MotionPrimitives';
import {
  RefreshCw,
  Flag,
  Play,
  Pencil,
  AlertTriangle,
  FileText,
  Loader2,
  X,
  Check,
  Target,
  BookOpen,
} from 'lucide-react';

interface RevisitStudyBriefProps {
  lesson: Lesson;
  accentColor: string;
}

function isValidHttpUrl(raw?: string): boolean {
  if (!raw || !raw.trim()) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function formatSourceLabel(mode?: StudySheetSourceMode): string {
  switch (mode) {
    case 'video':
      return 'Video analyzed';
    case 'captions':
      return 'Captions analyzed';
    case 'notes':
      return 'From topic & notes';
    case 'unavailable':
      return 'Needs captions or notes';
    default:
      return 'Not analyzed yet';
  }
}

function formatAnalyzedAge(iso?: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const d = new Date(ts);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

interface PartNoteEditorProps {
  lessonId: string;
  part: LessonPart;
}

const PartNoteEditor: React.FC<PartNoteEditorProps> = ({ lessonId, part }) => {
  const { updatePartNote } = useStore();
  const { showToast, playUiSound, triggerHaptic } = useSakugaFeedback();
  const [draft, setDraft] = useState(part.userNote || '');
  const [isEditing, setIsEditing] = useState(false);

  useEffect(() => {
    setDraft(part.userNote || '');
  }, [part.userNote]);

  const handleSave = () => {
    const cleaned = draft.trim();
    if (cleaned !== (part.userNote || '').trim()) {
      updatePartNote(lessonId, part.id, draft);
      playUiSound('tap');
      triggerHaptic('light');
      showToast('Note saved');
    }
    setIsEditing(false);
  };

  if (!isEditing && !part.userNote) {
    return (
      <button
        type="button"
        onClick={() => {
          playUiSound('tap');
          triggerHaptic('light');
          setIsEditing(true);
        }}
        className="mt-2.5 inline-flex items-center gap-1.5 text-[11.5px] font-sans font-semibold text-[#78716C] hover:text-[#181715] transition-colors cursor-pointer py-1"
      >
        <Pencil size={11.5} />
        <span>Add personal note</span>
      </button>
    );
  }

  if (!isEditing && part.userNote) {
    return (
      <div className="mt-2.5 pt-2 border-t border-[#EFECE6] flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-[10.5px] font-sans font-bold uppercase tracking-wider text-[#78716C]">
            Your note
          </div>
          <p className="mt-0.5 text-xs font-sans text-[#181715] leading-relaxed whitespace-pre-wrap break-words m-0">
            {part.userNote}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            playUiSound('tap');
            triggerHaptic('light');
            setIsEditing(true);
          }}
          aria-label={`Edit note for ${part.name}`}
          className="w-8 h-8 rounded-lg flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] transition-colors flex-shrink-0 cursor-pointer"
          title="Edit note"
        >
          <Pencil size={13} />
        </button>
      </div>
    );
  }

  return (
    <div className="mt-2.5 pt-2 border-t border-[#EFECE6]">
      <label className="block text-[10.5px] font-sans font-bold uppercase tracking-wider text-[#78716C] mb-1">
        Your note for {part.name}
      </label>
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setDraft(part.userNote || '');
            setIsEditing(false);
          }
        }}
        rows={2}
        autoFocus
        placeholder="Jot key tricks, page numbers, or mistakes to avoid..."
        className="w-full font-sans text-xs px-3 py-2 rounded-xl border border-[#D6D1C7] bg-[#FFFDF9] text-[#181715] focus:border-[#181715] focus:outline-none resize-y"
      />
      <div className="flex items-center justify-end gap-2 mt-2">
        <AppButton
          variant="secondary"
          onClick={() => {
            setDraft(part.userNote || '');
            setIsEditing(false);
          }}
          className="sk-compact"
        >
          Cancel
        </AppButton>
        <AppButton
          onClick={handleSave}
          className="sk-compact sk-primary-solid"
        >
          <Check size={12} strokeWidth={2.6} />
          <span>Save Note</span>
        </AppButton>
      </div>
    </div>
  );
};

export const RevisitStudyBrief: React.FC<RevisitStudyBriefProps> = ({ lesson, accentColor }) => {
  const {
    studySheetStatus,
    analyzeLessonForRevisit,
    togglePartFocusFlag,
    updateLessonNotes,
    revisitLanguage,
  } = useStore();
  const prefersReduced = useReducedMotion();
  const { showToast, playUiSound, triggerHaptic } = useSakugaFeedback();
  const isSinhala = revisitLanguage !== 'en';

  const statusEntry = studySheetStatus[lesson.id];
  const isAnalyzing = statusEntry?.state === 'analyzing';
  const analysisError = statusEntry?.state === 'error' ? statusEntry.error : undefined;

  const parts = lesson.parts || [];
  const studySheet = lesson.studySheet;
  const flaggedParts = parts.filter((p) => p.focusFlagged);

  const [lessonNoteDraft, setLessonNoteDraft] = useState(lesson.lessonNotes || '');
  const [isEditingLessonNote, setIsEditingLessonNote] = useState(false);

  // Modal state for adding transcript/context on unlisted captionless videos or custom notes
  const [contextPart, setContextPart] = useState<LessonPart | null>(null);
  const lastContextPartRef = useRef<LessonPart | null>(contextPart);
  if (contextPart) lastContextPartRef.current = contextPart;
  const modalContextPart = contextPart || lastContextPartRef.current;
  const [contextInput, setContextInput] = useState('');
  const [isSavingContext, setIsSavingContext] = useState(false);
  const [contextError, setContextError] = useState<string | null>(null);

  useEffect(() => {
    setLessonNoteDraft(lesson.lessonNotes || '');
  }, [lesson.lessonNotes]);

  const handleRefreshAll = async () => {
    if (isAnalyzing) return;
    const result = await analyzeLessonForRevisit(lesson.id, {
      forceRefresh: true,
      language: revisitLanguage,
    });
    if (result.ok) {
      playUiSound('toggleOn');
      triggerHaptic('snap');
      showToast('Study notes updated');
    }
  };

  const handleRetry = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (isAnalyzing) return;
    playUiSound('tap');
    triggerHaptic('light');
    const result = await analyzeLessonForRevisit(lesson.id, {
      resumeUnanalyzed: true,
      language: revisitLanguage,
    });
    if (result.ok) {
      playUiSound('toggleOn');
      triggerHaptic('snap');
      showToast('Study notes updated');
    }
  };

  const handleOpenContextModal = (part: LessonPart) => {
    playUiSound('tap');
    triggerHaptic('light');
    setContextPart(part);
    setContextInput(part.userContext || '');
    setContextError(null);
  };

  const handleSaveAndAnalyzePart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contextPart || isSavingContext) return;
    setIsSavingContext(true);
    setContextError(null);
    const res = await analyzeLessonForRevisit(lesson.id, {
      forceRefresh: true,
      onlyPartId: contextPart.id,
      overridePartContext: { partId: contextPart.id, userContext: contextInput },
      language: revisitLanguage,
    });
    setIsSavingContext(false);
    if (res.ok) {
      playUiSound('toggleOn');
      triggerHaptic('snap');
      showToast('Points generated');
      setContextPart(null);
    } else {
      setContextError(res.error || 'Could not analyze this part right now.');
    }
  };

  const handleSaveLessonNote = () => {
    if (lessonNoteDraft.trim() !== (lesson.lessonNotes || '').trim()) {
      updateLessonNotes(lesson.id, lessonNoteDraft);
      playUiSound('tap');
      triggerHaptic('light');
      showToast('Lesson note saved');
    }
    setIsEditingLessonNote(false);
  };

  const hasAnyAiContent =
    Boolean(studySheet?.overview) ||
    (studySheet?.specialPoints && studySheet.specialPoints.length > 0) ||
    parts.some(
      (p) =>
        (p.aiPoints && p.aiPoints.length > 0) ||
        (p.aiFocusPoints && p.aiFocusPoints.length > 0) ||
        (p.aiSpecialPoints && p.aiSpecialPoints.length > 0)
    );

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="border-t border-[#EFECE6] bg-[#FAF8F4] px-4 sm:px-5 py-4 flex flex-col gap-4"
    >
      {/* Top Toolbar: Status + Manual Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 text-xs font-sans text-[#57534E] min-w-0">
          {isAnalyzing ? (
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#181715]">
              <Loader2 size={13} className="animate-spin flex-shrink-0" />
              <span className="truncate">
                {statusEntry?.totalParts && statusEntry.totalParts > 0
                  ? statusEntry.completedParts !== undefined && statusEntry.completedParts >= statusEntry.totalParts
                    ? isSinhala
                      ? 'පාඩමේ සාරාංශය සකසමින්...'
                      : 'Preparing lesson summary...'
                    : `${isSinhala ? 'කියවමින්' : 'Reading'} ${statusEntry.currentPartName || 'part'} (${Math.min(
                        (statusEntry.completedParts || 0) + 1,
                        statusEntry.totalParts
                      )}/${statusEntry.totalParts})...`
                  : isSinhala
                  ? 'වීඩියෝ කියවා සටහන් සකසමින්...'
                  : 'Reading part videos & preparing focus notes...'}
              </span>
            </span>
          ) : (
            <span className="truncate">
              <span className="font-semibold text-[#181715]">
                {isSinhala ? 'ස්මාර්ට් පුනරීක්ෂණ සටහන්' : 'Smart Revision Brief'}
              </span>
              {studySheet?.generatedAt && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="text-[#78716C] tabular-nums">
                    Updated {formatAnalyzedAge(studySheet.generatedAt)}
                  </span>
                </>
              )}
              {flaggedParts.length > 0 && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="font-semibold" style={{ color: accentColor }}>
                    {flaggedParts.length} {flaggedParts.length === 1 ? 'part' : 'parts'} flagged for focus
                  </span>
                </>
              )}
            </span>
          )}
        </div>

        <AppButton
          variant="secondary"
          onClick={handleRefreshAll}
          disabled={isAnalyzing}
          className="sk-compact flex-shrink-0"
        >
          <RefreshCw size={12.5} className={isAnalyzing ? 'animate-spin' : ''} />
          <span>
            {hasAnyAiContent
              ? isSinhala
                ? 'සටහන් අලුත් කරන්න'
                : 'Refresh AI Notes'
              : isSinhala
              ? 'සටහන් සාදන්න'
              : 'Generate Notes'}
          </span>
        </AppButton>
      </div>

      {/* Inline Error Banner */}
      {analysisError && (
        <div className="px-3.5 py-2.5 rounded-xl border border-red-200 bg-[#FEF2F2]/70 flex items-start justify-between gap-3 text-xs font-sans text-[#991B1B]">
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle size={14} className="text-[#DC2626] flex-shrink-0 mt-0.5" />
            <span className="leading-snug break-words">{analysisError}</span>
          </div>
          <button
            type="button"
            onClick={handleRetry}
            disabled={isAnalyzing}
            className="text-xs font-bold text-[#991B1B] underline hover:no-underline whitespace-nowrap flex-shrink-0 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Priority Focus Section (Weak-Part Flags pinned at top) */}
      {flaggedParts.length > 0 && (
        <div className="rounded-xl border border-[#D6D1C7] bg-[#FFFDF9] p-3.5">
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-1.5 text-xs font-sans font-bold text-[#181715]">
              <Flag size={13} style={{ color: accentColor }} className="fill-current" />
              <span>Priority Focus Areas ({flaggedParts.length})</span>
            </div>
            <span className="text-[11px] font-sans text-[#78716C]">Pinned from weak-part flags</span>
          </div>
          <div className="flex flex-col gap-2">
            {flaggedParts.map((fp) => {
              const topFocus = [
                ...(fp.aiFocusPoints || []),
                ...(fp.aiSpecialPoints || []),
                ...(fp.aiPoints || []),
              ].slice(0, 2);
              return (
                <div
                  key={`priority-${fp.id}`}
                  className="text-xs font-sans text-[#181715] flex flex-col gap-0.5 pt-1.5 first:pt-0 border-t first:border-t-0 border-[#EFECE6]"
                >
                  <div className="font-semibold flex items-center justify-between gap-2">
                    <span className="truncate">
                      {fp.name}
                      {fp.title ? ` — ${fp.title}` : ''}
                    </span>
                    {isValidHttpUrl(fp.videoLink) && (
                      <a
                        href={fp.videoLink!.trim()}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          playUiSound('tap');
                          triggerHaptic('light');
                        }}
                        className="text-[11px] font-semibold text-[#57534E] hover:text-[#181715] inline-flex items-center gap-1 whitespace-nowrap flex-shrink-0"
                      >
                        <Play size={10} className="fill-current" />
                        <span>Watch</span>
                      </a>
                    )}
                  </div>
                  {topFocus.length > 0 ? (
                    <ul className="m-0 pl-4 text-[#57534E] space-y-0.5 leading-snug">
                      {topFocus.map((pt, i) => (
                        <li key={i}>{pt}</li>
                      ))}
                    </ul>
                  ) : fp.userNote ? (
                    <p className="m-0 text-[#57534E] leading-snug">{fp.userNote}</p>
                  ) : (
                    <p className="m-0 text-[#78716C] leading-snug">
                      Marked for extra revision attention.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Lesson Overview & Cross-Part Special Points */}
      {(studySheet?.overview || (studySheet?.specialPoints && studySheet.specialPoints.length > 0)) && (
        <div className="rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] p-3.5 flex flex-col gap-2.5">
          {studySheet.overview && (
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-sans font-bold uppercase tracking-wider text-[#78716C] mb-1">
                <BookOpen size={12} />
                <span>{isSinhala ? 'පාඩමේ සාරාංශය' : 'Core Lesson Recap'}</span>
              </div>
              <p className="text-xs sm:text-[13px] font-sans text-[#181715] leading-relaxed m-0">
                {studySheet.overview}
              </p>
            </div>
          )}

          {studySheet.specialPoints && studySheet.specialPoints.length > 0 && (
            <div className={studySheet.overview ? 'pt-2.5 border-t border-[#EFECE6]' : ''}>
              <div className="flex items-center gap-1.5 text-[11px] font-sans font-bold uppercase tracking-wider text-[#78716C] mb-1.5">
                <Target size={12} />
                <span>
                  {isSinhala ? 'විශේෂ කරුණු, සූත්‍ර සහ විභාග උගුල්' : 'Special Points, Formulas & Exam Traps'}
                </span>
              </div>
              <ul className="m-0 pl-4 space-y-1 text-xs sm:text-[12.5px] font-sans text-[#181715] leading-snug">
                {studySheet.specialPoints.map((sp, idx) => (
                  <li key={idx}>{sp}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Overall Editable Lesson Note */}
      <div className="rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] px-3.5 py-2.5">
        {!isEditingLessonNote ? (
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-sans font-bold uppercase tracking-wider text-[#78716C]">
                Lesson Revision Note
              </div>
              {lesson.lessonNotes ? (
                <p className="mt-1 text-xs sm:text-[12.5px] font-sans text-[#181715] leading-relaxed whitespace-pre-wrap break-words m-0">
                  {lesson.lessonNotes}
                </p>
              ) : (
                <p className="mt-0.5 text-xs font-sans text-[#78716C] m-0">
                  Add overall formulas, past-paper scores, or things to re-check before exam.
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                playUiSound('tap');
                triggerHaptic('light');
                setIsEditingLessonNote(true);
              }}
              className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-sans font-semibold text-[#57534E] hover:text-[#181715] hover:bg-[#EDEAE2] inline-flex items-center gap-1 flex-shrink-0 cursor-pointer transition-colors"
            >
              <Pencil size={12} />
              <span>{lesson.lessonNotes ? 'Edit' : 'Add'}</span>
            </button>
          </div>
        ) : (
          <div>
            <label className="block text-[11px] font-sans font-bold uppercase tracking-wider text-[#78716C] mb-1">
              Lesson Revision Note
            </label>
            <textarea
              value={lessonNoteDraft}
              onChange={(e) => setLessonNoteDraft(e.target.value)}
              rows={2}
              autoFocus
              placeholder="Write your overall revision reminders for this lesson..."
              className="w-full font-sans text-xs px-3 py-2 rounded-xl border border-[#D6D1C7] bg-[#F6F4EF] text-[#181715] focus:bg-[#FFFDF9] focus:border-[#181715] focus:outline-none resize-y"
            />
            <div className="flex items-center justify-end gap-2 mt-2">
              <AppButton
                variant="secondary"
                onClick={() => {
                  setLessonNoteDraft(lesson.lessonNotes || '');
                  setIsEditingLessonNote(false);
                }}
                className="sk-compact"
              >
                Cancel
              </AppButton>
              <AppButton
                onClick={handleSaveLessonNote}
                className="sk-compact sk-primary-solid"
              >
                <Check size={12} strokeWidth={2.6} />
                <span>Save</span>
              </AppButton>
            </div>
          </div>
        )}
      </div>

      {/* Part-by-Part Breakdown */}
      <div className="rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] divide-y divide-[#EFECE6] overflow-visible">
        {parts.length === 0 ? (
          <div className="p-4 text-xs font-sans text-[#78716C] text-center">
            No parts recorded in this lesson.
          </div>
        ) : (
          parts.map((part, index) => {
            const safeLink = isValidHttpUrl(part.videoLink) ? part.videoLink!.trim() : '';
            const hasPoints = Boolean(part.aiPoints?.length);
            const hasFocus = Boolean(part.aiFocusPoints?.length);
            const hasSpecial = Boolean(part.aiSpecialPoints?.length);
            const isFlagged = Boolean(part.focusFlagged);

            return (
              <div
                key={part.id}
                className={`p-3.5 transition-colors ${isFlagged ? 'bg-[#F9F7F2]/90' : 'bg-[#FFFDF9]'}`}
              >
                {/* Part Header */}
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-sans font-bold text-[11px] text-[#78716C] tabular-nums">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span className="font-sans font-bold text-[13.5px] text-[#181715] break-words">
                        {part.name}
                      </span>
                      {safeLink && (
                        <a
                          href={safeLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => {
                            playUiSound('tap');
                            triggerHaptic('light');
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-sans font-semibold text-[#57534E] hover:text-[#181715] px-1.5 py-0.5 rounded-md hover:bg-[#EDEAE2] transition-colors whitespace-nowrap"
                          title="Open original video"
                        >
                          <Play size={9.5} className="fill-current" />
                          <span>Video</span>
                        </a>
                      )}
                    </div>

                    <div className="text-[11px] font-sans text-[#78716C] mt-0.5 leading-snug">
                      {part.title && (
                        <>
                          <span className="text-[#57534E] font-medium">{part.title}</span>
                          <span aria-hidden="true"> · </span>
                        </>
                      )}
                      <span>{formatSourceLabel(part.aiSourceMode)}</span>
                    </div>
                  </div>

                  {/* Weak-Part Focus Flag Toggle */}
                  <motion.button
                    type="button"
                    onClick={() => {
                      const nextFlag = togglePartFocusFlag(lesson.id, part.id);
                      playUiSound(nextFlag ? 'toggleOn' : 'toggleOff');
                      triggerHaptic('tap');
                    }}
                    whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                    transition={IOS_TAP_SPRING}
                    aria-pressed={isFlagged}
                    className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11.5px] font-sans font-semibold inline-flex items-center gap-1.5 transition-colors flex-shrink-0 cursor-pointer ${
                      isFlagged
                        ? 'bg-[#181715] border-[#181715] text-[#FFFDF9]'
                        : 'bg-[#FFFDF9] border-[#E4E0D8] text-[#57534E] hover:border-[#181715] hover:text-[#181715]'
                    }`}
                    title={isFlagged ? 'Remove focus flag' : 'Flag this part to focus more during revisits'}
                  >
                    <motion.span
                      key={isFlagged ? 'flagged' : 'unflagged'}
                      initial={prefersReduced ? false : { scale: 0.78 }}
                      animate={{ scale: 1 }}
                      transition={prefersReduced ? { duration: 0 } : IOS_BOUNCE_SPRING}
                      className="inline-flex items-center"
                    >
                      <Flag size={11.5} className={isFlagged ? 'fill-current' : ''} />
                    </motion.span>
                    <span>{isFlagged ? 'Focused' : 'Focus'}</span>
                  </motion.button>
                </div>

                {/* Part AI Content */}
                {(hasPoints || hasFocus || hasSpecial) ? (
                  <div className="mt-2.5 flex flex-col gap-2">
                    {hasPoints && (
                      <div>
                        <div className="text-[10.5px] font-sans font-bold uppercase tracking-wider text-[#78716C] mb-1">
                          {isSinhala ? 'වැදගත් කරුණු' : 'Important Points'}
                        </div>
                        <ul className="m-0 pl-4 space-y-1 text-xs font-sans text-[#181715] leading-snug">
                          {part.aiPoints!.map((pt, i) => (
                            <li key={i}>{pt}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {hasFocus && (
                      <div>
                        <div className="text-[10.5px] font-sans font-bold uppercase tracking-wider text-[#57534E] mb-1">
                          {isSinhala ? 'වැඩි අවධානය යොමු කළ යුතු කොටස්' : 'What to Focus On More'}
                        </div>
                        <ul className="m-0 pl-4 space-y-1 text-xs font-sans text-[#181715] leading-snug">
                          {part.aiFocusPoints!.map((pt, i) => (
                            <li key={i}>{pt}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {hasSpecial && (
                      <div className="rounded-lg bg-[#F6F4EF] border border-[#EFECE6] px-3 py-2">
                        <div className="text-[10.5px] font-sans font-bold uppercase tracking-wider text-[#181715] mb-1">
                          {isSinhala ? 'විශේෂ කරුණු සහ සූත්‍ර' : 'Special Points & Formulas'}
                        </div>
                        <ul className="m-0 pl-4 space-y-1 text-xs font-sans text-[#181715] leading-snug">
                          {part.aiSpecialPoints!.map((pt, i) => (
                            <li key={i}>{pt}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="pt-0.5">
                      <button
                        type="button"
                        onClick={() => handleOpenContextModal(part)}
                        className="text-[11px] font-sans font-semibold text-[#78716C] hover:text-[#181715] transition-colors inline-flex items-center gap-1 cursor-pointer"
                      >
                        <FileText size={11} />
                        <span>{part.userContext ? 'Edit pasted notes / re-analyze' : 'Add transcript / extra context'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-2.5 rounded-lg border border-dashed border-[#D6D1C7] bg-[#F9F7F2] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-sans text-[#57534E] leading-snug">
                      {isAnalyzing
                        ? 'Analyzing this part...'
                        : part.aiSourceMode === 'unavailable'
                        ? 'Video captions are unavailable for automatic reading (common on captionless unlisted uploads).'
                        : 'No AI study notes generated for this part yet.'}
                    </span>
                    {!isAnalyzing && (
                      <motion.button
                        type="button"
                        onClick={() => handleOpenContextModal(part)}
                        whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                        transition={IOS_TAP_SPRING}
                        className="min-h-[32px] px-2.5 py-1 rounded-lg border border-[#D6D1C7] bg-[#FFFDF9] hover:border-[#181715] text-[11.5px] font-sans font-semibold text-[#181715] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <FileText size={11.5} />
                        <span>Add Notes / Transcript</span>
                      </motion.button>
                    )}
                  </div>
                )}

                {/* Per-Part Editable Note */}
                <PartNoteEditor lessonId={lesson.id} part={part} />
              </div>
            );
          })
        )}
      </div>

      {/* Add Transcript / Context SpringModal for Unlisted or Captionless Parts */}
      <SpringModal
        isOpen={!!contextPart}
        onClose={() => {
          if (!isSavingContext) setContextPart(null);
        }}
        panelClassName="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-6 border border-[#E4E0D8] shadow-2xl bg-[#FFFDF9] max-h-[90dvh] overflow-y-auto"
      >
        {modalContextPart && (
          <>
            <div className="flex justify-between items-center pb-3 mb-3.5 border-b border-[#EFECE6]">
              <div className="min-w-0 pr-2">
                <h3 className="font-sans text-base font-extrabold text-[#181715] truncate m-0">
                  Add Notes or Transcript
                </h3>
                <p className="text-xs font-sans text-[#78716C] truncate m-0 mt-0.5">
                  {lesson.name} · {modalContextPart.name}
                </p>
              </div>
              <motion.button
                type="button"
                onClick={() => {
                  if (!isSavingContext) setContextPart(null);
                }}
                whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                transition={IOS_TAP_SPRING}
                className="w-9 h-9 flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] rounded-full transition-colors cursor-pointer"
                aria-label="Close"
              >
                <X size={18} />
              </motion.button>
            </div>

            <form onSubmit={handleSaveAndAnalyzePart} className="flex flex-col gap-3.5">
              <div>
                <label className="block text-xs font-sans font-semibold text-[#57534E] mb-1.5">
                  Paste rough lecture notes, key topics, or video transcript
                </label>
                <textarea
                  value={contextInput}
                  onChange={(e) => setContextInput(e.target.value)}
                  rows={5}
                  autoFocus
                  placeholder="e.g. Covered Born-Haber cycle steps, lattice enthalpy vs hydration enthalpy sign convention, common calculation mistake..."
                  className="w-full font-sans text-xs px-3.5 py-2.5 rounded-xl border border-[#E4E0D8] bg-[#F6F4EF] text-[#181715] focus:bg-[#FFFDF9] focus:border-[#181715] focus:outline-none resize-y"
                />
              </div>

              {contextError && (
                <div className="text-xs font-sans text-[#DC2626] bg-[#FEF2F2] border border-red-200 rounded-xl px-3 py-2">
                  {contextError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <AppButton
                  variant="secondary"
                  disabled={isSavingContext}
                  onClick={() => setContextPart(null)}
                  className="sk-compact"
                >
                  Cancel
                </AppButton>
                <AppButton
                  type="submit"
                  disabled={isSavingContext || !contextInput.trim()}
                  className="sk-compact sk-primary-solid"
                >
                  {isSavingContext ? (
                    <>
                      <Loader2 size={13} className="animate-spin" />
                      <span>Analyzing...</span>
                    </>
                  ) : (
                    <span>Save & Generate Points</span>
                  )}
                </AppButton>
              </div>
            </form>
          </>
        )}
      </SpringModal>
    </div>
  );
};
