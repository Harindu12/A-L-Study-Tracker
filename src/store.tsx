import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo, ReactNode } from 'react';
import {
  Subject,
  Lesson,
  LessonPart,
  LessonStudySheet,
  StudySheetLanguage,
  StudySheetSourceMode,
  Revisit,
  DailyEntry,
  RecurringBlock,
} from './types';
import { addDays, todayStr } from './utils';

interface AppState {
  subjects: Subject[];
  lessons: Lesson[];
  revisits: Revisit[];
  dailyEntries: Record<string, DailyEntry>;
  recurringBlocks: RecurringBlock[];
  examDate?: string;
  revisitLanguage?: StudySheetLanguage;
}

export interface StudySheetAnalysisStatus {
  state: 'idle' | 'analyzing' | 'error';
  error?: string;
  completedParts?: number;
  totalParts?: number;
  currentPartName?: string;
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
  addRecurringBlock: (block: Omit<RecurringBlock, 'id'>) => RecurringBlock;
  updateRecurringBlock: (id: string, updates: Partial<Omit<RecurringBlock, 'id'>>) => void;
  deleteRecurringBlock: (id: string) => void;
  setExamDate: (date: string) => void;
  revisitLanguage: StudySheetLanguage;
  setRevisitLanguage: (lang: StudySheetLanguage) => void;
  importState: (rawPayload: unknown) => BackupImportResult;
  studySheetStatus: Record<string, StudySheetAnalysisStatus>;
  analyzeLessonForRevisit: (
    lessonId: string,
    options?: {
      forceRefresh?: boolean;
      resumeUnanalyzed?: boolean;
      onlyPartId?: string;
      overridePartContext?: { partId: string; userContext: string };
      language?: StudySheetLanguage;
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
  recurringBlocks: [],
  examDate: undefined,
  revisitLanguage: 'si',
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
  const language: StudySheetLanguage | undefined =
    s.language === 'si' || s.language === 'en' ? s.language : undefined;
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
    ...(language ? { language } : {}),
    ...(errorMessage ? { errorMessage } : {}),
    ...(partsSignature ? { partsSignature } : {}),
  };
}

export function computeLessonPartsSignature(
  lesson: Pick<Lesson, 'name' | 'parts'>,
  language: StudySheetLanguage = 'si'
): string {
  const parts = Array.isArray(lesson.parts) ? lesson.parts : [];
  return `${language}::${lesson.name.trim()}::${parts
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

  const rawRecurring = Array.isArray(raw.recurringBlocks) ? raw.recurringBlocks : [];
  const validSubjectIds = new Set(subjects.map((s) => s.id));
  const recurringBlocks: RecurringBlock[] = rawRecurring
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const days = Array.isArray(item.daysOfWeek)
        ? Array.from(
            new Set(
              item.daysOfWeek.filter(
                (d): d is number => typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 6
              )
            )
          )
        : [];
      const excluded = Array.isArray(item.excludedDates)
        ? Array.from(
            new Set(
              item.excludedDates.filter(
                (d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)
              )
            )
          )
        : undefined;
      const task = typeof item.task === 'string' ? item.task.trim() : '';
      const id =
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim()
          : Math.random().toString(36).slice(2, 10);
      const startDate =
        typeof item.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.startDate)
          ? item.startDate
          : todayStr();
      const subjectId =
        typeof item.subjectId === 'string' && validSubjectIds.has(item.subjectId)
          ? item.subjectId
          : undefined;
      return {
        id,
        task,
        subjectId,
        category:
          typeof item.category === 'string' && item.category.trim()
            ? item.category.trim()
            : 'Class',
        startTime:
          typeof item.startTime === 'string' && item.startTime.trim()
            ? item.startTime.trim()
            : undefined,
        duration:
          typeof item.duration === 'string' && item.duration.trim()
            ? item.duration.trim()
            : undefined,
        daysOfWeek: days,
        startDate,
        ...(excluded && excluded.length > 0 ? { excludedDates: excluded } : {}),
      } as RecurringBlock;
    })
    .filter((b) => Boolean(b.task) && b.daysOfWeek.length > 0);

  return {
    subjects,
    lessons,
    revisits: dedupedRevisits,
    dailyEntries: raw.dailyEntries && typeof raw.dailyEntries === 'object' ? raw.dailyEntries : {},
    recurringBlocks,
    examDate: typeof raw.examDate === 'string' ? raw.examDate : undefined,
    revisitLanguage: raw.revisitLanguage === 'en' ? 'en' : 'si',
  };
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

const AppContext = createContext<AppContextType | undefined>(undefined);

export const StoreProvider = ({ children }: { children: ReactNode }) => {
  const [state, setState] = useState<AppState>(defaultState);
  const [isLoaded, setIsLoaded] = useState(false);
  const [studySheetStatus, setStudySheetStatus] = useState<Record<string, StudySheetAnalysisStatus>>({});

  const stateRef = useRef<AppState>(state);
  stateRef.current = state;
  const inFlightLessonsRef = useRef<Set<string>>(new Set());
  const autoAttemptedSigRef = useRef<Record<string, string>>({});

  const dirtyPersistRef = useRef(false);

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

  const flushPersist = useCallback(() => {
    if (!dirtyPersistRef.current) return;
    dirtyPersistRef.current = false;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stateRef.current));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  useEffect(() => {
    if (!isLoaded || typeof window === 'undefined') return;
    dirtyPersistRef.current = true;

    let idleId: number | null = null;
    let timerId: number | null = null;

    if ('requestIdleCallback' in window) {
      idleId = (window as unknown as {
        requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number;
      }).requestIdleCallback(() => flushPersist(), { timeout: 400 });
    } else {
      timerId = globalThis.setTimeout(() => flushPersist(), 180) as unknown as number;
    }

    return () => {
      if (idleId !== null && 'cancelIdleCallback' in window) {
        (window as unknown as { cancelIdleCallback: (id: number) => void }).cancelIdleCallback(idleId);
      }
      if (timerId !== null) {
        globalThis.clearTimeout(timerId);
      }
    };
  }, [state, isLoaded, flushPersist]);

  useEffect(() => {
    const handleVisibilityOrUnload = () => {
      if (document.visibilityState === 'hidden') {
        flushPersist();
      }
    };
    window.addEventListener('pagehide', flushPersist);
    window.addEventListener('beforeunload', flushPersist);
    document.addEventListener('visibilitychange', handleVisibilityOrUnload);
    return () => {
      flushPersist();
      window.removeEventListener('pagehide', flushPersist);
      window.removeEventListener('beforeunload', flushPersist);
      document.removeEventListener('visibilitychange', handleVisibilityOrUnload);
    };
  }, [flushPersist]);

  const addSubject = useCallback((subject: Omit<Subject, 'id'>) => {
    setState((prev) => ({
      ...prev,
      subjects: [...prev.subjects, { ...subject, name: subject.name.trim(), id: Math.random().toString(36).slice(2, 10) }],
    }));
  }, []);

  const updateSubject = useCallback((id: string, updates: Partial<Subject>) => {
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
  }, []);

  const deleteSubject = useCallback((id: string) => {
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
  }, []);

  const addLesson = useCallback((lesson: Omit<Lesson, 'id' | 'done' | 'confidence' | 'completedDate'>) => {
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
  }, []);

  const deleteLesson = useCallback((id: string) => {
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
  }, []);

  const setExamDate = useCallback((date: string) => {
    setState((prev) => ({
      ...prev,
      examDate: date,
    }));
  }, []);

  const setRevisitLanguage = useCallback((lang: StudySheetLanguage) => {
    setState((prev) => ({
      ...prev,
      revisitLanguage: lang,
    }));
  }, []);

  const updateLesson = useCallback((id: string, updates: Partial<Lesson>) => {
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
  }, []);

  const updateLessonParts = useCallback((id: string, parts: LessonPart[]) => {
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
  }, []);

  const markLessonDone = useCallback((id: string, date: string) => {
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
  }, []);

  const updateRevisit = useCallback((id: string, updates: Partial<Revisit>) => {
    setState((prev) => ({
      ...prev,
      revisits: prev.revisits.map((r) => (r.id === id ? { ...r, ...updates } : r)),
    }));
  }, []);

  const saveDailyEntry = useCallback((date: string, entry: DailyEntry) => {
    setState((prev) => {
      return {
        ...prev,
        dailyEntries: {
          ...prev.dailyEntries,
          [date]: entry,
        },
      };
    });
  }, []);

  const addRecurringBlock = useCallback((block: Omit<RecurringBlock, 'id'>): RecurringBlock => {
    const created: RecurringBlock = {
      ...block,
      id: Math.random().toString(36).slice(2, 10),
      task: block.task.trim(),
      daysOfWeek: Array.from(new Set(block.daysOfWeek)).filter((d) => d >= 0 && d <= 6),
    };
    setState((prev) => ({
      ...prev,
      recurringBlocks: [...(prev.recurringBlocks || []), created],
    }));
    return created;
  }, []);

  const updateRecurringBlock = useCallback(
    (id: string, updates: Partial<Omit<RecurringBlock, 'id'>>) => {
      setState((prev) => {
        const nextRecurring = (prev.recurringBlocks || []).map((b) =>
          b.id === id
            ? {
                ...b,
                ...updates,
                task: updates.task !== undefined ? updates.task.trim() : b.task,
                daysOfWeek:
                  updates.daysOfWeek !== undefined
                    ? Array.from(new Set(updates.daysOfWeek)).filter((d) => d >= 0 && d <= 6)
                    : b.daysOfWeek,
              }
            : b
        );
        const updatedRule = nextRecurring.find((b) => b.id === id);

        const shouldSyncFields =
          updates.task !== undefined ||
          updates.subjectId !== undefined ||
          updates.category !== undefined ||
          updates.startTime !== undefined ||
          updates.duration !== undefined;

        let nextDailyEntries = prev.dailyEntries;
        if (updatedRule && shouldSyncFields) {
          let mutated = false;
          const cloned: Record<string, DailyEntry> = { ...prev.dailyEntries };
          for (const [dateKey, entry] of Object.entries(prev.dailyEntries) as [string, DailyEntry][]) {
            if (!entry?.hours?.length) continue;
            const hasMatch = entry.hours.some(
              (h) => h.recurringId === id && !h.isRecurringOverride
            );
            if (!hasMatch) continue;
            mutated = true;
            cloned[dateKey] = {
              ...entry,
              hours: entry.hours.map((h) =>
                h.recurringId === id && !h.isRecurringOverride
                  ? {
                      ...h,
                      task: updatedRule.task,
                      subjectId: updatedRule.subjectId,
                      category: updatedRule.category,
                      startTime: updatedRule.startTime,
                      duration: updatedRule.duration,
                    }
                  : h
              ),
            };
          }
          if (mutated) {
            nextDailyEntries = cloned;
          }
        }

        return {
          ...prev,
          recurringBlocks: nextRecurring,
          dailyEntries: nextDailyEntries,
        };
      });
    },
    []
  );

  const deleteRecurringBlock = useCallback((id: string) => {
    setState((prev) => {
      let mutated = false;
      const cloned: Record<string, DailyEntry> = { ...prev.dailyEntries };
      for (const [dateKey, entry] of Object.entries(prev.dailyEntries) as [string, DailyEntry][]) {
        if (!entry?.hours?.length) continue;
        if (!entry.hours.some((h) => h.recurringId === id)) continue;
        mutated = true;
        cloned[dateKey] = {
          ...entry,
          hours: entry.hours
            .filter((h) => !(h.recurringId === id && !h.done))
            .map((h) =>
              h.recurringId === id
                ? { ...h, recurringId: undefined, isRecurringOverride: undefined }
                : h
            ),
        };
      }
      return {
        ...prev,
        recurringBlocks: (prev.recurringBlocks || []).filter((b) => b.id !== id),
        dailyEntries: mutated ? cloned : prev.dailyEntries,
      };
    });
  }, []);

  const importState = useCallback((rawPayload: unknown): BackupImportResult => {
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
  }, []);

  const postRevisitJson = async <T,>(
    endpoint: string,
    body: unknown,
    timeoutMs = 55000
  ): Promise<{ ok: boolean; data?: T; error?: string }> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const rawText = await response.text().catch(() => '');
      let parsed: Record<string, unknown> = {};
      if (rawText) {
        try {
          const json = JSON.parse(rawText);
          if (json && typeof json === 'object') {
            parsed = json as Record<string, unknown>;
          }
        } catch {
          // Non-JSON proxy or server error page
        }
      }

      if (!response.ok) {
        const serverMsg = typeof parsed.error === 'string' && parsed.error.trim() ? parsed.error.trim() : '';
        if (serverMsg) {
          return { ok: false, error: serverMsg };
        }
        const plainSnippet = rawText
          ? rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140)
          : '';
        if (response.status === 403) {
          return {
            ok: false,
            error: plainSnippet
              ? `Access blocked (HTTP 403): ${plainSnippet}`
              : 'Preview proxy returned HTTP 403. Reload the preview or open in a new tab and retry.',
          };
        }
        if (response.status === 504 || response.status === 408) {
          return {
            ok: false,
            error: `Request timed out (HTTP ${response.status}). Tap Retry to continue.`,
          };
        }
        if (response.status === 429) {
          return {
            ok: false,
            error: 'Gemini API rate limit reached. Wait a moment and tap Retry.',
          };
        }
        if (response.status >= 500) {
          return {
            ok: false,
            error: `Server temporarily unavailable (HTTP ${response.status}). Please tap Retry.`,
          };
        }
        return {
          ok: false,
          error: plainSnippet
            ? `Analysis request failed (HTTP ${response.status}): ${plainSnippet}`
            : `Analysis request failed (HTTP ${response.status}). Please retry.`,
        };
      }

      return { ok: true, data: parsed as T };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return {
          ok: false,
          error: 'Video reading timed out. Tap Retry to resume.',
        };
      }
      return {
        ok: false,
        error:
          err instanceof Error && err.message
            ? err.message
            : 'Network error while generating study sheet.',
      };
    } finally {
      window.clearTimeout(timer);
    }
  };

  const analyzeLessonForRevisit = useCallback(
    async (
      lessonId: string,
      options?: {
        forceRefresh?: boolean;
        resumeUnanalyzed?: boolean;
        onlyPartId?: string;
        overridePartContext?: { partId: string; userContext: string };
        language?: StudySheetLanguage;
      }
    ): Promise<{ ok: boolean; error?: string }> => {
      const current = stateRef.current;
      const activeLanguage: StudySheetLanguage = options?.language || current.revisitLanguage || 'si';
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

      const candidateParts = options?.onlyPartId
        ? effectiveParts.filter((p) => p.id === options.onlyPartId)
        : effectiveParts;

      if (candidateParts.length === 0) {
        return { ok: false, error: 'Selected part not found.' };
      }

      const needsLanguageRegen = lesson.studySheet?.language !== activeLanguage;
      const targetParts =
        options?.resumeUnanalyzed && !options?.forceRefresh && !options?.onlyPartId && !needsLanguageRegen
          ? candidateParts.filter((p) => !p.aiSourceMode)
          : candidateParts;

      const partsToProcess = targetParts.length > 0 ? targetParts : candidateParts;

      const signature = computeLessonPartsSignature({ name: lesson.name, parts: effectiveParts }, activeLanguage);
      if (
        !options?.forceRefresh &&
        !options?.resumeUnanalyzed &&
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
        [lessonId]: {
          state: 'analyzing',
          completedParts: 0,
          totalParts: partsToProcess.length,
          currentPartName: partsToProcess[0]?.name,
        },
      }));

      const subjectName = current.subjects.find((s) => s.id === lesson.subjectId)?.name || '';

      try {
        interface PartApiResponse {
          part?: {
            id: string;
            aiPoints?: string[];
            aiFocusPoints?: string[];
            aiSpecialPoints?: string[];
            aiSourceMode?: StudySheetSourceMode;
            aiUpdatedAt?: string;
          };
        }

        const analyzedMap = new Map<string, NonNullable<PartApiResponse['part']>>();

        for (let i = 0; i < partsToProcess.length; i++) {
          const part = partsToProcess[i];
          setStudySheetStatus((prev) => ({
            ...prev,
            [lessonId]: {
              state: 'analyzing',
              completedParts: i,
              totalParts: partsToProcess.length,
              currentPartName: part.name,
            },
          }));

          const partRes = await postRevisitJson<PartApiResponse>(
            '/api/revisit/analyze-part',
            {
              subjectName,
              lessonName: lesson.name,
              language: activeLanguage,
              part: {
                id: part.id,
                name: part.name,
                title: part.title,
                videoLink: part.videoLink,
                userContext: part.userContext,
              },
            },
            55000
          );

          if (!partRes.ok) {
            const errMsg = partRes.error || 'Could not analyze this part right now.';
            setStudySheetStatus((prev) => ({
              ...prev,
              [lessonId]: { state: 'error', error: errMsg },
            }));
            return { ok: false, error: errMsg };
          }

          if (!partRes.data?.part) {
            const errMsg = 'Invalid response from video analysis service.';
            setStudySheetStatus((prev) => ({
              ...prev,
              [lessonId]: { state: 'error', error: errMsg },
            }));
            return { ok: false, error: errMsg };
          }

          const incoming = partRes.data.part;
          analyzedMap.set(incoming.id, incoming);

          // Incrementally persist each finished part immediately
          setState((prev) => ({
            ...prev,
            lessons: prev.lessons.map((l) => {
              if (l.id !== lessonId) return l;
              const mergedParts = (l.parts || []).map((existingPart) => {
                if (existingPart.id !== incoming.id) return existingPart;
                return {
                  ...existingPart,
                  aiPoints: incoming.aiPoints || [],
                  aiFocusPoints: incoming.aiFocusPoints || [],
                  aiSpecialPoints: incoming.aiSpecialPoints || [],
                  aiSourceMode: incoming.aiSourceMode || 'unavailable',
                  aiUpdatedAt: incoming.aiUpdatedAt || new Date().toISOString(),
                };
              });
              return { ...l, parts: mergedParts };
            }),
          }));

          if (i < partsToProcess.length - 1) {
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
        }

        const latestLesson = stateRef.current.lessons.find((l) => l.id === lessonId) || lesson;
        const latestParts = (latestLesson.parts || effectiveParts).map((p) => {
          const incoming = analyzedMap.get(p.id);
          if (!incoming) return p;
          return {
            ...p,
            aiPoints: incoming.aiPoints || [],
            aiFocusPoints: incoming.aiFocusPoints || [],
            aiSpecialPoints: incoming.aiSpecialPoints || [],
            aiSourceMode: incoming.aiSourceMode || 'unavailable',
            aiUpdatedAt: incoming.aiUpdatedAt || new Date().toISOString(),
          };
        });

        const hasAnyUsable = latestParts.some(
          (p) =>
            p.aiSourceMode &&
            p.aiSourceMode !== 'unavailable' &&
            ((p.aiPoints && p.aiPoints.length > 0) ||
              (p.aiFocusPoints && p.aiFocusPoints.length > 0) ||
              (p.aiSpecialPoints && p.aiSpecialPoints.length > 0))
        );

        let nextOverview = latestLesson.studySheet?.overview || '';
        let nextSpecialPoints = latestLesson.studySheet?.specialPoints || [];
        let generatedAt = new Date().toISOString();

        const isSinglePartUpdate = Boolean(options?.onlyPartId);
        const needsSynthesis =
          hasAnyUsable && (!isSinglePartUpdate || !latestLesson.studySheet?.overview);

        if (needsSynthesis) {
          setStudySheetStatus((prev) => ({
            ...prev,
            [lessonId]: {
              state: 'analyzing',
              completedParts: partsToProcess.length,
              totalParts: partsToProcess.length,
              currentPartName: 'Lesson summary',
            },
          }));

          const synthRes = await postRevisitJson<{
            overview?: string;
            specialPoints?: string[];
            generatedAt?: string;
          }>(
            '/api/revisit/synthesize-lesson',
            {
              subjectName,
              lessonName: lesson.name,
              language: activeLanguage,
              parts: latestParts.map((p) => ({
                id: p.id,
                partName: p.name,
                aiPoints: p.aiPoints || [],
                aiFocusPoints: p.aiFocusPoints || [],
                aiSpecialPoints: p.aiSpecialPoints || [],
                aiSourceMode: p.aiSourceMode || 'unavailable',
              })),
            },
            25000
          );

          if (synthRes.ok && synthRes.data) {
            if (typeof synthRes.data.overview === 'string') {
              nextOverview = synthRes.data.overview;
            }
            if (Array.isArray(synthRes.data.specialPoints)) {
              nextSpecialPoints = synthRes.data.specialPoints;
            }
            if (typeof synthRes.data.generatedAt === 'string') {
              generatedAt = synthRes.data.generatedAt;
            }
          }
        }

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
                aiUpdatedAt: incoming.aiUpdatedAt || generatedAt,
              };
            });

            const nextHasUnavailable = mergedParts.some((p) => p.aiSourceMode === 'unavailable');
            const nextHasUsable = mergedParts.some((p) => p.aiSourceMode && p.aiSourceMode !== 'unavailable');

            return {
              ...l,
              parts: mergedParts,
              studySheet: {
                overview: nextOverview,
                specialPoints: nextSpecialPoints,
                generatedAt,
                status: !nextHasUsable ? 'partial' : nextHasUnavailable ? 'partial' : 'ready',
                language: activeLanguage,
                partsSignature: computeLessonPartsSignature({ name: l.name, parts: mergedParts }, activeLanguage),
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

  // Auto-generate Smart Revisit Study Sheets 1 lesson at a time to prevent rate-limit bursts
  useEffect(() => {
    if (!isLoaded || inFlightLessonsRef.current.size > 0) return;

    const activeLang: StudySheetLanguage = state.revisitLanguage === 'en' ? 'en' : 'si';
    const pendingLessonIds = new Set(state.revisits.filter((r) => !r.done).map((r) => r.lessonId));
    const anyRevisitLessonIds = new Set(state.revisits.map((r) => r.lessonId));

    const candidates = state.lessons
      .filter((lesson) => {
        if (!lesson.done || !anyRevisitLessonIds.has(lesson.id)) return false;
        const parts = Array.isArray(lesson.parts) ? lesson.parts : [];
        if (parts.length === 0) return false;
        const hasAnySourceMaterial = parts.some(
          (p) => Boolean(p.videoLink?.trim()) || Boolean(p.title?.trim()) || Boolean(p.userContext?.trim())
        );
        if (!hasAnySourceMaterial) return false;
        const sig = computeLessonPartsSignature(lesson, activeLang);
        if (lesson.studySheet?.partsSignature === sig && lesson.studySheet?.status !== 'error') {
          return false;
        }
        if (autoAttemptedSigRef.current[lesson.id] === sig) {
          return false;
        }
        if (studySheetStatus[lesson.id]?.state === 'error' || studySheetStatus[lesson.id]?.state === 'analyzing') {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aPending = pendingLessonIds.has(a.id) ? 0 : 1;
        const bPending = pendingLessonIds.has(b.id) ? 0 : 1;
        return aPending - bPending;
      });

    if (candidates.length > 0) {
      void analyzeLessonForRevisit(candidates[0].id, {
        resumeUnanalyzed: true,
        language: activeLang,
      });
    }
  }, [isLoaded, state.lessons, state.revisits, state.revisitLanguage, studySheetStatus, analyzeLessonForRevisit]);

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

  const storeContextValue = useMemo<AppContextType>(
    () => ({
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
      addRecurringBlock,
      updateRecurringBlock,
      deleteRecurringBlock,
      setExamDate,
      revisitLanguage: state.revisitLanguage === 'en' ? 'en' : 'si',
      setRevisitLanguage,
      importState,
      studySheetStatus,
      analyzeLessonForRevisit,
      togglePartFocusFlag,
      updatePartNote,
      updateLessonNotes,
    }),
    [
      state,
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
      addRecurringBlock,
      updateRecurringBlock,
      deleteRecurringBlock,
      setExamDate,
      setRevisitLanguage,
      importState,
      studySheetStatus,
      analyzeLessonForRevisit,
      togglePartFocusFlag,
      updatePartNote,
      updateLessonNotes,
    ]
  );

  if (!isLoaded) return null;

  return (
    <AppContext.Provider value={storeContextValue}>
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
