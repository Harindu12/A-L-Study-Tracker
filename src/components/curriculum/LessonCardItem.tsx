import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Lesson, LessonPart } from '../../types';
import { useStore } from '../../store';
import { useNavigation } from '../../navigation';
import { useSakugaFeedback } from '../../sakugaFeedback';
import { getSubjectColorById } from '../../utils/colors';
import {
  parseTelegramPost,
  isValidHttpUrl,
  convertTelegramHtmlToText,
  extractTextFromRichElement,
  extractHttpUrls,
} from '../../utils/telegramParser';
import { 
  ChevronDown, 
  ChevronUp, 
  Trash2, 
  Check, 
  Circle, 
  Plus, 
  Video, 
  X, 
  Pencil, 
  AlertTriangle, 
  BookOpen,
  Send,
  Play,
  Link2,
  ArrowLeft,
  ArrowRight,
  MoreHorizontal
} from 'lucide-react';
import { todayStr } from '../../utils';

interface LessonCardItemProps {
  lesson: Lesson;
  isExpanded: boolean;
  onToggleExpand: () => void;
}

export const LessonCardItem: React.FC<LessonCardItemProps> = ({
  lesson,
  isExpanded,
  onToggleExpand,
}) => {
  const { subjects, updateLesson, updateLessonParts, deleteLesson, markLessonDone, dailyEntries, saveDailyEntry } = useStore();
  const { activeOverlay, overlayData, openOverlay, closeOverlay } = useNavigation();
  const { triggerCompletionVfx, emitButtonBurstVfx } = useSakugaFeedback();
  const accentColor = getSubjectColorById(lesson.subjectId, subjects);
  const [poppingPartIds, setPoppingPartIds] = useState<Record<string, boolean>>({});
  const [poppingPastPaper, setPoppingPastPaper] = useState(false);

  const [newPartName, setNewPartName] = useState('');
  const [editingPartNames, setEditingPartNames] = useState<Record<string, string>>({});
  const [partFormName, setPartFormName] = useState('');
  const [partFormTitle, setPartFormTitle] = useState('');
  const [partFormLink, setPartFormLink] = useState('');

  // Modals & Action Sheet state (driven by NavigationContext for back button & BottomNav hiding)
  const showActionMenu =
    activeOverlay === 'curriculum-lesson-menu' && overlayData?.lessonId === lesson.id;
  const showEditTitleModal =
    activeOverlay === 'curriculum-lesson-edit' && overlayData?.lessonId === lesson.id;
  const [editTitleValue, setEditTitleValue] = useState(lesson.name);
  const showDeleteConfirmModal =
    activeOverlay === 'curriculum-lesson-delete' && overlayData?.lessonId === lesson.id;
  const activePartId =
    activeOverlay === 'curriculum-part-edit' && overlayData?.lessonId === lesson.id
      ? (overlayData?.partId as string | null)
      : null;

  // Telegram Import modal state (driven by NavigationContext overlay for Android back button support)
  const isTelegramModalOpen =
    activeOverlay === 'curriculum-telegram-import' && overlayData?.lessonId === lesson.id;
  const richPasteBoxRef = useRef<HTMLDivElement | null>(null);
  const [importStep, setImportStep] = useState<'paste' | 'review'>('paste');
  const [telegramText, setTelegramText] = useState('');
  const telegramTextRef = useRef(telegramText);
  telegramTextRef.current = telegramText;
  const [removedPreviewIds, setRemovedPreviewIds] = useState<Record<string, boolean>>({});
  const [editedNames, setEditedNames] = useState<Record<string, string>>({});
  const [editedTitles, setEditedTitles] = useState<Record<string, string>>({});
  const [editedLinks, setEditedLinks] = useState<Record<string, string>>({});
  const [showBulkLinks, setShowBulkLinks] = useState(false);
  const [bulkLinksText, setBulkLinksText] = useState('');
  const [importFeedback, setImportFeedback] = useState<{ added: number; skipped: number } | null>(null);

  useEffect(() => {
    if (isTelegramModalOpen) {
      setImportStep('paste');
      setTelegramText('');
      telegramTextRef.current = '';
      setRemovedPreviewIds({});
      setEditedNames({});
      setEditedTitles({});
      setEditedLinks({});
      setShowBulkLinks(false);
      setBulkLinksText('');
      window.requestAnimationFrame(() => {
        if (richPasteBoxRef.current) {
          richPasteBoxRef.current.textContent = '';
          richPasteBoxRef.current.focus();
        }
      });
    }
  }, [isTelegramModalOpen]);

  // Restore uncontrolled contentEditable text when navigating back from Step 2 to Step 1
  useEffect(() => {
    if (!isTelegramModalOpen || importStep !== 'paste') return;
    window.requestAnimationFrame(() => {
      if (richPasteBoxRef.current) {
        if (richPasteBoxRef.current.textContent !== telegramTextRef.current) {
          richPasteBoxRef.current.textContent = telegramTextRef.current;
        }
        richPasteBoxRef.current.focus();
      }
    });
  }, [isTelegramModalOpen, importStep]);

  useEffect(() => {
    if (!importFeedback) return;
    const timer = window.setTimeout(() => {
      setImportFeedback(null);
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [importFeedback]);

  // Sync edit title value if lesson name changes or modal opens
  useEffect(() => {
    setEditTitleValue(lesson.name);
  }, [lesson.name, showEditTitleModal]);

  // Long-press handling (500ms threshold)
  const timerRef = useRef<number | null>(null);
  const isLongPressTriggered = useRef(false);
  const touchStartPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const mouseStartPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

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
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        try {
          navigator.vibrate(40);
        } catch (_) {}
      }
      openOverlay('curriculum-lesson-menu', { lessonId: lesson.id });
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
    if (isLongPressTriggered.current) {
      if (e.cancelable) e.preventDefault();
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    mouseStartPos.current = { x: e.clientX, y: e.clientY };
    isLongPressTriggered.current = false;
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      isLongPressTriggered.current = true;
      openOverlay('curriculum-lesson-menu', { lessonId: lesson.id });
    }, 500);
  };

  const handleMouseUp = () => {
    clearTimer();
  };

  const handleMouseLeave = () => {
    clearTimer();
  };

  const handleCardClick = () => {
    if (isLongPressTriggered.current) {
      isLongPressTriggered.current = false;
      return;
    }
    onToggleExpand();
  };

  const parts = lesson.parts || [];
  const watchedPartsCount = parts.filter((p) => p.watched).length;
  const allPartsComplete = parts.length > 0 && watchedPartsCount === parts.length;
  const isFullyComplete = lesson.done || allPartsComplete;

  // Toggle done state directly
  const handleToggleDone = (e?: React.MouseEvent<HTMLElement>) => {
    if (e) e.stopPropagation();
    if (!isFullyComplete) {
      const targetEl = e?.currentTarget || null;
      markLessonDone(lesson.id, todayStr());
      triggerCompletionVfx({
        targetEl,
        color: accentColor,
        variant: 'milestone',
        title: `${lesson.name} Complete!`,
        subtitle:
          parts.length > 0
            ? `All ${parts.length} parts watched · Revisits scheduled`
            : 'Marked complete · Revisits scheduled',
      });
    } else {
      updateLessonParts(
        lesson.id,
        parts.map((p) => ({ ...p, watched: false }))
      );
    }
  };

  // Edit Title Submission
  const handleSaveTitle = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = editTitleValue.trim();
    if (trimmed) {
      updateLesson(lesson.id, { name: trimmed });
      closeOverlay();
    }
  };

  // Delete Lesson Confirmation
  const handleConfirmDelete = () => {
    deleteLesson(lesson.id);
    closeOverlay();
  };

  const handleAddPart = (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const submitBtn = (e.currentTarget as HTMLFormElement).querySelector(
      'button[type="submit"]'
    ) as HTMLElement | null;
    emitButtonBurstVfx(submitBtn, { major: true });
    const finalName = newPartName.trim() || `Part ${parts.length + 1}`;
    const newPart: LessonPart = {
      id: Math.random().toString(36).slice(2, 10),
      name: finalName,
      watched: false,
      pastPaper: false,
    };
    updateLessonParts(lesson.id, [...parts, newPart]);
    setNewPartName('');
  };

  // Telegram import live parsing & preview state
  const rawParsedTelegramParts = useMemo(() => parseTelegramPost(telegramText), [telegramText]);
  const bulkLinksList = useMemo(() => extractHttpUrls(bulkLinksText), [bulkLinksText]);

  const visibleRawTelegramParts = useMemo(
    () => rawParsedTelegramParts.filter((item) => !removedPreviewIds[item.id]),
    [rawParsedTelegramParts, removedPreviewIds]
  );

  const previewTelegramParts = useMemo(
    () =>
      visibleRawTelegramParts.map((item, idx) => {
        const bulkLink = bulkLinksList[idx] || '';
        const baseLink = bulkLink || item.videoLink;
        const rawName = editedNames[item.id] !== undefined ? editedNames[item.id] : item.name;
        const rawTitle = editedTitles[item.id] !== undefined ? editedTitles[item.id] : item.title;
        const rawLink = editedLinks[item.id] !== undefined ? editedLinks[item.id] : baseLink;
        const effectiveName = rawName.trim() || item.name;
        const effectiveTitle = rawTitle.trim();
        return {
          ...item,
          rawName,
          rawTitle,
          rawLink,
          effectiveName,
          effectiveTitle,
          effectiveVideoLink: isValidHttpUrl(rawLink) ? rawLink.trim() : '',
        };
      }),
    [visibleRawTelegramParts, bulkLinksList, editedNames, editedTitles, editedLinks]
  );

  const previewLinksCount = useMemo(
    () => previewTelegramParts.filter((item) => !!item.effectiveVideoLink).length,
    [previewTelegramParts]
  );

  const existingPartNamesSet = useMemo(
    () => new Set(parts.map((p) => p.name.trim().toLowerCase())),
    [parts]
  );

  const placeCaretAtEnd = (el: HTMLElement) => {
    try {
      const selection = window.getSelection();
      if (!selection) return;
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      selection.removeAllRanges();
      selection.addRange(range);
    } catch {
      // Ignore selection errors
    }
  };

  const handleTelegramRichPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    try {
      const html = e.clipboardData?.getData('text/html');
      if (!html) return; // Fall back to native paste (contentEditable onInput will still inspect pasted DOM)

      const converted = convertTelegramHtmlToText(html);
      if (!converted) return;

      e.preventDefault();
      const el = e.currentTarget;
      const selection = window.getSelection();

      if (selection && selection.rangeCount > 0 && el.contains(selection.anchorNode)) {
        const range = selection.getRangeAt(0);
        range.deleteContents();
        const textNode = document.createTextNode(converted);
        range.insertNode(textNode);
        range.setStartAfter(textNode);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
      } else {
        el.textContent = (el.textContent || '') + converted;
        placeCaretAtEnd(el);
      }

      const normalized = extractTextFromRichElement(el);
      setTelegramText(normalized);
      setRemovedPreviewIds({});
      setEditedNames({});
      setEditedTitles({});
      setEditedLinks({});
    } catch {
      // Fall back to default paste behavior without error
    }
  };

  const handleTelegramRichInput = (e: React.FormEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const hasRichAnchor = Boolean(el.querySelector('a[href]'));
    const extracted = extractTextFromRichElement(el);

    // If Android/browser natively pasted <a> tags into contentEditable, normalize into visible plain text + URLs
    if (hasRichAnchor) {
      el.textContent = extracted;
      placeCaretAtEnd(el);
    }

    setTelegramText(extracted);
    setRemovedPreviewIds({});
    setEditedNames({});
    setEditedTitles({});
    setEditedLinks({});
  };

  const handleClearRichPasteBox = () => {
    if (richPasteBoxRef.current) {
      richPasteBoxRef.current.textContent = '';
      richPasteBoxRef.current.focus();
    }
    setTelegramText('');
    setRemovedPreviewIds({});
    setEditedNames({});
    setEditedTitles({});
    setEditedLinks({});
  };

  const handleTelegramImport = (e: React.FormEvent) => {
    e.preventDefault();
    if (previewTelegramParts.length === 0) return;

    const seenNames = new Set(parts.map((p) => p.name.trim().toLowerCase()));
    const newParts: LessonPart[] = [];
    let skipped = 0;

    for (const item of previewTelegramParts) {
      const normalized = item.effectiveName.trim().toLowerCase();
      if (seenNames.has(normalized)) {
        skipped++;
        continue;
      }
      seenNames.add(normalized);
      newParts.push({
        id: Math.random().toString(36).slice(2, 10),
        name: item.effectiveName,
        ...(item.effectiveTitle ? { title: item.effectiveTitle } : {}),
        ...(item.effectiveVideoLink ? { videoLink: item.effectiveVideoLink } : {}),
        watched: false,
        pastPaper: false,
      });
    }

    if (newParts.length > 0) {
      updateLessonParts(lesson.id, [...parts, ...newParts]);
    }

    setImportFeedback({ added: newParts.length, skipped });
    closeOverlay();
  };

  const handleToggleWatched = (
    partId: string,
    watched: boolean,
    targetEl?: HTMLElement | null
  ) => {
    const updated = parts.map((p) => (p.id === partId ? { ...p, watched } : p));
    updateLessonParts(lesson.id, updated);

    if (watched) {
      setPoppingPartIds((prev) => ({ ...prev, [partId]: true }));
      window.setTimeout(() => {
        setPoppingPartIds((prev) => {
          if (!prev[partId]) return prev;
          const next = { ...prev };
          delete next[partId];
          return next;
        });
      }, 360);

      const justCompletedLesson =
        !isFullyComplete && updated.length > 0 && updated.every((p) => p.watched);

      triggerCompletionVfx({
        targetEl,
        color: justCompletedLesson ? '#16A34A' : accentColor,
        variant: justCompletedLesson ? 'milestone' : 'tick',
        title: justCompletedLesson ? `${lesson.name} Complete!` : undefined,
        subtitle: justCompletedLesson
          ? `All ${updated.length} parts watched · Revisits scheduled`
          : undefined,
      });
    }

    // Sync to today's dailyEntry for real-time live activity tracking across tabs
    const today = todayStr();
    const currentEntry = dailyEntries[today] || {
      date: today,
      hours: [],
      subjects: [],
      teachback: '',
      notes: '',
    };
    let updatedSubjects = [...(currentEntry.subjects || [])];
    const existingIdx = updatedSubjects.findIndex((s) => s.lessonId === lesson.id && s.partId === partId);
    if (existingIdx >= 0) {
      updatedSubjects[existingIdx] = {
        ...updatedSubjects[existingIdx],
        studied: watched,
      };
    } else if (watched) {
      updatedSubjects.push({
        id: Math.random().toString(36).slice(2, 10),
        subjectId: lesson.subjectId,
        lessonId: lesson.id,
        partId,
        studied: true,
        pastPaper: false,
      });
    }
    if (typeof saveDailyEntry === 'function') {
      saveDailyEntry(today, { ...currentEntry, subjects: updatedSubjects });
    }
  };

  const handleToggleLessonPastPaper = (targetEl?: HTMLElement | null) => {
    const nextDone = !lesson.pastPaperDone;
    updateLesson(lesson.id, { pastPaperDone: nextDone });
    if (nextDone) {
      setPoppingPastPaper(true);
      window.setTimeout(() => setPoppingPastPaper(false), 360);
      triggerCompletionVfx({
        targetEl,
        color: '#3D7F63',
        variant: 'tick',
      });
    }
  };

  const handleDeletePart = (partId: string) => {
    const updated = parts.filter((p) => p.id !== partId);
    updateLessonParts(lesson.id, updated);
  };

  const activePart = useMemo(
    () => (activePartId ? parts.find((p) => p.id === activePartId) || null : null),
    [activePartId, parts]
  );

  const openPartOptions = (part: LessonPart) => {
    setPartFormName(part.name);
    setPartFormTitle(part.title || '');
    setPartFormLink(part.videoLink || '');
    openOverlay('curriculum-part-edit', { lessonId: lesson.id, partId: part.id });
  };

  const handleSavePartDetails = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePart) return;
    const trimmedName = partFormName.trim() || activePart.name;
    const trimmedTitle = partFormTitle.trim();
    const trimmedLink = partFormLink.trim();
    const nextVideoLink = isValidHttpUrl(trimmedLink) ? trimmedLink : trimmedLink ? trimmedLink : undefined;
    const updated = parts.map((p) => {
      if (p.id !== activePart.id) return p;
      const linkChanged = (p.videoLink || '') !== (nextVideoLink || '');
      return {
        ...p,
        name: trimmedName,
        title: trimmedTitle || undefined,
        videoLink: nextVideoLink,
        ...(linkChanged ? { videoDurationMinutes: undefined } : {}),
      };
    });
    updateLessonParts(lesson.id, updated);
    closeOverlay();
  };

  const handleBlurPartName = (partId: string, fallbackName: string) => {
    const updatedName = editingPartNames[partId];
    if (updatedName !== undefined) {
      const trimmed = updatedName.trim() || fallbackName;
      const updated = parts.map((p) => (p.id === partId ? { ...p, name: trimmed } : p));
      updateLessonParts(lesson.id, updated);
      setEditingPartNames((prev) => {
        const next = { ...prev };
        delete next[partId];
        return next;
      });
    }
  };

  return (
    <>
      <div
        onClick={handleCardClick}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        className="rounded-2xl border border-[#E4E0D8] bg-[#FFFDF9] hover:border-[#D6D1C7] transition-colors cursor-pointer select-none overflow-hidden shadow-[0_1px_2px_rgba(24,23,21,0.03)]"
      >
        {/* Collapsed Card Main Row */}
        <div className="p-4 sm:p-4.5 flex items-center justify-between gap-3 sm:gap-3.5">
          {/* Left Square Badge */}
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 transition-colors tabular-nums border"
            style={
              isFullyComplete
                ? {
                    backgroundColor: accentColor,
                    borderColor: accentColor,
                    color: '#FFFDF9',
                  }
                : {
                    backgroundColor: `${accentColor}12`,
                    borderColor: `${accentColor}35`,
                    color: accentColor,
                  }
            }
          >
            {isFullyComplete ? (
              <Check size={18} strokeWidth={3} />
            ) : (
              <span className="font-sans font-bold text-sm">
                {watchedPartsCount}
              </span>
            )}
          </div>

          {/* Title & Parts Count */}
          <div className="flex-1 min-w-0">
            <h3 className="font-sans font-bold text-base text-[#181715] truncate leading-snug m-0">
              {lesson.name}
            </h3>
            <p className="text-xs font-sans text-[#78716C] font-medium mt-0.5 tabular-nums truncate m-0">
              <span>{watchedPartsCount} / {parts.length} parts</span>
              {lesson.pastPaperDone && (
                <span className="text-[#3D7F63] font-semibold"> · Past paper done</span>
              )}
            </p>
          </div>

          {/* Explicit Options Menu + Expand Chevron */}
          <div className="flex items-center gap-1 flex-shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openOverlay('curriculum-lesson-menu', { lessonId: lesson.id });
              }}
              aria-label={`Lesson options for ${lesson.name}`}
              title="Lesson options"
              className="w-9 h-9 rounded-xl flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] transition-colors cursor-pointer"
            >
              <MoreHorizontal size={16} />
            </button>

            <div className="text-[#78716C] pl-0.5">
              {isExpanded ? (
                <ChevronUp size={18} strokeWidth={2.2} className="text-[#181715]" />
              ) : (
                <ChevronDown size={18} strokeWidth={2.2} />
              )}
            </div>
          </div>
        </div>

        {/* Expanded Flat Checklist of Parts */}
        {isExpanded && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#FFFDF9] border-t border-[#EFECE6] animate-in fade-in duration-150"
          >
            {/* Checklist Header Strip with Single Aligned Done Column */}
            <div className="bg-[#F9F7F2] border-b border-[#EFECE6] px-3 sm:px-4 py-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                <span className="text-[11px] font-sans font-bold uppercase tracking-wider text-[#78716C] flex items-center gap-1.5 tabular-nums">
                  <Video size={13} className="text-[#181715]" />
                  <span>Parts ({parts.length})</span>
                </span>

                {parts.length > 0 && (
                  <>
                    <span className="text-[#D6D1C7] select-none" aria-hidden="true">·</span>
                    {allPartsComplete ? (
                      <span className="text-[11px] font-sans font-semibold text-[#16A34A] inline-flex items-center gap-1">
                        <Check size={12} strokeWidth={2.75} />
                        <span>All watched</span>
                      </span>
                    ) : (
                      <span className="text-[11px] font-sans font-medium text-[#78716C] tabular-nums">
                        {watchedPartsCount}/{parts.length} watched
                      </span>
                    )}
                  </>
                )}
              </div>

              {parts.length > 0 && (
                <div className="flex items-center flex-shrink-0 -mr-1 select-none" aria-hidden="true">
                  <span
                    className="w-10 text-center text-[10.5px] font-sans font-bold uppercase tracking-wider text-[#78716C]"
                    title="Watched / Done"
                  >
                    Done
                  </span>
                  <span className="w-8 sm:w-9" />
                </div>
              )}
            </div>

            {/* Flat Hairline-Separated Checklist */}
            {parts.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs font-sans text-[#78716C]">
                No parts added yet. Add individual parts below or import from Telegram.
              </div>
            ) : (
              <div className="divide-y divide-[#EFECE6]">
                {parts.map((part, index) => {
                  const isPartComplete = part.watched;
                  const isEditingName = editingPartNames[part.id] !== undefined;
                  const displayName = isEditingName ? editingPartNames[part.id] : part.name;
                  const safeVideoLink = isValidHttpUrl(part.videoLink) ? part.videoLink!.trim() : '';

                  return (
                    <div
                      key={part.id}
                      className={`px-3 sm:px-4 py-2.5 flex items-start gap-2.5 transition-colors ${
                        isPartComplete
                          ? 'bg-[#FAF9F5]/80 hover:bg-[#F5F3EC]'
                          : 'hover:bg-[#FAF8F4]'
                      }`}
                    >
                      {/* Left Unboxed Numeric Index / Done Marker */}
                      <div className="w-6 pt-1.5 flex items-center justify-center flex-shrink-0 select-none">
                        {isPartComplete ? (
                          <span
                            className="w-5 h-5 rounded-md bg-[#16A34A]/12 text-[#16A34A] flex items-center justify-center"
                            title="Completed"
                          >
                            <Check size={12} strokeWidth={3} />
                          </span>
                        ) : (
                          <span className="font-sans font-bold text-[11px] text-[#78716C] tabular-nums leading-5">
                            {String(index + 1).padStart(2, '0')}
                          </span>
                        )}
                      </div>

                      {/* Middle Identity: Name + Compact Watch Link + Full-Width Wrapped Subtitle */}
                      <div className="flex-1 min-w-0 pt-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {isEditingName ? (
                            <input
                              type="text"
                              value={displayName}
                              autoFocus
                              onChange={(e) =>
                                setEditingPartNames((prev) => ({
                                  ...prev,
                                  [part.id]: e.target.value,
                                }))
                              }
                              onBlur={() => handleBlurPartName(part.id, part.name)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.currentTarget.blur();
                                } else if (e.key === 'Escape') {
                                  setEditingPartNames((prev) => {
                                    const next = { ...prev };
                                    delete next[part.id];
                                    return next;
                                  });
                                }
                              }}
                              placeholder={`Part ${index + 1}`}
                              className="flex-1 min-w-[120px] font-sans text-[13px] px-2 py-1 rounded-lg border border-[#181715] bg-[#FFFDF9] text-[#181715] focus:outline-none"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setEditingPartNames((prev) => ({
                                  ...prev,
                                  [part.id]: part.name,
                                }))
                              }
                              title="Tap to rename part"
                              className={`text-left font-sans text-[13.5px] sm:text-[14px] leading-snug text-[#181715] hover:bg-[#EFECE6]/80 px-1.5 py-0.5 -ml-1.5 rounded-md transition-colors cursor-text break-words ${
                                isPartComplete ? 'font-bold' : 'font-semibold'
                              }`}
                            >
                              {part.name || `Part ${index + 1}`}
                            </button>
                          )}

                          {safeVideoLink && !isEditingName && (
                            <a
                              href={safeVideoLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              title="Open video link"
                              aria-label={`Watch ${part.name}`}
                              className="relative after:absolute after:-inset-1.5 inline-flex items-center gap-1 h-6 px-2 rounded-md bg-[#F2EFE8] hover:bg-[#181715] text-[#181715] hover:text-[#FFFDF9] text-[11px] font-sans font-semibold transition-colors flex-shrink-0 whitespace-nowrap"
                            >
                              <Play size={10} className="fill-current" />
                              <span className="hidden sm:inline">Watch</span>
                            </a>
                          )}
                        </div>

                        {part.title && (
                          <p className="mt-0.5 text-[12px] sm:text-[12.5px] font-sans text-[#57534E] leading-relaxed whitespace-normal break-words select-text m-0">
                            {part.title}
                          </p>
                        )}
                      </div>

                      {/* Right Aligned Checklist Controls: Single Done Checkbox + Row Options */}
                      <div className="flex items-center flex-shrink-0 -mr-1 -my-0.5">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={part.watched}
                          aria-label={`Mark ${part.name} done`}
                          title={part.watched ? 'Done' : 'Mark done'}
                          onClick={(e) => handleToggleWatched(part.id, !part.watched, e.currentTarget)}
                          className="w-10 h-11 flex items-center justify-center cursor-pointer select-none group/check"
                        >
                          <span
                            className={`w-7 h-7 rounded-lg flex items-center justify-center transition-all border ${
                              poppingPartIds[part.id] ? 'sakuga-spring-pop' : ''
                            } ${
                              part.watched
                                ? 'bg-[#16A34A] border-[#16A34A] text-[#FFFDF9] shadow-2xs'
                                : 'bg-[#FFFDF9] border-[#D6D1C7] text-transparent group-hover/check:border-[#181715]'
                            }`}
                          >
                            <Check size={14} strokeWidth={3} />
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => openPartOptions(part)}
                          title="Edit or delete part"
                          aria-label={`Options for ${part.name}`}
                          className="w-8 sm:w-9 h-11 rounded-xl flex items-center justify-center text-[#A8A29E] hover:text-[#181715] hover:bg-[#EFECE6] transition-colors cursor-pointer"
                        >
                          <MoreHorizontal size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Single Lesson-Level Past Paper Toggle */}
            <div className="border-t border-[#EFECE6] px-3 sm:px-4 py-1 bg-[#FAF8F4]">
              <button
                type="button"
                role="checkbox"
                aria-checked={!!lesson.pastPaperDone}
                onClick={(e) => handleToggleLessonPastPaper(e.currentTarget)}
                className="w-full min-h-[42px] flex items-center justify-between gap-3 py-1.5 text-left cursor-pointer select-none group/pp"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-5 h-5 rounded-md border flex items-center justify-center flex-shrink-0 transition-colors ${
                      poppingPastPaper ? 'sakuga-spring-pop' : ''
                    } ${
                      lesson.pastPaperDone
                        ? 'bg-[#3D7F63] border-[#3D7F63] text-[#FFFDF9]'
                        : 'bg-[#FFFDF9] border-[#D6D1C7] text-transparent group-hover/pp:border-[#181715]'
                    }`}
                  >
                    <Check size={12} strokeWidth={3} />
                  </span>
                  <span
                    className={`text-xs font-sans transition-colors ${
                      lesson.pastPaperDone
                        ? 'font-bold text-[#3D7F63]'
                        : 'font-semibold text-[#57534E] group-hover/pp:text-[#181715]'
                    }`}
                  >
                    Past paper done for this lesson
                  </span>
                </div>
                <span className="text-[11px] font-sans text-[#78716C] flex-shrink-0">
                  {lesson.pastPaperDone ? 'Completed' : 'Tap to mark'}
                </span>
              </button>
            </div>

            {/* Footer Composer & Import Trigger */}
            <div className="bg-[#F9F7F2] border-t border-[#EFECE6] p-3 sm:p-3.5 flex flex-col gap-2">
              {importFeedback && (
                <div className="px-3.5 py-2.5 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] flex items-center justify-between gap-2 text-xs font-sans text-[#181715] animate-in fade-in duration-150">
                  <span className="font-medium leading-snug">
                    {importFeedback.added > 0 && importFeedback.skipped > 0
                      ? `Imported ${importFeedback.added} ${importFeedback.added === 1 ? 'part' : 'parts'} (${importFeedback.skipped} ${importFeedback.skipped === 1 ? 'duplicate' : 'duplicates'} skipped).`
                      : importFeedback.added > 0
                      ? `Imported ${importFeedback.added} ${importFeedback.added === 1 ? 'part' : 'parts'}.`
                      : `No new parts added — ${importFeedback.skipped} ${importFeedback.skipped === 1 ? 'part' : 'parts'} skipped (already in this lesson).`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setImportFeedback(null)}
                    className="p-1.5 text-[#78716C] hover:text-[#181715] rounded-lg transition-colors cursor-pointer flex-shrink-0"
                    aria-label="Dismiss notice"
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              <form onSubmit={handleAddPart} className="flex gap-2 items-center">
                <input
                  type="text"
                  value={newPartName}
                  onChange={(e) => setNewPartName(e.target.value)}
                  placeholder={`Add single part (e.g. Part ${parts.length + 1})...`}
                  className="flex-1 min-w-0 font-sans text-xs px-3 py-2.5 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] hover:border-[#D6D1C7] focus:outline-none focus:border-[#181715] text-[#181715] transition-all placeholder:text-[#78716C]"
                />
                <button
                  type="submit"
                  className="sakuga-pressable min-h-[40px] px-4 py-2 rounded-xl bg-[#181715] text-[#FFFDF9] hover:bg-[#2E2C28] text-xs font-sans font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap flex-shrink-0"
                >
                  <Plus size={14} strokeWidth={2.4} />
                  <span>Add Part</span>
                </button>
              </form>

              <button
                type="button"
                onClick={() => {
                  setImportFeedback(null);
                  openOverlay('curriculum-telegram-import', { lessonId: lesson.id });
                }}
                className="w-full min-h-[40px] px-3 py-2 text-xs font-sans font-semibold rounded-xl border bg-[#FFFDF9] text-[#181715] border-[#E4E0D8] hover:bg-[#EDEAE2] transition-all inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer active:scale-[0.99]"
                title="Paste a Telegram post to create parts at once"
              >
                <Send size={13} />
                <span>Import from Telegram</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Action Sheet Modal */}
      {showActionMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[999] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#181715]/45 backdrop-blur-xs animate-in fade-in duration-150"
            onClick={(e) => {
              e.stopPropagation();
              closeOverlay();
            }}
          >
            <div
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-6 border border-[#E4E0D8] shadow-2xl bg-[#FFFDF9] animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200 max-h-[90dvh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex justify-between items-center pb-3 mb-4 border-b border-[#EFECE6]">
                <div className="flex items-center gap-2.5 min-w-0 pr-2">
                  <div
                    className="w-9 h-9 rounded-xl border flex items-center justify-center font-bold text-xs flex-shrink-0"
                    style={{
                      backgroundColor: `${accentColor}12`,
                      borderColor: `${accentColor}35`,
                      color: accentColor,
                    }}
                  >
                    <BookOpen size={16} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-sans text-base font-bold text-[#181715] truncate m-0">
                      {lesson.name}
                    </h3>
                    <p className="text-xs font-sans text-[#78716C] m-0">
                      Lesson options
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeOverlay}
                  className="w-9 h-9 flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] rounded-full transition-colors cursor-pointer"
                  aria-label="Close"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Options */}
              <div className="flex flex-col gap-2 my-2">
                {/* Option 1: Edit Title */}
                <button
                  type="button"
                  onClick={() => {
                    setEditTitleValue(lesson.name);
                    openOverlay('curriculum-lesson-edit', { lessonId: lesson.id });
                  }}
                  className="w-full flex items-center gap-3 p-3 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] hover:bg-[#F6F4EF] hover:border-[#181715] text-left transition-colors cursor-pointer group"
                >
                  <div className="w-9 h-9 rounded-xl bg-[#F6F4EF] border border-[#E4E0D8] text-[#181715] flex items-center justify-center flex-shrink-0 group-hover:bg-[#181715] group-hover:text-[#FFFDF9] transition-colors">
                    <Pencil size={18} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-sans font-bold text-sm text-[#181715] transition-colors">
                      Edit Title
                    </div>
                    <div className="text-xs font-sans text-[#78716C]">
                      Rename this lesson
                    </div>
                  </div>
                </button>

                {/* Option 2: Mark Done / Mark Incomplete */}
                <button
                  type="button"
                  onClick={(e) => {
                    handleToggleDone(e);
                    closeOverlay();
                  }}
                  className="w-full flex items-center gap-3 p-3 rounded-xl border border-[#E4E0D8] bg-[#FFFDF9] hover:bg-[#F6F4EF] hover:border-[#181715] text-left transition-colors cursor-pointer group"
                >
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 transition-colors ${
                      isFullyComplete
                        ? 'bg-[#F6F4EF] border border-[#E4E0D8] text-[#78716C]'
                        : 'bg-[#181715] text-[#FFFDF9]'
                    }`}
                  >
                    {isFullyComplete ? <Circle size={18} /> : <Check size={18} strokeWidth={2.8} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-sans font-bold text-sm text-[#181715] transition-colors">
                      {isFullyComplete ? 'Mark Incomplete' : 'Mark Done'}
                    </div>
                    <div className="text-xs font-sans text-[#78716C]">
                      {isFullyComplete
                        ? 'Uncheck all parts and reset completion'
                        : 'Complete lesson & schedule review reminders'}
                    </div>
                  </div>
                </button>

                {/* Option 3: Toggle Lesson Past Paper Done */}
                <button
                  type="button"
                  onClick={(e) => {
                    const targetEl = e.currentTarget;
                    closeOverlay();
                    handleToggleLessonPastPaper(targetEl);
                  }}
                  className={`w-full flex items-center gap-3 p-3 rounded-xl border text-left transition-colors cursor-pointer group ${
                    lesson.pastPaperDone
                      ? 'border-[#CFE3D8] bg-[#EEF6F2]/70 hover:bg-[#EEF6F2]'
                      : 'border-[#E4E0D8] bg-[#FFFDF9] hover:bg-[#F6F4EF] hover:border-[#181715]'
                  }`}
                >
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 transition-colors ${
                      lesson.pastPaperDone
                        ? 'bg-[#3D7F63] text-[#FFFDF9]'
                        : 'bg-[#F6F4EF] border border-[#E4E0D8] text-[#78716C]'
                    }`}
                  >
                    {lesson.pastPaperDone ? <Check size={18} strokeWidth={2.8} /> : <Circle size={18} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-sans font-bold text-sm text-[#181715]">
                      {lesson.pastPaperDone ? 'Past Paper Done' : 'Mark Past Paper Done'}
                    </div>
                    <div className="text-xs font-sans text-[#78716C]">
                      {lesson.pastPaperDone ? 'Tap to unmark lesson past paper' : 'Track past paper practice for this lesson'}
                    </div>
                  </div>
                </button>

                {/* Option 4: Delete Lesson */}
                <button
                  type="button"
                  onClick={() => openOverlay('curriculum-lesson-delete', { lessonId: lesson.id })}
                  className="w-full flex items-center gap-3 p-3 rounded-xl border border-red-200 bg-[#FFFDF9] hover:bg-red-50/50 hover:border-red-400 text-left transition-colors cursor-pointer group"
                >
                  <div className="w-9 h-9 rounded-xl bg-red-50 text-red-600 flex items-center justify-center flex-shrink-0 group-hover:bg-red-600 group-hover:text-white transition-colors">
                    <Trash2 size={18} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-sans font-bold text-sm text-red-600 transition-colors">
                      Delete Lesson
                    </div>
                    <div className="text-xs font-sans text-red-500">
                      Remove lesson and all its parts
                    </div>
                  </div>
                </button>
              </div>

              {/* Cancel Button */}
              <div className="mt-4 pt-2 border-t border-[#EFECE6]">
                <button
                  type="button"
                  onClick={closeOverlay}
                  className="w-full py-2.5 text-center text-xs font-sans font-semibold text-[#78716C] hover:text-[#181715] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Edit Title Modal */}
      {showEditTitleModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[999] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#181715]/45 backdrop-blur-xs animate-in fade-in duration-150"
            onClick={(e) => {
              e.stopPropagation();
              closeOverlay();
            }}
          >
            <div
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-6 border border-[#E4E0D8] shadow-2xl bg-[#FFFDF9] animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200 max-h-[90dvh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-between items-center mb-4">
                <div className="flex items-center gap-2">
                  <Pencil size={18} className="text-[#181715]" />
                  <h3 className="font-sans text-lg font-extrabold text-[#181715] m-0">Edit Lesson Title</h3>
                </div>
                <button
                  type="button"
                  onClick={closeOverlay}
                  className="w-9 h-9 flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] rounded-full transition-colors cursor-pointer"
                  aria-label="Close"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSaveTitle} className="flex flex-col gap-4">
                <div>
                  <label className="block text-[11px] font-sans font-bold text-[#78716C] uppercase tracking-wider mb-1.5">
                    Lesson Name
                  </label>
                  <input
                    type="text"
                    value={editTitleValue}
                    onChange={(e) => setEditTitleValue(e.target.value)}
                    className="w-full font-sans text-sm px-3.5 py-2.5 rounded-xl border border-[#E4E0D8] bg-[#F6F4EF] text-[#181715] focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none"
                    placeholder="e.g. Chemical Bonding"
                    autoFocus
                    required
                  />
                </div>

                <div className="flex gap-2 justify-end mt-2">
                  <button
                    type="button"
                    onClick={closeOverlay}
                    className="min-h-[40px] px-4 py-2 text-xs font-semibold text-[#57534E] hover:text-[#181715] hover:bg-[#EDEAE2] rounded-xl cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    onClick={(e) => {
                      if (editTitleValue.trim()) emitButtonBurstVfx(e.currentTarget, { major: true });
                    }}
                    disabled={!editTitleValue.trim()}
                    className="sakuga-pressable min-h-[40px] px-5 py-2 text-xs font-bold bg-[#181715] text-[#FFFDF9] rounded-xl disabled:opacity-40 hover:bg-[#2E2C28] cursor-pointer"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Delete Lesson Confirmation Modal */}
      {showDeleteConfirmModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[999] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#181715]/45 backdrop-blur-xs animate-in fade-in duration-150"
            onClick={(e) => {
              e.stopPropagation();
              closeOverlay();
            }}
          >
            <div
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-6 border border-[#E4E0D8] shadow-2xl bg-[#FFFDF9] animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200 max-h-[90dvh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3 mb-3">
                <div className="p-2.5 rounded-xl bg-[#DC2626]/10 text-[#DC2626] flex-shrink-0">
                  <AlertTriangle size={20} />
                </div>
                <div>
                  <h3 className="font-sans text-base font-bold text-[#181715] m-0">
                    Delete Lesson?
                  </h3>
                  <p className="text-xs font-sans text-[#78716C] mt-1.5 leading-relaxed">
                    Delete <strong className="text-[#181715] font-semibold">{lesson.name}</strong> and all its parts? This cannot be undone.
                  </p>
                </div>
              </div>

              <div className="flex gap-2 justify-end mt-5">
                <button
                  type="button"
                  onClick={closeOverlay}
                  className="min-h-[40px] px-4 py-2 text-xs font-semibold text-[#57534E] hover:text-[#181715] hover:bg-[#EDEAE2] rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="min-h-[40px] bg-[#DC2626] hover:bg-[#B91C1C] text-[#FFFDF9] font-sans font-bold text-xs py-2 px-5 rounded-xl transition-colors cursor-pointer"
                >
                  Delete Lesson
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Two-Step Import from Telegram Modal (back-button aware via NavigationContext) */}
      {isTelegramModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[999] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#181715]/45 backdrop-blur-xs animate-in fade-in duration-150"
            onClick={(e) => {
              e.stopPropagation();
              closeOverlay();
            }}
          >
            <div
              className="w-full sm:max-w-lg max-h-[92dvh] sm:max-h-[88dvh] flex flex-col rounded-t-3xl sm:rounded-3xl border border-[#E4E0D8] shadow-2xl bg-[#FFFDF9] overflow-hidden animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Consistent Warm Editorial Paper Header */}
            <div className="px-5 pt-5 pb-3.5 border-b border-[#EFECE6] flex items-start justify-between gap-3 flex-shrink-0">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#F6F4EF] border border-[#E4E0D8] flex items-center justify-center text-[#181715] flex-shrink-0 mt-0.5">
                  <Send size={16} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-sans text-base sm:text-lg font-extrabold text-[#181715] m-0 leading-snug">
                    Import from Telegram
                  </h3>
                  <p className="text-xs font-sans text-[#78716C] truncate m-0">
                    {lesson.name}
                  </p>
                  <p className="text-[11px] font-sans font-semibold text-[#57534E] tabular-nums mt-1 m-0">
                    {importStep === 'paste'
                      ? 'Step 1 of 2 · Paste post'
                      : 'Step 2 of 2 · Review & links'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeOverlay}
                className="w-9 h-9 rounded-full flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] transition-colors cursor-pointer flex-shrink-0 -mr-1"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleTelegramImport} noValidate className="flex flex-col flex-1 min-h-0">
              {importStep === 'paste' ? (
                <>
                  {/* Step 1: Dedicated Rich Paste Body */}
                  <div className="px-5 py-4 flex flex-col gap-3 flex-1 min-h-0 overflow-y-auto">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        id={`telegram-paste-label-${lesson.id}`}
                        className="text-[11px] font-sans font-bold text-[#78716C] uppercase tracking-wider"
                      >
                        Paste the Telegram post here
                      </span>
                      {telegramText.length > 0 && (
                        <button
                          type="button"
                          onClick={handleClearRichPasteBox}
                          className="min-h-[28px] px-2 text-xs font-sans font-semibold text-[#57534E] hover:text-[#181715] hover:bg-[#EDEAE2] rounded-lg transition-colors cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    <div className="relative flex-1 min-h-[190px] flex flex-col">
                      {telegramText.length === 0 && (
                        <div className="pointer-events-none absolute inset-0 p-3.5 font-sans text-[13px] leading-relaxed text-[#78716C]/70 whitespace-pre-wrap select-none overflow-hidden">
                          {'Paste any Telegram lesson list — Day 01, Part 01, or any text with a link behind it\nhttps://youtu.be/...'}
                        </div>
                      )}
                      <div
                        ref={richPasteBoxRef}
                        id={`telegram-paste-${lesson.id}`}
                        contentEditable
                        role="textbox"
                        aria-multiline="true"
                        aria-labelledby={`telegram-paste-label-${lesson.id}`}
                        suppressContentEditableWarning
                        onPaste={handleTelegramRichPaste}
                        onInput={handleTelegramRichInput}
                        className="w-full flex-1 min-h-[190px] max-h-[42dvh] overflow-y-auto font-sans text-[13px] leading-relaxed p-3.5 rounded-2xl border border-[#E4E0D8] bg-[#F6F4EF] text-[#181715] focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none whitespace-pre-wrap break-words transition-colors"
                      />
                    </div>

                    <div className="flex flex-col gap-1.5 flex-shrink-0">
                      <p className="text-[11.5px] font-sans text-[#78716C] m-0 leading-snug">
                        Long-press and tap Paste to keep hidden links from Telegram.
                      </p>

                      {telegramText.trim().length > 0 && (
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          {rawParsedTelegramParts.length === 0 ? (
                            <p className="text-xs font-sans font-medium text-[#DC2626] m-0">
                              No lesson parts found — check that your message has readable lines or links
                            </p>
                          ) : previewTelegramParts.length === 0 ? (
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-sans text-[#78716C]">
                                All {rawParsedTelegramParts.length} parsed entries were removed.
                              </span>
                              <button
                                type="button"
                                onClick={() => setRemovedPreviewIds({})}
                                className="text-xs font-sans font-semibold text-[#181715] underline underline-offset-2 cursor-pointer"
                              >
                                Restore all
                              </button>
                            </div>
                          ) : (
                            <p className="text-xs font-sans font-semibold text-[#181715] tabular-nums m-0">
                              {previewTelegramParts.length}{' '}
                              {previewTelegramParts.length === 1 ? 'part' : 'parts'} found
                              {previewLinksCount > 0 &&
                                ` · ${previewLinksCount} with ${previewLinksCount === 1 ? 'video link' : 'video links'}`}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Step 1 Sticky Footer */}
                  <div className="px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:pb-3.5 border-t border-[#EFECE6] bg-[#FFFDF9] flex items-center justify-between gap-2 flex-shrink-0">
                    <button
                      type="button"
                      onClick={closeOverlay}
                      className="min-h-[40px] px-4 text-xs font-sans font-semibold text-[#57534E] hover:text-[#181715] hover:bg-[#EDEAE2] rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        emitButtonBurstVfx(e.currentTarget);
                        setImportStep('review');
                      }}
                      disabled={previewTelegramParts.length === 0}
                      className="sakuga-pressable min-h-[40px] px-5 text-xs font-sans font-bold bg-[#181715] text-[#FFFDF9] rounded-xl disabled:opacity-40 hover:bg-[#2E2C28] cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <span>
                        {previewTelegramParts.length > 0
                          ? `Next: Review (${previewTelegramParts.length})`
                          : 'Next: Review'}
                      </span>
                      <ArrowRight size={14} />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {/* Step 2 Summary & Bulk Toggle Bar */}
                  <div className="px-5 py-2.5 border-b border-[#EFECE6] bg-[#F6F4EF] flex items-center justify-between gap-2 flex-wrap flex-shrink-0">
                    <span className="text-xs font-sans font-semibold text-[#181715] tabular-nums">
                      {previewTelegramParts.length}{' '}
                      {previewTelegramParts.length === 1 ? 'part' : 'parts'} found ·{' '}
                      {previewLinksCount} with{' '}
                      {previewLinksCount === 1 ? 'video link' : 'video links'}
                    </span>
                    {previewTelegramParts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowBulkLinks((prev) => !prev)}
                        className="text-xs font-sans font-semibold text-[#181715] hover:text-[#57534E] underline underline-offset-2 cursor-pointer whitespace-nowrap"
                      >
                        {showBulkLinks ? 'Hide bulk links' : 'Paste links in bulk'}
                      </button>
                    )}
                  </div>

                  {/* Step 2 Scrollable Review Body */}
                  <div className="px-5 py-3.5 flex flex-col gap-2.5 flex-1 min-h-0 overflow-y-auto bg-[#F6F4EF]">
                    {previewTelegramParts.length > 0 && previewLinksCount === 0 && (
                      <div className="rounded-2xl border border-[#E4E0D8] bg-[#FFFDF9] px-3.5 py-2.5 text-xs font-sans text-[#57534E] leading-relaxed flex flex-col gap-1.5 flex-shrink-0">
                        <span>
                          No video links found in this paste. Try copying the whole post again, or add links by hand below.
                        </span>
                        {!showBulkLinks && (
                          <button
                            type="button"
                            onClick={() => setShowBulkLinks(true)}
                            className="self-start text-xs font-sans font-bold text-[#181715] underline underline-offset-2 hover:text-[#2E2C28] cursor-pointer"
                          >
                            Paste links in bulk →
                          </button>
                        )}
                      </div>
                    )}

                    {/* Collapsible Bulk Link Pasting Panel */}
                    {showBulkLinks && previewTelegramParts.length > 0 && (
                      <div className="p-3.5 rounded-2xl border border-[#E4E0D8] bg-[#FFFDF9] flex-shrink-0 flex flex-col gap-2 shadow-2xs animate-in fade-in duration-150">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-[11px] font-sans font-bold text-[#181715] uppercase tracking-wider">
                            Paste video links (one per line)
                          </span>
                          <div className="flex items-center gap-2.5">
                            {bulkLinksList.length > 0 && (
                              <span className="text-[11px] font-sans font-medium text-[#57534E] tabular-nums">
                                {Math.min(bulkLinksList.length, previewTelegramParts.length)} of{' '}
                                {previewTelegramParts.length} matched
                                {bulkLinksList.length > previewTelegramParts.length
                                  ? ` (${bulkLinksList.length - previewTelegramParts.length} extra)`
                                  : ''}
                              </span>
                            )}
                            {bulkLinksText.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setBulkLinksText('')}
                                className="text-[11px] font-sans font-semibold text-[#78716C] hover:text-[#181715] cursor-pointer"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                        </div>
                        <textarea
                          id={`telegram-bulk-links-${lesson.id}`}
                          rows={3}
                          value={bulkLinksText}
                          onChange={(e) => setBulkLinksText(e.target.value)}
                          placeholder={'https://youtu.be/...\nhttps://youtu.be/...'}
                          className="w-full font-sans text-xs p-2.5 rounded-xl border border-[#E4E0D8] bg-[#F6F4EF] text-[#181715] focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none resize-y min-h-[72px] max-h-[120px]"
                        />
                      </div>
                    )}

                    {previewTelegramParts.length === 0 ? (
                      <div className="flex-1 min-h-[140px] flex flex-col items-center justify-center text-center px-4 gap-2">
                        <span className="text-xs font-sans text-[#78716C]">
                          All parsed entries were removed from the preview.
                        </span>
                        {rawParsedTelegramParts.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setRemovedPreviewIds({})}
                            className="text-xs font-sans font-semibold text-[#181715] underline underline-offset-2 cursor-pointer"
                          >
                            Restore all ({rawParsedTelegramParts.length})
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {previewTelegramParts.map((item) => {
                          const alreadyExists = existingPartNamesSet.has(
                            item.effectiveName.trim().toLowerCase()
                          );
                          return (
                            <div
                              key={item.id}
                              className="rounded-2xl border border-[#E4E0D8] bg-[#FFFDF9] p-3 flex flex-col gap-2 shadow-[0_1px_2px_rgba(24,23,21,0.03)]"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 flex-1 min-w-0">
                                  <input
                                    type="text"
                                    value={item.rawName}
                                    onChange={(e) =>
                                      setEditedNames((prev) => ({
                                        ...prev,
                                        [item.id]: e.target.value,
                                      }))
                                    }
                                    placeholder={item.name}
                                    aria-label={`Part name for ${item.name}`}
                                    className="flex-1 min-w-[140px] font-sans font-bold text-xs px-2.5 py-1.5 rounded-xl border border-[#E4E0D8] bg-[#F6F4EF] text-[#181715] focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none transition-colors"
                                  />
                                  {item.effectiveVideoLink && (
                                    <span
                                      title={item.effectiveVideoLink}
                                      className="inline-flex items-center text-[#16A34A] flex-shrink-0"
                                    >
                                      <Link2 size={12} />
                                    </span>
                                  )}
                                  {alreadyExists && (
                                    <span className="text-[11px] font-sans font-medium text-[#78716C] truncate">
                                      · Already exists (will skip)
                                    </span>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  onClick={() =>
                                    setRemovedPreviewIds((prev) => ({
                                      ...prev,
                                      [item.id]: true,
                                    }))
                                  }
                                  title={`Remove ${item.effectiveName} from import`}
                                  aria-label={`Remove ${item.effectiveName}`}
                                  className="w-8 h-8 -mt-0.5 -mr-1 rounded-lg flex items-center justify-center text-[#78716C] hover:text-[#DC2626] hover:bg-red-50/70 transition-colors cursor-pointer flex-shrink-0"
                                >
                                  <X size={14} />
                                </button>
                              </div>

                              {/* Editable Topic Title */}
                              <input
                                type="text"
                                value={item.rawTitle}
                                onChange={(e) =>
                                  setEditedTitles((prev) => ({
                                    ...prev,
                                    [item.id]: e.target.value,
                                  }))
                                }
                                placeholder="Optional topic title..."
                                aria-label={`Topic title for ${item.effectiveName}`}
                                className="w-full font-sans text-xs px-2.5 py-1.5 rounded-xl border border-[#E4E0D8] bg-[#F6F4EF] text-[#181715] placeholder:text-[#A8A29E] focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none transition-colors"
                              />

                              {/* Optional manual video link field (type="url" bypasses unlayered text-input rule) */}
                              <div className="flex items-center gap-2">
                                <Link2
                                  size={13}
                                  className={
                                    item.effectiveVideoLink
                                      ? 'text-[#181715] flex-shrink-0'
                                      : 'text-[#A8A29E] flex-shrink-0'
                                  }
                                />
                                <input
                                  type="url"
                                  value={item.rawLink}
                                  onChange={(e) =>
                                    setEditedLinks((prev) => ({
                                      ...prev,
                                      [item.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Optional video link (https://...)"
                                  aria-label={`Video link for ${item.effectiveName}`}
                                  className="w-full font-sans text-xs px-2.5 py-2 rounded-xl border border-[#E4E0D8] bg-[#F6F4EF] text-[#181715] placeholder:text-[#A8A29E] focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none transition-colors"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Step 2 Sticky Footer */}
                  <div className="px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:pb-3.5 border-t border-[#EFECE6] bg-[#FFFDF9] flex items-center justify-between gap-2 flex-shrink-0">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setImportStep('paste')}
                        className="min-h-[40px] px-3 text-xs font-sans font-semibold text-[#181715] hover:bg-[#EDEAE2] rounded-xl transition-colors cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <ArrowLeft size={14} />
                        <span>Back</span>
                      </button>
                      <button
                        type="button"
                        onClick={closeOverlay}
                        className="min-h-[40px] px-3 text-xs font-sans font-semibold text-[#57534E] hover:text-[#181715] hover:bg-[#EDEAE2] rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Cancel
                      </button>
                    </div>
                    <button
                      type="submit"
                      onClick={(e) => {
                        if (previewTelegramParts.length > 0) emitButtonBurstVfx(e.currentTarget, { major: true });
                      }}
                      disabled={previewTelegramParts.length === 0}
                      className="sakuga-pressable min-h-[40px] px-5 text-xs font-sans font-bold bg-[#181715] text-[#FFFDF9] rounded-xl disabled:opacity-40 hover:bg-[#2E2C28] cursor-pointer whitespace-nowrap"
                    >
                      Import
                    </button>
                  </div>
                </>
              )}
            </form>
          </div>
        </div>,
          document.body
        )}
      {/* Part Options & Edit Sheet */}
      {activePart &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[999] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#181715]/45 backdrop-blur-xs animate-in fade-in duration-150"
            onClick={(e) => {
              e.stopPropagation();
              closeOverlay();
            }}
          >
            <div
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-6 border border-[#E4E0D8] shadow-2xl bg-[#FFFDF9] animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200 max-h-[90dvh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-between items-center pb-3 mb-4 border-b border-[#EFECE6]">
                <div className="flex items-center gap-2 min-w-0">
                  <Pencil size={16} className="text-[#181715] flex-shrink-0" />
                  <h3 className="font-sans text-base font-extrabold text-[#181715] truncate m-0">
                    Edit Part
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={closeOverlay}
                  className="w-9 h-9 flex items-center justify-center text-[#78716C] hover:text-[#181715] hover:bg-[#EDEAE2] rounded-full transition-colors cursor-pointer"
                  aria-label="Close"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSavePartDetails} className="flex flex-col gap-3.5">
                <div>
                  <label className="block text-[11px] font-sans font-bold text-[#78716C] uppercase tracking-wider mb-1">
                    Part Name
                  </label>
                  <input
                    type="text"
                    value={partFormName}
                    onChange={(e) => setPartFormName(e.target.value)}
                    className="w-full font-sans text-sm px-3 py-2 rounded-xl border border-[#E4E0D8] bg-[#F6F4EF] text-[#181715] focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none"
                    placeholder="e.g. Day 01"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-sans font-bold text-[#78716C] uppercase tracking-wider mb-1">
                    Topic Subtitle
                  </label>
                  <input
                    type="text"
                    value={partFormTitle}
                    onChange={(e) => setPartFormTitle(e.target.value)}
                    className="w-full font-sans text-sm px-3 py-2 rounded-xl border border-[#E4E0D8] bg-[#F6F4EF] text-[#181715] focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none"
                    placeholder="Optional description or topic..."
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-sans font-bold text-[#78716C] uppercase tracking-wider mb-1">
                    Video Link
                  </label>
                  <div className="relative flex items-center">
                    <Link2 size={14} className="absolute left-3 text-[#78716C] pointer-events-none" />
                    <input
                      type="url"
                      value={partFormLink}
                      onChange={(e) => setPartFormLink(e.target.value)}
                      className="w-full font-sans text-xs pl-8 pr-3 py-2.5 rounded-xl border border-[#E4E0D8] bg-[#F6F4EF] text-[#181715] focus:border-[#181715] focus:bg-[#FFFDF9] focus:outline-none"
                      placeholder="https://..."
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 mt-1 border-t border-[#EFECE6]">
                  <button
                    type="button"
                    onClick={() => {
                      handleDeletePart(activePart.id);
                      closeOverlay();
                    }}
                    className="min-h-[40px] px-3 py-2 rounded-xl text-xs font-sans font-semibold text-[#DC2626] hover:bg-red-50 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 size={14} />
                    <span>Delete</span>
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={closeOverlay}
                      className="min-h-[40px] px-3.5 py-2 text-xs font-semibold text-[#57534E] hover:text-[#181715] hover:bg-[#EDEAE2] rounded-xl cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      onClick={(e) => {
                        if (partFormName.trim()) emitButtonBurstVfx(e.currentTarget, { major: true });
                      }}
                      disabled={!partFormName.trim()}
                      className="sakuga-pressable min-h-[40px] px-4 py-2 text-xs font-bold bg-[#181715] text-[#FFFDF9] rounded-xl disabled:opacity-40 hover:bg-[#2E2C28] cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
