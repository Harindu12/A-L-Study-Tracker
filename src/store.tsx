import React, { createContext, useContext, useState, useEffect, useRef, useCallback, ReactNode } from 'react';
import {
  Subject,
  Lesson,
  LessonPart,
  LessonStudySheet,
  StudySheetSourceMode,
  Revisit,
  DailyEntry,
} from './types';
import { addDays, todayStr } from './utils';

interface AppState {
  subjects: Subject[];
  lessons: Lesson[];
  revisits: Revisit[];
  dailyEntries: Record<string, DailyEntry>;
  examDate?: string;
}

export interface StudySheetAnalysisStatus {
  state: 'idle' | 'analyzing' | 'error';
  error?: string;
}

export interface BackupImportResult {
  ok: boolean;
  error?: string;
  counts?: {
    subjects: number;
    lessons: number;
    days: number;
  };
}

interface AppContextType extends AppState {
  addSubject: (subject: Omit<Subject, 'id'>) => void;
  updateSubject: (id: string, updates: Partial<Subject>) => void;
  deleteSubject: (id: string) => void;
  addLesson: (lesson: Omit<Lesson, 'id' | 'done' | 'confidence' | 'completedDate'>) => void;
  updateLesson: (id: string, updates: Partial<Lesson>) => void;
  updateLessonParts: (id: string, parts: LessonPart[]) => void;
  deleteLesson: (id: string) => void;
  markLessonDone: (id: string, date: string) => void;
  updateRevisit: (id: string, updates: Partial<Revisit>) => void;
  saveDailyEntry: (date: string, entry: DailyEntry) => void;
  updateDailyEntry: (date: string, entry: DailyEntry) => void;
  setExamDate: (date: string) => void;
  importState: (rawPayload: unknown) => BackupImportResult;
  studySheetStatus: Record<string, StudySheetAnalysisStatus>;
  analyzeLessonForRevisit: (
    lessonId: string,
    options?: {
      forceRefresh?: boolean;
      onlyPartId?: string;
      overridePartContext?: { partId: string; userContext: string };
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  togglePartFocusFlag: (lessonId: string, partId: string) => boolean;
  updatePartNote: (lessonId: string, partId: string, userNote: string) => void;
  updateLessonNotes: (lessonId: string, lessonNotes: string) => void;
}

const STORAGE_KEY = 'al_study_tracker_data';
export const CUSTOM_TARGETS_STORAGE_KEY = 'study_tracker_custom_weekly_targets';

const defaultState: AppState = {
  subjects: [],
  lessons: [],
  revisits: [],
  dailyEntries: {},
  examDate: undefined,
};

const VALID_SOURCE_MODES = new Set<StudySheetSourceMode>(['video', 'captions', 'notes', 'unavailable']);

function sanitizeStringList(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);
  return cleaned.length > 0 ? cleaned : undefined;
}

function sanitizeStudySheet(raw: unknown): LessonStudySheet | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const s = raw as Record<string, unknown>;
  const status = s.status === 'ready' || s.status === 'partial' || s.status === 'error' ? s.status : 'ready';
  const overview = typeof s.overview === 'string' ? s.overview.trim() : '';
  const specialPoints = sanitizeStringList(s.specialPoints) || [];
  const generatedAt = typeof s.generatedAt === 'string' && s.generatedAt ? s.generatedAt : new Date().toISOString();
  const errorMessage = typeof s.errorMessage === 'string' && s.errorMessage.trim() ? s.errorMessage.trim() : undefined;
  const partsSignature =
    typeof s.partsSignature === 'string' && s.partsSignature.trim() ? s.partsSignature.trim() : undefined;

  if (!overview && specialPoints.length === 0 && !errorMessage && !partsSignature) {
    return undefined;
  }

  return {
    overview,
    specialPoints,
    generatedAt,
    status,
    ...(errorMessage ? { errorMessage } : {}),
    ...(partsSignature ? { partsSignature } : {}),
  };
}

