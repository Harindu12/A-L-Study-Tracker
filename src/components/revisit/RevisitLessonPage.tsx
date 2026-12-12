import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  Flag,
  ImagePlus,
  Loader2,
  Pencil,
  Play,
  RefreshCw,
  Target,
  X,
} from 'lucide-react';
import { Lesson, LessonPart, PartImageAttachment, Revisit, StudySheetSourceMode } from '../../types';
import { getPartStatusKey, useStore } from '../../store';
import { useSakugaFeedback } from '../../sakugaFeedback';
import { parseLocalDate, todayStr } from '../../utils';
import { AppButton, AppCheckbox } from '../ui/Controls';
import { IOS_BOUNCE_SPRING, IOS_TAP_SPRING, SpringModal } from '../ui/MotionPrimitives';

interface RevisitLessonPageProps {
  lesson: Lesson;
  subjectName: string;
  accentColor: string;
  activeRevisit?: Revisit;
  onBack: () => void;
  onToggleRevisitDone?: (revisit: Revisit, nextDone: boolean, targetEl?: HTMLElement | null) => void;
}

interface AttachedPreviewImage extends PartImageAttachment {
  id: string;
  previewUrl: string;
  name: string;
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
      return 'From notes & slide';
    case 'topic':
      return 'From syllabus topic';
    case 'unavailable':
      return 'Needs notes or topic';
    default:
      return 'Not generated';
  }
}

function formatAnalyzedAge(iso?: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const d = new Date(ts);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatShortDate(dateStr: string): string {
  return parseLocalDate(dateStr).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatRevisitTiming(revisit: Revisit, today: string): { label: string; isOverdue: boolean } {
  if (revisit.done) {
    return { label: 'Completed', isOverdue: false };
  }
  const target = parseLocalDate(revisit.date).getTime();
  const base = parseLocalDate(today).getTime();
  const delta = Math.round((target - base) / 86_400_000);
  if (delta < 0) {
    const abs = Math.abs(delta);
    return { label: abs === 1 ? '1d overdue' : `${abs}d overdue`, isOverdue: true };
  }
  if (delta === 0) return { label: 'Due today', isOverdue: false };
  if (delta === 1) return { label: 'Tomorrow', isOverdue: false };
  return { label: `In ${delta} days`, isOverdue: false };
}

function partHasAiContent(part: LessonPart): boolean {
  return Boolean(
    part.aiSourceMode &&
      part.aiSourceMode !== 'unavailable' &&
      ((part.aiPoints && part.aiPoints.length > 0) ||
        (part.aiFocusPoints && part.aiFocusPoints.length > 0) ||
        (part.aiSpecialPoints && part.aiSpecialPoints.length > 0))
  );
}

async function compressImageToAttachment(file: File): Promise<AttachedPreviewImage> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const imageEl = new Image();
      imageEl.onload = () => resolve(imageEl);
      imageEl.onerror = () => reject(new Error('Could not read image file.'));
      imageEl.src = objectUrl;
    });

    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not prepare image canvas.');
    }
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    const commaIdx = dataUrl.indexOf(',');
    const base64Data = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;

    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      mimeType: 'image/jpeg',
      data: base64Data,
      previewUrl: dataUrl,
      name: file.name || 'Slide photo',
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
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
    setIsEditing(false);
  }, [part.id, part.userNote]);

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
      <div className="pt-4 border-t border-[#EFECE6]">
        <button
          type="button"
          onClick={() => {
            playUiSound('tap');
            triggerHaptic('light');
            setIsEditing(true);
          }}
          className="inline-flex items-center gap-1.5 text-xs font-sans font-semibold text-[#78716C] hover:text-[#181715] transition-colors cursor-pointer py-1.5 min-h-[38px]"
        >
          <Pencil size={13} />
          <span>Add personal note for this part</span>
        </button>
      </div>
    );
  }

  if (!isEditing && part.userNote) {
    return (
      <div className="pt-4 border-t border-[#EFECE6] flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-sans font-bold uppercase tracking-wider text-[#78716C]">
            Your Note
          </div>
          <p className="mt-1.5 text-[13.5px] font-sans text-[#181715] leading-relaxed whitespace-pre-wrap break-words m-0">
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
          className="w-9 h-9 rounded-lg flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] transition-colors flex-shrink-0 cursor-pointer"
          title="Edit note"
        >
          <Pencil size={14} />
        </button>
      </div>
    );
  }

  return (
    <div className="pt-4 border-t border-[#EFECE6]">
      <label className="block text-[11px] font-sans font-bold uppercase tracking-wider text-[#78716C] mb-1.5">
        Your Note for {part.name}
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
        rows={3}
        autoFocus
        placeholder="Jot key tricks, page numbers, or mistakes to avoid..."
        className="w-full font-sans text-[13px] px-3.5 py-2.5 rounded-xl border border-[#D6D1C7] bg-[#F6F4EF] text-[#181715] focus:bg-[#FFFDF9] focus:border-[#181715] focus:outline-none resize-y"
      />
      <div className="flex items-center justify-end gap-2 mt-2.5">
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
        <AppButton onClick={handleSave} className="sk-compact sk-primary-solid">
          <Check size={13} strokeWidth={2.5} />
          <span>Save Note</span>
        </AppButton>
      </div>
    </div>
  );
};