export function computeLessonPartsSignature(lesson: Pick<Lesson, 'name' | 'parts'>): string {
  const parts = Array.isArray(lesson.parts) ? lesson.parts : [];
  return `${lesson.name.trim()}::${parts
    .map((p) =>
      [
        p.id,
        (p.name || '').trim(),
        (p.title || '').trim(),
        (p.videoLink || '').trim(),
        (p.userContext || '').trim(),
      ].join('|')
    )
    .join(';')}`;
}

const cleanState = (raw: any): AppState => {
  if (!raw || typeof raw !== 'object') return defaultState;

  const subjects: Subject[] = Array.isArray(raw.subjects) ? raw.subjects : [];
  let lessons: Lesson[] = Array.isArray(raw.lessons) ? [...raw.lessons] : [];
  let revisits: Revisit[] = Array.isArray(raw.revisits) ? [...raw.revisits] : [];

  // Detect and fix corrupted/duplicate lessons (e.g. "uYBonds" alongside "Bonds")
  const idRemap = new Map<string, string>(); // corruptedId -> canonicalId

  lessons.forEach((lesson) => {
    const rawName = (lesson.name || '').trim();
    // Look for another lesson in the same subject whose name is a pure suffix of this lesson
    const match = lessons.find((other) => {
      if (other.id === lesson.id || other.subjectId !== lesson.subjectId) return false;
      const otherName = (other.name || '').trim();
      return (
        otherName.length > 0 &&
        rawName.endsWith(otherName) &&
        rawName.length > otherName.length &&
        rawName.length <= otherName.length + 5
      );
    });

    if (match) {
      idRemap.set(lesson.id, match.id);
    }
  });

  // Remove exact duplicates and remapped corrupted lessons
  const seenLessonKeys = new Set<string>();
  const filteredLessons: Lesson[] = [];

  lessons.forEach((lesson) => {
    if (idRemap.has(lesson.id)) return;
    const cleanName = (lesson.name || '').trim();
    const key = `${lesson.subjectId}::${cleanName.toLowerCase()}`;
    if (!seenLessonKeys.has(key)) {
      seenLessonKeys.add(key);
      filteredLessons.push({ ...lesson, name: cleanName });
    } else {
      const canonical = filteredLessons.find(
        (l) => l.subjectId === lesson.subjectId && l.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      if (canonical) {
        idRemap.set(lesson.id, canonical.id);
      }
    }
  });
  // Migration: ensure every lesson has a valid parts array
  lessons = filteredLessons.map((l: any) => {
    // Check if the lesson already has parts defined by the user
    const hasExistingParts = Array.isArray(l.parts) && l.parts.length > 0;

    if (hasExistingParts) {
      const legacyAllPastPaper = l.parts.length > 0 && l.parts.every((p: any) => !!p.pastPaper);
      const studySheet = sanitizeStudySheet(l.studySheet);
      return {
        ...l,
        pastPaperDone: typeof l.pastPaperDone === 'boolean' ? l.pastPaperDone : legacyAllPastPaper,
        ...(studySheet ? { studySheet } : {}),
        ...(typeof l.lessonNotes === 'string' && l.lessonNotes.trim() ? { lessonNotes: l.lessonNotes } : {}),
        parts: l.parts.map((p: any) => {
          const aiPoints = sanitizeStringList(p.aiPoints);
          const aiFocusPoints = sanitizeStringList(p.aiFocusPoints);
          const aiSpecialPoints = sanitizeStringList(p.aiSpecialPoints);
          const aiSourceMode = VALID_SOURCE_MODES.has(p.aiSourceMode)
            ? (p.aiSourceMode as StudySheetSourceMode)
            : undefined;
          return {
            id: typeof p.id === 'string' ? p.id : Math.random().toString(36).slice(2, 10),
            name: typeof p.name === 'string' && p.name.trim() ? p.name : 'Part',
            ...(typeof p.title === 'string' && p.title.trim() ? { title: p.title } : {}),
            ...(typeof p.videoLink === 'string' && p.videoLink.trim() ? { videoLink: p.videoLink } : {}),
            ...(typeof p.videoDurationMinutes === 'number' &&
            Number.isFinite(p.videoDurationMinutes) &&
            p.videoDurationMinutes > 0
              ? { videoDurationMinutes: Math.round(p.videoDurationMinutes) }
              : {}),
            watched: !!p.watched,
            pastPaper: !!p.pastPaper,
            ...(aiPoints ? { aiPoints } : {}),
            ...(aiFocusPoints ? { aiFocusPoints } : {}),
            ...(aiSpecialPoints ? { aiSpecialPoints } : {}),
            ...(aiSourceMode ? { aiSourceMode } : {}),
            ...(typeof p.aiUpdatedAt === 'string' && p.aiUpdatedAt ? { aiUpdatedAt: p.aiUpdatedAt } : {}),
            ...(typeof p.userContext === 'string' && p.userContext.trim() ? { userContext: p.userContext } : {}),
            ...(typeof p.userNote === 'string' && p.userNote.trim() ? { userNote: p.userNote } : {}),
            ...(p.focusFlagged === true ? { focusFlagged: true } : {}),
          };
        }),
      };
    }

    // Migration Case 1: Old lesson that was marked complete under the old simple checkbox system
    if (l.done) {
      return {
        ...l,
        pastPaperDone: typeof l.pastPaperDone === 'boolean' ? l.pastPaperDone : true,
        parts: [
          {
            id: Math.random().toString(36).slice(2, 10),
            name: 'Full lesson',
            watched: true,
            pastPaper: true,
          },
        ],
      };
    }

    // Migration Case 2: Old lesson that was not marked done
    // Create an unwatched default part ("Day 01") to avoid errors when expanded and displayed,
    // and to ensure accurate video/part counts
    return {
      ...l,
      pastPaperDone: typeof l.pastPaperDone === 'boolean' ? l.pastPaperDone : false,
      parts: [
        {
          id: Math.random().toString(36).slice(2, 10),
          name: 'Day 01',
          watched: false,
          pastPaper: false,
        },
      ],
    };
  });

  // Remap revisits referencing remapped lessons
  revisits = revisits.map((r) => ({
    ...r,
    lessonId: idRemap.get(r.lessonId) || r.lessonId,
  }));

  // Filter out revisits for lessons that don't exist or aren't done
  const validCompletedLessonIds = new Set(lessons.filter((l) => l.done).map((l) => l.id));
  revisits = revisits.filter((r) => validCompletedLessonIds.has(r.lessonId));

  // Exactly one set of revisit reminders (Day 3, Day 7, Day 30) per completed lesson
  const seenRevisits = new Set<string>();
  const dedupedRevisits: Revisit[] = [];

  revisits.forEach((r) => {
    const key = `${r.lessonId}::${r.type}`;
    if (!seenRevisits.has(key)) {
      seenRevisits.add(key);
      dedupedRevisits.push(r);
    }
  });

  return {
    subjects,
    lessons,
    revisits: dedupedRevisits,
    dailyEntries: raw.dailyEntries && typeof raw.dailyEntries === 'object' ? raw.dailyEntries : {},
    examDate: typeof raw.examDate === 'string' ? raw.examDate : undefined,
  };
};

const AppContext = createContext<AppContextType | undefined>(undefined);

export const StoreProvider = ({ children }: { children: ReactNode }) => {
  const [state, setState] = useState<AppState>(defaultState);
  const [isLoaded, setIsLoaded] = useState(false);
  const [studySheetStatus, setStudySheetStatus] = useState<Record<string, StudySheetAnalysisStatus>>({});

  const stateRef = useRef<AppState>(state);
  stateRef.current = state;
  const inFlightLessonsRef = useRef<Set<string>>(new Set());
  const autoAttemptedSigRef = useRef<Record<string, string>>({});

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        setState(cleanState(parsed));
      } catch (e) {
        console.error('Failed to parse state from localStorage', e);
      }
    }
    setIsLoaded(true);
  }, []);

  useEffect(() => {
    if (isLoaded) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
  }, [state, isLoaded]);

  const addSubject = (subject: Omit<Subject, 'id'>) => {
    setState((prev) => ({
      ...prev,
      subjects: [...prev.subjects, { ...subject, name: subject.name.trim(), id: Math.random().toString(36).slice(2, 10) }],
    }));
  };

  const updateSubject = (id: string, updates: Partial<Subject>) => {
    setState((prev) => ({
      ...prev,
      subjects: prev.subjects.map((s) =>
        s.id === id
          ? {
              ...s,
              ...updates,
              name: updates.name !== undefined ? updates.name.trim() : s.name,
            }
          : s
      ),
    }));
  };

  const deleteSubject = (id: string) => {
    setState((prev) => {
      const cleanedEntries: Record<string, DailyEntry> = {};
      for (const [dateStr, entry] of Object.entries<DailyEntry>(prev.dailyEntries)) {
        cleanedEntries[dateStr] = {
          ...entry,
          subjects: Array.isArray(entry.subjects)
            ? entry.subjects.filter((s) => s.subjectId !== id)
            : [],
          hours: Array.isArray(entry.hours)
            ? entry.hours.map((h) => (h.subjectId === id ? { ...h, subjectId: undefined } : h))
            : [],
        };
      }
      return {
        ...prev,
        subjects: prev.subjects.filter((s) => s.id !== id),
        lessons: prev.lessons.filter((l) => l.subjectId !== id),
        revisits: prev.revisits.filter((r) => r.subjectId !== id),
        dailyEntries: cleanedEntries,
      };
    });
  };

  const addLesson = (lesson: Omit<Lesson, 'id' | 'done' | 'confidence' | 'completedDate'>) => {
    setState((prev) => ({
      ...prev,
      lessons: [
        ...prev.lessons,
        {
          ...lesson,
          name: lesson.name.trim(),
          id: Math.random().toString(36).slice(2, 10),
          done: false,
          completedDate: null,
          parts: Array.isArray(lesson.parts) && lesson.parts.length > 0
            ? lesson.parts
            : [
                {
                  id: Math.random().toString(36).slice(2, 10),
                  name: 'Day 01',
                  watched: false,
                  pastPaper: false,
                },
              ],
        },
      ],
    }));
  };

  const deleteLesson = (id: string) => {
    setState((prev) => {
      const cleanedEntries: Record<string, DailyEntry> = {};
      for (const [dateStr, entry] of Object.entries<DailyEntry>(prev.dailyEntries)) {
        cleanedEntries[dateStr] = {
          ...entry,
          subjects: Array.isArray(entry.subjects)
            ? entry.subjects.filter((s) => s.lessonId !== id)
            : [],
        };
      }
      return {
        ...prev,
        lessons: prev.lessons.filter((l) => l.id !== id),
        revisits: prev.revisits.filter((r) => r.lessonId !== id),
        dailyEntries: cleanedEntries,
      };
    });
  };

  const setExamDate = (date: string) => {
    setState((prev) => ({
      ...prev,
      examDate: date,
    }));
  };

  const updateLesson = (id: string, updates: Partial<Lesson>) => {
    setState((prev) => {
      const cleanUpdates = { ...updates };
      if (typeof cleanUpdates.name === 'string') {
        cleanUpdates.name = cleanUpdates.name.trim();
      }
      let revisits = prev.revisits;
      if (cleanUpdates.done === false) {
        // Remove revisits when lesson is unmarked
        revisits = prev.revisits.filter((r) => r.lessonId !== id);
      }
      return {
        ...prev,
        lessons: prev.lessons.map((l) => (l.id === id ? { ...l, ...cleanUpdates } : l)),
        revisits,
      };
    });
  };

  const syncDailyEntriesForLessonParts = (
    entries: Record<string, DailyEntry>,
    lessonId: string,
    parts: LessonPart[]
  ): Record<string, DailyEntry> => {
    const partWatchedMap = new Map(parts.map((p) => [p.id, !!p.watched]));
    let changed = false;
    const nextEntries: Record<string, DailyEntry> = {};

    for (const [dateStr, entry] of Object.entries(entries)) {
      if (!Array.isArray(entry.subjects) || entry.subjects.length === 0) {
        nextEntries[dateStr] = entry;
        continue;
      }
      let entryChanged = false;
      const updatedSubjects = entry.subjects.map((s) => {
        if (s.lessonId === lessonId && s.partId && partWatchedMap.has(s.partId)) {
          const targetWatched = partWatchedMap.get(s.partId)!;
          if (s.studied !== targetWatched) {
            entryChanged = true;
            return { ...s, studied: targetWatched };
          }
        }
        return s;
      });
      if (entryChanged) {
        changed = true;
        nextEntries[dateStr] = { ...entry, subjects: updatedSubjects };
      } else {
        nextEntries[dateStr] = entry;
      }
    }

    return changed ? nextEntries : entries;
  };

  const updateLessonParts = (id: string, parts: LessonPart[]) => {
    setState((prev) => {
      const lesson = prev.lessons.find((l) => l.id === id);
      if (!lesson) return prev;

      const allPartsComplete = parts.length > 0 && parts.every((p) => p.watched);
      const syncedEntries = syncDailyEntriesForLessonParts(prev.dailyEntries, id, parts);

      // Auto-mark done if all parts complete and not already done
      if (allPartsComplete && !lesson.done) {
        const date = todayStr();
        const cleanRevisits = prev.revisits.filter((r) => r.lessonId !== id);
        const newRevisits: Revisit[] = [
          {
            id: Math.random().toString(36).slice(2, 10),
            lessonId: lesson.id,
            subjectId: lesson.subjectId,
            date: addDays(date, 3),
            type: 'Day 3',
            done: false,
          },
          {
            id: Math.random().toString(36).slice(2, 10),
            lessonId: lesson.id,
            subjectId: lesson.subjectId,
            date: addDays(date, 7),
            type: 'Day 7',
            done: false,
          },
          {
            id: Math.random().toString(36).slice(2, 10),
            lessonId: lesson.id,
            subjectId: lesson.subjectId,
            date: addDays(date, 30),
            type: 'Day 30',
            done: false,
          },
        ];

        return {
          ...prev,
          lessons: prev.lessons.map((l) =>
            l.id === id
              ? {
                  ...l,
                  parts,
                  done: true,
                  completedDate: l.completedDate || date,
                }
              : l
          ),
          revisits: [...cleanRevisits, ...newRevisits],
          dailyEntries: syncedEntries,
        };
      }

      // If lesson was previously marked done and user unchecks a part, revert completion & clear stale revisits
      if (!allPartsComplete && lesson.done) {
        return {
          ...prev,
          lessons: prev.lessons.map((l) =>
            l.id === id
              ? {
                  ...l,
                  parts,
                  done: false,
                  completedDate: null,
                }
              : l
          ),
          revisits: prev.revisits.filter((r) => r.lessonId !== id),
          dailyEntries: syncedEntries,
        };
      }

      return {
        ...prev,
        lessons: prev.lessons.map((l) => (l.id === id ? { ...l, parts } : l)),
        dailyEntries: syncedEntries,
      };
    });
  };

  const markLessonDone = (id: string, date: string) => {
    setState((prev) => {
      const lesson = prev.lessons.find((l) => l.id === id);
      if (!lesson) return prev;

      // Ensure parts reflect the watched status
      const updatedParts =
        lesson.parts && lesson.parts.length > 0
          ? lesson.parts.map((p) => ({ ...p, watched: true }))
          : [
              {
                id: Math.random().toString(36).slice(2, 10),
                name: 'Full lesson',
                watched: true,
                pastPaper: false,
              },
            ];

      const syncedEntries = syncDailyEntriesForLessonParts(prev.dailyEntries, id, updatedParts);

      // Remove any existing revisits for this lesson to ensure strictly one set
      const cleanRevisits = prev.revisits.filter((r) => r.lessonId !== id);

      const newRevisits: Revisit[] = [
        {
          id: Math.random().toString(36).slice(2, 10),
          lessonId: lesson.id,
          subjectId: lesson.subjectId,
          date: addDays(date, 3),
          type: 'Day 3',
          done: false,
        },
        {
          id: Math.random().toString(36).slice(2, 10),
          lessonId: lesson.id,
          subjectId: lesson.subjectId,
          date: addDays(date, 7),
          type: 'Day 7',
          done: false,
        },
        {
          id: Math.random().toString(36).slice(2, 10),
          lessonId: lesson.id,
          subjectId: lesson.subjectId,
          date: addDays(date, 30),
          type: 'Day 30',
          done: false,
        },
      ];

      return {
        ...prev,
        lessons: prev.lessons.map((l) =>
          l.id === id ? { ...l, done: true, completedDate: date, parts: updatedParts } : l
        ),
        revisits: [...cleanRevisits, ...newRevisits],
        dailyEntries: syncedEntries,
      };
    });
  };

  const updateRevisit = (id: string, updates: Partial<Revisit>) => {
    setState((prev) => ({
      ...prev,
      revisits: prev.revisits.map((r) => (r.id === id ? { ...r, ...updates } : r)),
    }));
  };

  const saveDailyEntry = (date: string, entry: DailyEntry) => {
    setState((prev) => {
      return {
        ...prev,
        dailyEntries: {
          ...prev.dailyEntries,
          [date]: entry,
        },
      };
    });
  };

  const importState = (rawPayload: unknown): BackupImportResult => {
    if (!rawPayload || typeof rawPayload !== 'object') {
      return { ok: false, error: 'Invalid backup file format.' };
    }
    const obj = rawPayload as Record<string, unknown>;
    const candidate =
      obj.data && typeof obj.data === 'object' ? (obj.data as Record<string, unknown>) : obj;

    const hasValidCore =
      Array.isArray(candidate.subjects) &&
      Array.isArray(candidate.lessons) &&
      (candidate.dailyEntries === undefined || typeof candidate.dailyEntries === 'object');

    if (!hasValidCore) {
      return {
        ok: false,
        error: 'This JSON file does not contain valid A/L Study Tracker data.',
      };
    }

    const cleaned = cleanState(candidate);
    setState(cleaned);

    if (obj.customWeeklyTargets && typeof obj.customWeeklyTargets === 'object') {
      const sanitizedTargets: Record<string, number> = {};
      for (const [k, v] of Object.entries(obj.customWeeklyTargets as Record<string, unknown>)) {
        if (typeof v === 'number' && v > 0) {
          sanitizedTargets[k] = v;
        }
      }
      try {
        localStorage.setItem(CUSTOM_TARGETS_STORAGE_KEY, JSON.stringify(sanitizedTargets));
      } catch {
        // Ignore storage quota errors
      }
    }

    return {
      ok: true,
      counts: {
        subjects: cleaned.subjects.length,
        lessons: cleaned.lessons.length,
        days: Object.keys(cleaned.dailyEntries).length,
      },
    };
  };

  const analyzeLessonForRevisit = useCallback(
    async (
      lessonId: string,
      options?: {
        forceRefresh?: boolean;
        onlyPartId?: string;
        overridePartContext?: { partId: string; userContext: string };
      }
    ): Promise<{ ok: boolean; error?: string }> => {
      const current = stateRef.current;
      const lesson = current.lessons.find((l) => l.id === lessonId);
      if (!lesson) return { ok: false, error: 'Lesson not found.' };

      const baseParts = Array.isArray(lesson.parts) ? lesson.parts : [];
      const effectiveParts = options?.overridePartContext
        ? baseParts.map((p) =>
            p.id === options.overridePartContext!.partId
              ? { ...p, userContext: options.overridePartContext!.userContext.trim() || undefined }
              : p
          )
        : baseParts;

      if (options?.overridePartContext) {
        setState((prev) => ({
          ...prev,
          lessons: prev.lessons.map((l) =>
            l.id === lessonId
              ? {
                  ...l,
                  parts: (l.parts || []).map((p) =>
                    p.id === options.overridePartContext!.partId
                      ? {
                          ...p,
                          userContext: options.overridePartContext!.userContext.trim() || undefined,
                        }
                      : p
                  ),
                }
              : l
          ),
        }));
      }

      if (effectiveParts.length === 0) {
        return { ok: false, error: 'This lesson has no parts to analyze.' };
      }

      const targetParts = options?.onlyPartId
        ? effectiveParts.filter((p) => p.id === options.onlyPartId)
        : effectiveParts;

      if (targetParts.length === 0) {
        return { ok: false, error: 'Selected part not found.' };
      }

      const signature = computeLessonPartsSignature({ name: lesson.name, parts: effectiveParts });
      if (
        !options?.forceRefresh &&
        !options?.onlyPartId &&
        lesson.studySheet?.partsSignature === signature &&
        lesson.studySheet?.status !== 'error'
      ) {
        return { ok: true };
      }

      if (inFlightLessonsRef.current.has(lessonId)) {
        return { ok: false, error: 'Analysis is already running for this lesson.' };
      }

      inFlightLessonsRef.current.add(lessonId);
      autoAttemptedSigRef.current[lessonId] = signature;
      setStudySheetStatus((prev) => ({
        ...prev,
        [lessonId]: { state: 'analyzing' },
      }));

      const subjectName = current.subjects.find((s) => s.id === lesson.subjectId)?.name || '';

      try {
        const response = await fetch('/api/revisit/analyze-lesson', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subjectName,
            lessonName: lesson.name,
            parts: targetParts.map((p) => ({
              id: p.id,
              name: p.name,
              title: p.title,
              videoLink: p.videoLink,
              userContext: p.userContext,
            })),
          }),
        });

        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
          overview?: string;
          specialPoints?: string[];
          generatedAt?: string;
          status?: 'ready' | 'partial' | 'error';
          parts?: Array<{
            id: string;
            aiPoints?: string[];
            aiFocusPoints?: string[];
            aiSpecialPoints?: string[];
            aiSourceMode?: StudySheetSourceMode;
            aiUpdatedAt?: string;
          }>;
        };

        if (!response.ok) {
          const errMsg = payload.error || 'Could not analyze lesson videos right now.';
          setStudySheetStatus((prev) => ({
            ...prev,
            [lessonId]: { state: 'error', error: errMsg },
          }));
          return { ok: false, error: errMsg };
        }

        const analyzedMap = new Map((payload.parts || []).map((p) => [p.id, p]));

        setState((prev) => ({
          ...prev,
          lessons: prev.lessons.map((l) => {
            if (l.id !== lessonId) return l;
            const mergedParts = (l.parts || []).map((existingPart) => {
              const incoming = analyzedMap.get(existingPart.id);
              if (!incoming) return existingPart;
              return {
                ...existingPart,
                aiPoints: incoming.aiPoints || [],
                aiFocusPoints: incoming.aiFocusPoints || [],
                aiSpecialPoints: incoming.aiSpecialPoints || [],
                aiSourceMode: incoming.aiSourceMode || 'unavailable',
                aiUpdatedAt: incoming.aiUpdatedAt || payload.generatedAt || new Date().toISOString(),
              };
            });

            const nextHasUnavailable = mergedParts.some((p) => p.aiSourceMode === 'unavailable');
            const nextHasUsable = mergedParts.some((p) => p.aiSourceMode && p.aiSourceMode !== 'unavailable');
            const isSinglePartUpdate = Boolean(options?.onlyPartId);
            const nextOverview =
              isSinglePartUpdate && l.studySheet?.overview
                ? l.studySheet.overview
                : payload.overview || l.studySheet?.overview || '';
            const nextSpecialPoints =
              isSinglePartUpdate && l.studySheet?.specialPoints?.length
                ? l.studySheet.specialPoints
                : payload.specialPoints || l.studySheet?.specialPoints || [];

            return {
              ...l,
              parts: mergedParts,
              studySheet: {
                overview: nextOverview,
                specialPoints: nextSpecialPoints,
                generatedAt: payload.generatedAt || new Date().toISOString(),
                status: !nextHasUsable ? 'partial' : nextHasUnavailable ? 'partial' : 'ready',
                partsSignature: computeLessonPartsSignature({ name: l.name, parts: mergedParts }),
              },
            };
          }),
        }));

        setStudySheetStatus((prev) => ({
          ...prev,
          [lessonId]: { state: 'idle' },
        }));

        return { ok: true };
      } catch (err) {
        const errMsg =
          err instanceof Error && err.message
            ? err.message
            : 'Network error while generating study sheet.';
        setStudySheetStatus((prev) => ({
          ...prev,
          [lessonId]: { state: 'error', error: errMsg },
        }));
        return { ok: false, error: errMsg };
      } finally {
        inFlightLessonsRef.current.delete(lessonId);
      }
    },
    []
  );

  // Auto-generate Smart Revisit Study Sheets whenever a completed lesson with revisits lacks up-to-date AI analysis
  useEffect(() => {
    if (!isLoaded) return;
    const activeRevisitLessonIds = new Set(state.revisits.map((r) => r.lessonId));

    for (const lesson of state.lessons) {
      if (!lesson.done || !activeRevisitLessonIds.has(lesson.id)) continue;
      const parts = Array.isArray(lesson.parts) ? lesson.parts : [];
      if (parts.length === 0) continue;
      const hasAnySourceMaterial = parts.some(
        (p) => Boolean(p.videoLink?.trim()) || Boolean(p.title?.trim()) || Boolean(p.userContext?.trim())
      );
      if (!hasAnySourceMaterial) continue;

      const sig = computeLessonPartsSignature(lesson);
      if (lesson.studySheet?.partsSignature === sig && lesson.studySheet?.status !== 'error') {
        continue;
      }
      if (autoAttemptedSigRef.current[lesson.id] === sig || inFlightLessonsRef.current.has(lesson.id)) {
        continue;
      }

      void analyzeLessonForRevisit(lesson.id);
    }
  }, [isLoaded, state.lessons, state.revisits, analyzeLessonForRevisit]);

  const togglePartFocusFlag = useCallback((lessonId: string, partId: string): boolean => {
    let nextValue = false;
    setState((prev) => ({
      ...prev,
      lessons: prev.lessons.map((l) => {
        if (l.id !== lessonId) return l;
        return {
          ...l,
          parts: (l.parts || []).map((p) => {
            if (p.id !== partId) return p;
            nextValue = !p.focusFlagged;
            return { ...p, focusFlagged: nextValue };
          }),
        };
      }),
    }));
    return nextValue;
  }, []);

  const updatePartNote = useCallback((lessonId: string, partId: string, userNote: string) => {
    setState((prev) => ({
      ...prev,
      lessons: prev.lessons.map((l) => {
        if (l.id !== lessonId) return l;
        return {
          ...l,
          parts: (l.parts || []).map((p) =>
            p.id === partId ? { ...p, userNote: userNote.trim() ? userNote : undefined } : p
          ),
        };
      }),
    }));
  }, []);

  const updateLessonNotes = useCallback((lessonId: string, lessonNotes: string) => {
    setState((prev) => ({
      ...prev,
      lessons: prev.lessons.map((l) =>
        l.id === lessonId ? { ...l, lessonNotes: lessonNotes.trim() ? lessonNotes : undefined } : l
      ),
    }));
  }, []);

  if (!isLoaded) return null;

  return (
    <AppContext.Provider
      value={{
        ...state,
        addSubject,
        updateSubject,
        deleteSubject,
        addLesson,
        updateLesson,
        updateLessonParts,
        deleteLesson,
        markLessonDone,
        updateRevisit,
        saveDailyEntry,
        updateDailyEntry: saveDailyEntry,
        setExamDate,
        importState,
        studySheetStatus,
        analyzeLessonForRevisit,
        togglePartFocusFlag,
        updatePartNote,
        updateLessonNotes,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useStore = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useStore must be used within a StoreProvider');
  }
  return context;
};