export const RevisitLessonPage: React.FC<RevisitLessonPageProps> = React.memo(
  ({ lesson, subjectName, accentColor, activeRevisit, onBack, onToggleRevisitDone }) => {
    const {
      partAnalysisStatus,
      lessonRecapStatus,
      analyzePartForRevisit,
      synthesizeLessonRecapForRevisit,
      togglePartFocusFlag,
      updateLessonNotes,
      revisitLanguage,
    } = useStore();
    const prefersReduced = useReducedMotion();
    const { showToast, playUiSound, triggerHaptic } = useSakugaFeedback();
    const today = todayStr();

    const parts = lesson.parts || [];
    const studySheet = lesson.studySheet;
    const flaggedParts = useMemo(() => parts.filter((p) => p.focusFlagged), [parts]);
    const recapStatus = lessonRecapStatus[lesson.id];
    const isRecapUpdating = recapStatus?.state === 'analyzing';

    const analyzedPartCount = useMemo(
      () => parts.filter((p) => partHasAiContent(p)).length,
      [parts]
    );

    const [selectedPartId, setSelectedPartId] = useState<string | null>(() => {
      const flagged = parts.find((p) => p.focusFlagged);
      if (flagged) return flagged.id;
      const analyzed = parts.find((p) => partHasAiContent(p));
      if (analyzed) return analyzed.id;
      return parts[0]?.id ?? null;
    });

    // Keep selectedPartId valid if lesson parts change
    useEffect(() => {
      if (parts.length === 0) {
        if (selectedPartId !== null) setSelectedPartId(null);
        return;
      }
      if (!selectedPartId || !parts.some((p) => p.id === selectedPartId)) {
        const flagged = parts.find((p) => p.focusFlagged);
        const analyzed = parts.find((p) => partHasAiContent(p));
        setSelectedPartId((flagged || analyzed || parts[0]).id);
      }
    }, [parts, selectedPartId]);

    const selectedPartIndex = useMemo(() => {
      if (!selectedPartId || parts.length === 0) return -1;
      return parts.findIndex((p) => p.id === selectedPartId);
    }, [parts, selectedPartId]);

    const selectedPart =
      selectedPartIndex >= 0 ? parts[selectedPartIndex] : parts[0];

    const prevPart = selectedPartIndex > 0 ? parts[selectedPartIndex - 1] : undefined;
    const nextPart =
      selectedPartIndex >= 0 && selectedPartIndex < parts.length - 1
        ? parts[selectedPartIndex + 1]
        : undefined;

    const partReaderRef = useRef<HTMLDivElement | null>(null);

    const [lessonNoteDraft, setLessonNoteDraft] = useState(lesson.lessonNotes || '');
    const [isEditingLessonNote, setIsEditingLessonNote] = useState(false);

    // Modal state for adding pasted notes/transcript OR slide/whiteboard photos for a single part
    const [contextPart, setContextPart] = useState<LessonPart | null>(null);
    const lastContextPartRef = useRef<LessonPart | null>(contextPart);
    if (contextPart) lastContextPartRef.current = contextPart;
    const modalContextPart = contextPart || lastContextPartRef.current;

    const [contextInput, setContextInput] = useState('');
    const [attachedImages, setAttachedImages] = useState<AttachedPreviewImage[]>([]);
    const [isSavingContext, setIsSavingContext] = useState(false);
    const [contextError, setContextError] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    useEffect(() => {
      setLessonNoteDraft(lesson.lessonNotes || '');
    }, [lesson.lessonNotes]);

    const handleSelectPart = (partId: string, scrollReaderIntoView = false) => {
      if (partId === selectedPartId) return;
      playUiSound('tap');
      triggerHaptic('light');
      setSelectedPartId(partId);
      if (scrollReaderIntoView) {
        requestAnimationFrame(() => {
          partReaderRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
    };

    const handleGeneratePart = async (
      part: LessonPart,
      options?: { allowTopicOnly?: boolean }
    ) => {
      const partKey = getPartStatusKey(lesson.id, part.id);
      if (partAnalysisStatus[partKey]?.state === 'analyzing') return;

      playUiSound('tap');
      triggerHaptic('light');

      const res = await analyzePartForRevisit(lesson.id, part.id, {
        language: revisitLanguage,
        allowTopicOnly: options?.allowTopicOnly,
      });

      if (res.ok) {
        playUiSound('toggleOn');
        triggerHaptic('snap');
        showToast(`Notes ready for ${part.name}`);
      } else if (res.needsContext) {
        playUiSound('tap');
        showToast('Private video — add notes or generate from topic');
      }
    };

    const handleRefreshRecap = async () => {
      if (isRecapUpdating || analyzedPartCount === 0) return;
      playUiSound('tap');
      triggerHaptic('light');
      const res = await synthesizeLessonRecapForRevisit(lesson.id, revisitLanguage);
      if (res.ok) {
        playUiSound('toggleOn');
        triggerHaptic('snap');
        showToast('Lesson recap updated');
      }
    };

    const handleOpenContextModal = (part: LessonPart) => {
      playUiSound('tap');
      triggerHaptic('light');
      setContextPart(part);
      setContextInput(part.userContext || '');
      setAttachedImages([]);
      setContextError(null);
    };

    const handleImageFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files: File[] = e.target.files ? Array.from(e.target.files) : [];
      e.target.value = '';
      if (files.length === 0) return;

      const remainingSlots = Math.max(0, 2 - attachedImages.length);
      if (remainingSlots === 0) {
        setContextError('Maximum 2 slide or whiteboard photos per generation.');
        return;
      }

      setContextError(null);
      const nextBatch: AttachedPreviewImage[] = [];
      for (const file of files.slice(0, remainingSlots)) {
        if (!file.type.startsWith('image/')) {
          setContextError('Please select JPG, PNG, or WebP image files.');
          continue;
        }
        try {
          const compressed = await compressImageToAttachment(file);
          nextBatch.push(compressed);
        } catch {
          setContextError('Could not process one of the selected images.');
        }
      }
      if (nextBatch.length > 0) {
        setAttachedImages((prev) => [...prev, ...nextBatch].slice(0, 2));
      }
    };

    const handleSaveAndAnalyzePart = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!contextPart || isSavingContext) return;
      if (!contextInput.trim() && attachedImages.length === 0) {
        setContextError('Paste class notes or attach a slide/whiteboard photo first.');
        return;
      }

      setIsSavingContext(true);
      setContextError(null);

      const res = await analyzePartForRevisit(lesson.id, contextPart.id, {
        overrideUserContext: contextInput,
        images: attachedImages.map(({ mimeType, data }) => ({ mimeType, data })),
        language: revisitLanguage,
      });

      setIsSavingContext(false);
      if (res.ok) {
        playUiSound('toggleOn');
        triggerHaptic('snap');
        showToast('Part notes generated');
        setAttachedImages([]);
        setContextPart(null);
      } else if (res.needsContext) {
        setContextError('Please add a few more details or attach a clearer photo.');
      } else {
        setContextError(res.error || 'Could not generate notes for this part right now.');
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

    const timing = activeRevisit ? formatRevisitTiming(activeRevisit, today) : null;
    const hasOverview = Boolean(studySheet?.overview);
    const hasSpecialPoints = Boolean(studySheet?.specialPoints && studySheet.specialPoints.length > 0);
    const hasRecapContent = hasOverview || hasSpecialPoints;

    return (
      <div className="flex flex-col gap-5 sm:gap-6">
        {/* Desktop Back & Title Header (Mobile uses App.tsx sticky bar with Back arrow) */}
        <div className="hidden md:flex items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <motion.button
              type="button"
              whileTap={prefersReduced ? undefined : { scale: 0.96 }}
              transition={IOS_TAP_SPRING}
              onClick={() => {
                playUiSound('tab');
                triggerHaptic('light');
                onBack();
              }}
              className="min-h-[38px] mt-0.5 inline-flex items-center gap-1.5 text-xs font-sans font-semibold text-[#181715] hover:bg-[#EDEAE2] py-2 px-3 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] transition-colors cursor-pointer whitespace-nowrap flex-shrink-0"
            >
              <ArrowLeft size={15} strokeWidth={2.2} />
              <span>Revisit</span>
            </motion.button>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap text-xs font-sans text-[#78716C] tabular-nums">
                <span
                  className="inline-flex items-center gap-1.5 font-semibold"
                  style={{ color: accentColor }}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-[3px] flex-shrink-0"
                    style={{ backgroundColor: accentColor }}
                    aria-hidden="true"
                  />
                  <span>{subjectName}</span>
                </span>
                {activeRevisit && timing && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{activeRevisit.type}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatShortDate(activeRevisit.date)}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        timing.isOverdue
                          ? 'text-[#DC2626] font-semibold'
                          : activeRevisit.done
                          ? 'text-[#16A34A] font-semibold'
                          : 'text-[#57534E] font-medium'
                      }
                    >
                      {timing.label}
                    </span>
                  </>
                )}
              </div>
              <h1 className="font-sans text-2xl font-extrabold text-[#181715] tracking-tight m-0 mt-1 break-words">
                {lesson.name}
              </h1>
            </div>
          </div>

          {activeRevisit && onToggleRevisitDone && (
            <div className="flex-shrink-0 pt-0.5">
              <AppButton
                variant={activeRevisit.done ? 'secondary' : 'primary'}
                onClick={(e) =>
                  onToggleRevisitDone(
                    activeRevisit,
                    !activeRevisit.done,
                    (e?.currentTarget as HTMLElement) || null
                  )
                }
              >
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Check size={15} strokeWidth={2.4} />
                  <span>{activeRevisit.done ? 'Reviewed' : 'Mark Reviewed'}</span>
                </span>
              </AppButton>
            </div>
          )}
        </div>

        {/* Mobile Compact Context Strip (Subject + Revisit Timing + Quick Review Toggle) */}
        <div className="md:hidden bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl px-4 py-3 flex items-center justify-between gap-3 shadow-[0_1px_2px_rgba(24,23,21,0.03)]">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap text-xs font-sans text-[#78716C] tabular-nums">
              <span
                className="inline-flex items-center gap-1.5 font-semibold"
                style={{ color: accentColor }}
              >
                <span
                  className="w-2 h-2 rounded-[3px] flex-shrink-0"
                  style={{ backgroundColor: accentColor }}
                  aria-hidden="true"
                />
                <span>{subjectName}</span>
              </span>
              {activeRevisit && timing && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{activeRevisit.type}</span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      timing.isOverdue
                        ? 'text-[#DC2626] font-semibold'
                        : activeRevisit.done
                        ? 'text-[#16A34A] font-semibold'
                        : 'text-[#181715] font-semibold'
                    }
                  >
                    {timing.label}
                  </span>
                </>
              )}
            </div>
          </div>

          {activeRevisit && onToggleRevisitDone && (
            <div className="flex items-center gap-2 flex-shrink-0">
              <AppCheckbox
                checked={activeRevisit.done}
                onChange={(nextDone, el) => onToggleRevisitDone(activeRevisit, nextDone, el)}
                ariaLabel={activeRevisit.done ? 'Mark revisit pending' : 'Mark revisit complete'}
              />
              <span className="text-xs font-sans font-semibold text-[#181715]">
                {activeRevisit.done ? 'Reviewed' : 'Done'}
              </span>
            </div>
          )}
        </div>

        {/* TOP BAND: Lesson Recap, Cross-Part Special Points, Priority Focus & Lesson Note */}
        <section
          aria-label="Lesson recap and overview"
          className="flex flex-col gap-4"
        >
          <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(24,23,21,0.03)] flex flex-col gap-5">
            {/* Recap Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EFECE6]">
              <div className="min-w-0">
                <h2 className="font-sans text-sm sm:text-base font-extrabold text-[#181715] m-0">
                  Lesson Recap &amp; Highlights
                </h2>
                <div className="flex items-center gap-1.5 flex-wrap mt-1 text-xs font-sans text-[#78716C] tabular-nums">
                  <span>
                    {analyzedPartCount}/{parts.length} {parts.length === 1 ? 'part' : 'parts'} ready
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>AI output: {revisitLanguage === 'si' ? 'Sinhala' : 'English'}</span>
                  {studySheet?.generatedAt && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Updated {formatAnalyzedAge(studySheet.generatedAt)}</span>
                    </>
                  )}
                  {flaggedParts.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold" style={{ color: accentColor }}>
                        {flaggedParts.length} focus {flaggedParts.length === 1 ? 'part' : 'parts'}
                      </span>
                    </>
                  )}
                </div>
              </div>

              {analyzedPartCount > 0 && (
                <AppButton
                  variant="secondary"
                  onClick={handleRefreshRecap}
                  disabled={isRecapUpdating}
                  className="sk-compact flex-shrink-0 min-h-[38px]"
                >
                  <RefreshCw size={13} className={isRecapUpdating ? 'animate-spin' : ''} />
                  <span className="whitespace-nowrap">
                    {isRecapUpdating ? 'Updating recap...' : 'Update Recap'}
                  </span>
                </AppButton>
              )}
            </div>

            {/* Recap Error Banner */}
            {recapStatus?.state === 'error' && recapStatus.error && (
              <div className="px-4 py-3 rounded-xl border border-red-200 bg-[#FEF2F2]/75 flex items-start justify-between gap-3 text-xs font-sans text-[#991B1B]">
                <div className="flex items-start gap-2 min-w-0">
                  <AlertTriangle size={14} className="text-[#DC2626] flex-shrink-0 mt-0.5" />
                  <span className="leading-snug break-words">{recapStatus.error}</span>
                </div>
                <button
                  type="button"
                  onClick={handleRefreshRecap}
                  disabled={isRecapUpdating}
                  className="text-xs font-bold text-[#991B1B] underline hover:no-underline whitespace-nowrap flex-shrink-0 cursor-pointer"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Core Recap & Cross-Part Special Points */}
            {hasRecapContent ? (
              <div
                className={
                  hasOverview && hasSpecialPoints
                    ? 'grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6'
                    : 'flex flex-col gap-5'
                }
              >
                {hasOverview && (
                  <div className={hasSpecialPoints ? 'lg:col-span-7' : ''}>
                    <div className="flex items-center gap-1.5 text-[11px] font-sans font-bold uppercase tracking-wider text-[#78716C] mb-2">
                      <BookOpen size={13} />
                      <span>Core Lesson Recap</span>
                    </div>
                    <p className="text-[13.5px] sm:text-[14px] font-sans text-[#181715] leading-relaxed m-0 whitespace-pre-line">
                      {studySheet!.overview}
                    </p>
                  </div>
                )}

                {hasSpecialPoints && (
                  <div
                    className={
                      hasOverview
                        ? 'lg:col-span-5 pt-4 border-t border-[#EFECE6] lg:pt-0 lg:border-t-0 lg:border-l lg:border-[#EFECE6] lg:pl-6'
                        : ''
                    }
                  >
                    <div className="flex items-center gap-1.5 text-[11px] font-sans font-bold uppercase tracking-wider text-[#78716C] mb-2">
                      <Target size={13} />
                      <span>Special Points, Formulas &amp; Exam Traps</span>
                    </div>
                    <ul className="m-0 pl-4 space-y-2 text-[13.5px] font-sans text-[#181715] leading-relaxed">
                      {studySheet!.specialPoints!.map((sp, idx) => (
                        <li key={idx}>{sp}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-[#D6D1C7] bg-[#F9F7F2] px-4 py-4 text-[13px] font-sans text-[#57534E] leading-relaxed">
                {analyzedPartCount > 0
                  ? 'Tap Update Recap above to synthesize a combined Core Lesson Recap and formula list from your generated parts.'
                  : 'No combined lesson recap yet. Select a part card below and tap Generate to build notes one part at a time.'}
              </div>
            )}
          </div>

          {/* Priority Focus Areas & Overall Lesson Note */}
          <div
            className={
              flaggedParts.length > 0
                ? 'grid grid-cols-1 lg:grid-cols-2 gap-4'
                : 'flex flex-col'
            }
          >
            {flaggedParts.length > 0 && (
              <div className="rounded-2xl border border-[#D6D1C7] bg-[#FFFDF9] p-4 sm:p-5 shadow-[0_1px_2px_rgba(24,23,21,0.03)]">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-1.5 text-xs font-sans font-bold text-[#181715]">
                    <Flag size={13.5} style={{ color: accentColor }} className="fill-current" />
                    <span>Priority Focus Areas ({flaggedParts.length})</span>
                  </div>
                  <span className="text-[11px] font-sans text-[#78716C]">Tap to open part</span>
                </div>

                <div className="flex flex-col gap-3">
                  {flaggedParts.map((fp) => {
                    const topFocus = [
                      ...(fp.aiFocusPoints || []),
                      ...(fp.aiSpecialPoints || []),
                      ...(fp.aiPoints || []),
                    ].slice(0, 2);

                    return (
                      <button
                        key={`priority-${fp.id}`}
                        type="button"
                        onClick={() => handleSelectPart(fp.id, true)}
                        className="text-left w-full pt-2.5 first:pt-0 border-t first:border-t-0 border-[#EFECE6] hover:bg-[#FAF8F4] rounded-lg px-2 -mx-2 py-1 transition-colors cursor-pointer"
                      >
                        <div className="font-sans font-semibold text-[13px] text-[#181715] flex items-center justify-between gap-2">
                          <span className="truncate">
                            {fp.name}
                            {fp.title ? ` — ${fp.title}` : ''}
                          </span>
                          <ChevronRight size={14} className="text-[#78716C] flex-shrink-0" />
                        </div>
                        {topFocus.length > 0 ? (
                          <ul className="m-0 mt-1 pl-4 text-xs font-sans text-[#57534E] space-y-1 leading-relaxed">
                            {topFocus.map((pt, i) => (
                              <li key={i}>{pt}</li>
                            ))}
                          </ul>
                        ) : fp.userNote ? (
                          <p className="m-0 mt-1 text-xs font-sans text-[#57534E] leading-relaxed">
                            {fp.userNote}
                          </p>
                        ) : (
                          <p className="m-0 mt-1 text-xs font-sans text-[#78716C] leading-relaxed">
                            Marked for extra revision attention.
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Overall Editable Lesson Note */}
            <div className="rounded-2xl border border-[#E4E0D8] bg-[#FFFDF9] p-4 sm:p-5 shadow-[0_1px_2px_rgba(24,23,21,0.03)]">
              {!isEditingLessonNote ? (
                <div className="flex items-start justify-between gap-3 h-full">
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-sans font-bold uppercase tracking-wider text-[#78716C]">
                      Lesson Revision Note
                    </div>
                    {lesson.lessonNotes ? (
                      <p className="mt-2 text-[13.5px] font-sans text-[#181715] leading-relaxed whitespace-pre-wrap break-words m-0">
                        {lesson.lessonNotes}
                      </p>
                    ) : (
                      <p className="mt-1.5 text-[13px] font-sans text-[#78716C] leading-relaxed m-0">
                        Add overall formulas, past-paper scores, or reminders to re-check before the exam.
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
                    className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-sans font-semibold text-[#57534E] hover:text-[#181715] hover:bg-[#EDEAE2] inline-flex items-center gap-1.5 flex-shrink-0 cursor-pointer transition-colors"
                  >
                    <Pencil size={12.5} />
                    <span>{lesson.lessonNotes ? 'Edit' : 'Add'}</span>
                  </button>
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-sans font-bold uppercase tracking-wider text-[#78716C] mb-1.5">
                    Lesson Revision Note
                  </label>
                  <textarea
                    value={lessonNoteDraft}
                    onChange={(e) => setLessonNoteDraft(e.target.value)}
                    rows={3}
                    autoFocus
                    placeholder="Write your overall revision reminders for this lesson..."
                    className="w-full font-sans text-[13px] px-3.5 py-2.5 rounded-xl border border-[#D6D1C7] bg-[#F6F4EF] text-[#181715] focus:bg-[#FFFDF9] focus:border-[#181715] focus:outline-none resize-y"
                  />
                  <div className="flex items-center justify-end gap-2 mt-2.5">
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
                    <AppButton onClick={handleSaveLessonNote} className="sk-compact sk-primary-solid">
                      <Check size={13} strokeWidth={2.5} />
                      <span>Save</span>
                    </AppButton>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* MIDDLE BAND: Clean Part Selector Cards */}
        <section aria-label="Lesson parts selector" className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <h2 className="font-sans text-sm sm:text-base font-extrabold text-[#181715] m-0">
              Lesson Parts
            </h2>
            <span className="text-xs font-sans text-[#78716C] tabular-nums">
              {parts.length} {parts.length === 1 ? 'part' : 'parts'}
              {analyzedPartCount > 0 ? ` · ${analyzedPartCount} ready` : ''}
            </span>
          </div>

          {parts.length === 0 ? (
            <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl p-6 text-center text-sm font-sans text-[#78716C]">
              No parts recorded in this lesson.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3">
              {parts.map((part, idx) => {
                const isSelected = selectedPart?.id === part.id;
                const isReady = partHasAiContent(part);
                const isFlagged = Boolean(part.focusFlagged);
                const partKey = getPartStatusKey(lesson.id, part.id);
                const isAnalyzing = partAnalysisStatus[partKey]?.state === 'analyzing';

                return (
                  <motion.button
                    key={part.id}
                    type="button"
                    onClick={() => handleSelectPart(part.id)}
                    whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                    transition={IOS_TAP_SPRING}
                    aria-pressed={isSelected}
                    className={`min-h-[82px] p-3.5 rounded-2xl border text-left flex flex-col justify-between gap-2 transition-colors cursor-pointer select-none ${
                      isSelected
                        ? 'bg-[#181715] border-[#181715] text-[#FFFDF9] shadow-[0_8px_20px_-10px_rgba(24,23,21,0.4)]'
                        : 'bg-[#FFFDF9] border-[#E4E0D8] text-[#181715] hover:border-[#181715]/45 hover:bg-[#FAF8F4] shadow-[0_1px_2px_rgba(24,23,21,0.03)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 w-full">
                      <span
                        className={`font-sans text-[11px] font-bold tabular-nums ${
                          isSelected ? 'text-[#D6D1C7]' : 'text-[#78716C]'
                        }`}
                      >
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {isAnalyzing && (
                          <Loader2
                            size={12}
                            className={`animate-spin ${isSelected ? 'text-[#FFFDF9]' : 'text-[#181715]'}`}
                          />
                        )}
                        {isFlagged && (
                          <Flag
                            size={11.5}
                            className="fill-current"
                            style={{ color: isSelected ? '#FFFDF9' : accentColor }}
                          />
                        )}
                        {!isAnalyzing && isReady && (
                          <span
                            className={`w-2 h-2 rounded-full ${
                              isSelected ? 'bg-[#4ADE80]' : 'bg-[#16A34A]'
                            }`}
                            aria-label="Notes ready"
                          />
                        )}
                      </div>
                    </div>

                    <div className="font-sans font-bold text-[13px] sm:text-[13.5px] leading-snug line-clamp-2 break-words">
                      {part.name}
                    </div>

                    <div
                      className={`text-[11px] font-sans truncate ${
                        isSelected ? 'text-[#D6D1C7]' : 'text-[#78716C]'
                      }`}
                    >
                      {isAnalyzing ? 'Generating...' : formatSourceLabel(part.aiSourceMode)}
                    </div>
                  </motion.button>
                );
              })}
            </div>
          )}
        </section>

        {/* BOTTOM BAND: Spacious Focused Part Reader */}
        {selectedPart && (() => {
          const safeLink = isValidHttpUrl(selectedPart.videoLink)
            ? selectedPart.videoLink!.trim()
            : '';
          const hasPoints = Boolean(selectedPart.aiPoints?.length);
          const hasFocus = Boolean(selectedPart.aiFocusPoints?.length);
          const hasSpecial = Boolean(selectedPart.aiSpecialPoints?.length);
          const hasPartAi = hasPoints || hasFocus || hasSpecial;
          const isFlagged = Boolean(selectedPart.focusFlagged);

          const partKey = getPartStatusKey(lesson.id, selectedPart.id);
          const partStatus = partAnalysisStatus[partKey];
          const isPartAnalyzing = partStatus?.state === 'analyzing';
          const isPartError = partStatus?.state === 'error';
          const isPartNeedsContext =
            partStatus?.state === 'needs_context' ||
            (!hasPartAi && selectedPart.aiSourceMode === 'unavailable');

          return (
            <section
              ref={partReaderRef}
              aria-label={`Study notes for ${selectedPart.name}`}
              className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(24,23,21,0.03)] flex flex-col gap-5"
            >
              {/* Reader Header */}
              <div className="flex items-start justify-between gap-3 flex-wrap sm:flex-nowrap pb-4 border-b border-[#EFECE6]">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap text-xs font-sans text-[#78716C] tabular-nums">
                    <span className="font-bold text-[#181715]">
                      Part {String(selectedPartIndex + 1).padStart(2, '0')} of{' '}
                      {String(parts.length).padStart(2, '0')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatSourceLabel(selectedPart.aiSourceMode)}</span>
                    {selectedPart.aiAnalyzedAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{formatAnalyzedAge(selectedPart.aiAnalyzedAt)}</span>
                      </>
                    )}
                  </div>

                  <h3 className="font-sans text-base sm:text-lg font-extrabold text-[#181715] m-0 mt-1 break-words">
                    {selectedPart.name}
                  </h3>

                  {selectedPart.title && (
                    <p className="text-xs sm:text-[13px] font-sans text-[#57534E] m-0 mt-0.5 break-words">
                      {selectedPart.title}
                    </p>
                  )}
                </div>

                {/* Controls: Video + On-Command Generate + Focus Toggle */}
                <div className="flex items-center gap-2 flex-wrap flex-shrink-0">
                  {safeLink && (
                    <a
                      href={safeLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        playUiSound('tap');
                        triggerHaptic('light');
                      }}
                      className="min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] hover:border-[#181715] text-xs font-sans font-semibold text-[#57534E] hover:text-[#181715] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                      title="Open video in new tab"
                    >
                      <Play size={11.5} className="fill-current" />
                      <span>Video</span>
                    </a>
                  )}

                  <motion.button
                    type="button"
                    disabled={isPartAnalyzing}
                    onClick={() => handleGeneratePart(selectedPart)}
                    whileTap={prefersReduced || isPartAnalyzing ? undefined : { scale: 0.96 }}
                    transition={IOS_TAP_SPRING}
                    className={`min-h-[40px] sm:min-h-[36px] px-3.5 py-1.5 rounded-xl border text-xs font-sans font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                      hasPartAi
                        ? 'bg-[#FFFDF9] border-[#E4E0D8] text-[#57534E] hover:border-[#181715] hover:text-[#181715]'
                        : 'bg-[#181715] border-[#181715] text-[#FFFDF9] hover:bg-[#2E2C28]'
                    }`}
                  >
                    {isPartAnalyzing ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : hasPartAi ? (
                      <RefreshCw size={13} />
                    ) : (
                      <BookOpen size={13} />
                    )}
                    <span>
                      {isPartAnalyzing
                        ? 'Generating...'
                        : hasPartAi
                        ? 'Refresh'
                        : 'Generate'}
                    </span>
                  </motion.button>

                  <motion.button
                    type="button"
                    onClick={() => {
                      const nextFlag = togglePartFocusFlag(lesson.id, selectedPart.id);
                      playUiSound(nextFlag ? 'toggleOn' : 'toggleOff');
                      triggerHaptic('tap');
                    }}
                    whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                    transition={IOS_TAP_SPRING}
                    aria-pressed={isFlagged}
                    className={`min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-sans font-semibold inline-flex items-center gap-1.5 transition-colors flex-shrink-0 whitespace-nowrap cursor-pointer ${
                      isFlagged
                        ? 'bg-[#181715] border-[#181715] text-[#FFFDF9]'
                        : 'bg-[#FFFDF9] border-[#E4E0D8] text-[#57534E] hover:border-[#181715] hover:text-[#181715]'
                    }`}
                    title={isFlagged ? 'Remove focus flag' : 'Flag this part to focus more'}
                  >
                    <motion.span
                      key={isFlagged ? 'flagged' : 'unflagged'}
                      initial={prefersReduced ? false : { scale: 0.78 }}
                      animate={{ scale: 1 }}
                      transition={prefersReduced ? { duration: 0 } : IOS_BOUNCE_SPRING}
                      className="inline-flex items-center"
                    >
                      <Flag size={12.5} className={isFlagged ? 'fill-current' : ''} />
                    </motion.span>
                    <span>{isFlagged ? 'Focused' : 'Focus'}</span>
                  </motion.button>
                </div>
              </div>

              {/* Analyzing Status Banner */}
              {isPartAnalyzing && (
                <div className="rounded-xl border border-[#E4E0D8] bg-[#F9F7F2] px-4 py-3 flex items-center gap-2.5 text-[13px] font-sans text-[#181715]">
                  <Loader2 size={14} className="animate-spin flex-shrink-0" />
                  <span>Generating study notes for {selectedPart.name}...</span>
                </div>
              )}

              {/* Error Banner */}
              {isPartError && partStatus?.error && (
                <div className="px-4 py-3 rounded-xl border border-red-200 bg-[#FEF2F2]/75 flex items-start justify-between gap-3 text-xs font-sans text-[#991B1B]">
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertTriangle size={14} className="text-[#DC2626] flex-shrink-0 mt-0.5" />
                    <span className="leading-snug break-words">{partStatus.error}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleGeneratePart(selectedPart)}
                    className="text-xs font-bold text-[#991B1B] underline hover:no-underline whitespace-nowrap flex-shrink-0 cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}

              {/* AI Study Content (Spacious Reading Layout) */}
              {hasPartAi ? (
                <div className="flex flex-col gap-5">
                  {hasPoints && (
                    <div>
                      <div className="text-[11px] font-sans font-bold uppercase tracking-wider text-[#78716C] mb-2">
                        Important Points
                      </div>
                      <ul className="m-0 pl-5 space-y-2 text-[13.5px] sm:text-[14px] font-sans text-[#181715] leading-relaxed">
                        {selectedPart.aiPoints!.map((pt, i) => (
                          <li key={i}>{pt}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {hasFocus && (
                    <div className={hasPoints ? 'pt-4 border-t border-[#EFECE6]' : ''}>
                      <div className="text-[11px] font-sans font-bold uppercase tracking-wider text-[#57534E] mb-2">
                        What to Focus On More
                      </div>
                      <ul className="m-0 pl-5 space-y-2 text-[13.5px] sm:text-[14px] font-sans text-[#181715] leading-relaxed">
                        {selectedPart.aiFocusPoints!.map((pt, i) => (
                          <li key={i}>{pt}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {hasSpecial && (
                    <div className="rounded-xl bg-[#F6F4EF] border border-[#EFECE6] p-4 sm:p-4.5">
                      <div className="text-[11px] font-sans font-bold uppercase tracking-wider text-[#181715] mb-2">
                        Special Points &amp; Formulas
                      </div>
                      <ul className="m-0 pl-5 space-y-2 text-[13.5px] sm:text-[14px] font-sans text-[#181715] leading-relaxed">
                        {selectedPart.aiSpecialPoints!.map((pt, i) => (
                          <li key={i}>{pt}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => handleOpenContextModal(selectedPart)}
                      className="text-xs font-sans font-semibold text-[#78716C] hover:text-[#181715] transition-colors inline-flex items-center gap-1.5 cursor-pointer py-1.5 min-h-[36px]"
                    >
                      <FileText size={13} />
                      <span>
                        {selectedPart.userContext
                          ? 'Edit pasted notes / add slide photo'
                          : 'Add notes or slide photo to refine'}
                      </span>
                    </button>
                  </div>
                </div>
              ) : !isPartAnalyzing && isPartNeedsContext ? (
                <div className="rounded-xl border border-dashed border-[#D6D1C7] bg-[#F9F7F2] p-4 sm:p-5 flex flex-col gap-3">
                  <span className="text-[13.5px] font-sans text-[#57534E] leading-relaxed">
                    Private or unlisted video without readable captions. Add quick notes or a slide photo, or generate syllabus checkpoints from the topic.
                  </span>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <motion.button
                      type="button"
                      onClick={() => handleOpenContextModal(selectedPart)}
                      whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                      transition={IOS_TAP_SPRING}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#181715] bg-[#181715] text-[#FFFDF9] hover:bg-[#2E2C28] text-xs font-sans font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <ImagePlus size={14} />
                      <span>Add Notes / Slide Photo</span>
                    </motion.button>

                    <motion.button
                      type="button"
                      onClick={() => handleGeneratePart(selectedPart, { allowTopicOnly: true })}
                      whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                      transition={IOS_TAP_SPRING}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#D6D1C7] bg-[#FFFDF9] hover:border-[#181715] text-xs font-sans font-semibold text-[#181715] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <BookOpen size={14} />
                      <span>Generate from Topic</span>
                    </motion.button>
                  </div>
                </div>
              ) : !isPartAnalyzing && !isPartError ? (
                <div className="rounded-xl border border-dashed border-[#D6D1C7] bg-[#F9F7F2] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[13.5px] font-sans text-[#57534E] leading-relaxed">
                    Tap Generate above to build study notes for this part, or attach class notes / a slide photo.
                  </span>
                  <motion.button
                    type="button"
                    onClick={() => handleOpenContextModal(selectedPart)}
                    whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                    transition={IOS_TAP_SPRING}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#D6D1C7] bg-[#FFFDF9] hover:border-[#181715] text-xs font-sans font-semibold text-[#181715] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <ImagePlus size={14} />
                    <span>Add Notes / Photo</span>
                  </motion.button>
                </div>
              ) : null}

              {/* Per-Part Personal Note */}
              <PartNoteEditor lessonId={lesson.id} part={selectedPart} />

              {/* Previous / Next Part Steppers */}
              {parts.length > 1 && (
                <div className="pt-4 border-t border-[#EFECE6] flex items-center justify-between gap-3">
                  <motion.button
                    type="button"
                    disabled={!prevPart}
                    onClick={() => prevPart && handleSelectPart(prevPart.id, true)}
                    whileTap={prefersReduced || !prevPart ? undefined : { scale: 0.96 }}
                    transition={IOS_TAP_SPRING}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] hover:border-[#181715] text-xs font-sans font-semibold text-[#181715] inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer min-w-0 max-w-[48%]"
                  >
                    <ChevronLeft size={15} className="flex-shrink-0" />
                    <span className="truncate">
                      {prevPart ? prevPart.name : 'First part'}
                    </span>
                  </motion.button>

                  <motion.button
                    type="button"
                    disabled={!nextPart}
                    onClick={() => nextPart && handleSelectPart(nextPart.id, true)}
                    whileTap={prefersReduced || !nextPart ? undefined : { scale: 0.96 }}
                    transition={IOS_TAP_SPRING}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] hover:border-[#181715] text-xs font-sans font-semibold text-[#181715] inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer min-w-0 max-w-[48%]"
                  >
                    <span className="truncate">
                      {nextPart ? nextPart.name : 'Last part'}
                    </span>
                    <ChevronRight size={15} className="flex-shrink-0" />
                  </motion.button>
                </div>
              )}
            </section>
          );
        })()}

        {/* Add Notes / Transcript / Slide Photo SpringModal for a Single Part */}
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
                    Add Notes or Slide Photo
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
                    Paste class notes, key points, or rough topics covered
                  </label>
                  <textarea
                    value={contextInput}
                    onChange={(e) => setContextInput(e.target.value)}
                    rows={4}
                    autoFocus
                    placeholder="e.g. Born-Haber cycle steps, lattice enthalpy vs hydration enthalpy sign convention, common calculation mistake..."
                    className="w-full font-sans text-xs px-3.5 py-2.5 rounded-xl border border-[#E4E0D8] bg-[#F6F4EF] text-[#181715] focus:bg-[#FFFDF9] focus:border-[#181715] focus:outline-none resize-y"
                  />
                </div>

                {/* Optional Whiteboard / Slide Photo Picker (up to 2 photos) */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-xs font-sans font-semibold text-[#57534E]">
                      Optional slide or whiteboard photo (max 2)
                    </span>
                    {attachedImages.length > 0 && (
                      <span className="text-[11px] font-sans text-[#78716C] tabular-nums">
                        {attachedImages.length}/2 attached
                      </span>
                    )}
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleImageFilesSelected}
                    className="hidden"
                  />

                  <div className="flex flex-wrap items-center gap-2">
                    {attachedImages.map((img) => (
                      <div
                        key={img.id}
                        className="relative w-16 h-16 rounded-xl border border-[#E4E0D8] overflow-hidden bg-[#F6F4EF] flex-shrink-0"
                      >
                        <img
                          src={img.previewUrl}
                          alt={img.name}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setAttachedImages((prev) => prev.filter((item) => item.id !== img.id))
                          }
                          aria-label={`Remove ${img.name}`}
                          className="absolute top-1 right-1 w-5 h-5 rounded-full bg-[#181715]/85 text-[#FFFDF9] flex items-center justify-center cursor-pointer"
                        >
                          <X size={11} />
                        </button>
                      </div>
                    ))}

                    {attachedImages.length < 2 && (
                      <motion.button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                        transition={IOS_TAP_SPRING}
                        className="min-h-[42px] px-3 py-2 rounded-xl border border-dashed border-[#D6D1C7] bg-[#F6F4EF] hover:border-[#181715] text-xs font-sans font-semibold text-[#57534E] hover:text-[#181715] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <ImagePlus size={14} />
                        <span>
                          {attachedImages.length === 0 ? 'Add photo / screenshot' : 'Add another'}
                        </span>
                      </motion.button>
                    )}
                  </div>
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
                    disabled={
                      isSavingContext || (!contextInput.trim() && attachedImages.length === 0)
                    }
                    className="sk-compact sk-primary-solid"
                  >
                    {isSavingContext ? (
                      <>
                        <Loader2 size={13} className="animate-spin" />
                        <span>Generating...</span>
                      </>
                    ) : (
                      <span>Save &amp; Generate Points</span>
                    )}
                  </AppButton>
                </div>
              </form>
            </>
          )}
        </SpringModal>
      </div>
    );
  }
);
