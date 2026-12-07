export interface Subject {
  id: string;
  name: string;
  targetCount?: number;
}

export type StudySheetSourceMode = 'video' | 'captions' | 'notes' | 'unavailable';
export type StudySheetLanguage = 'si' | 'en';

export interface LessonPart {
  id: string;
  name: string;
  title?: string;
  videoLink?: string;
  videoDurationMinutes?: number;
  watched: boolean;
  pastPaper?: boolean;
  aiPoints?: string[];
  aiFocusPoints?: string[];
  aiSpecialPoints?: string[];
  aiSourceMode?: StudySheetSourceMode;
  aiUpdatedAt?: string;
  userContext?: string;
  userNote?: string;
  focusFlagged?: boolean;
}

export interface LessonStudySheet {
  overview: string;
  specialPoints: string[];
  generatedAt: string;
  status: 'ready' | 'partial' | 'error';
  language?: StudySheetLanguage;
  errorMessage?: string;
  partsSignature?: string;
}

export interface Lesson {
  id: string;
  subjectId: string;
  name: string;
  done: boolean;
  pastPaperDone?: boolean;
  confidence?: 'L' | 'M' | 'H' | null;
  completedDate: string | null;
  parts?: LessonPart[];
  studySheet?: LessonStudySheet;
  lessonNotes?: string;
}

export interface Revisit {
  id: string;
  lessonId: string;
  subjectId: string;
  date: string;
  type: string;
  done: boolean;
}

export interface HourBlock {
  id: string;
  time?: string;
  startTime?: string;
  duration?: string;
  subjectId?: string;
  category?: string;
  task: string;
  done: boolean;
}

export interface DailySubjectLog {
  id: string;
  subjectId: string;
  lessonId: string;
  partId?: string;
  studied: boolean;
  pastPaper: boolean;
  confidence?: 'L' | 'M' | 'H' | null;
  startTime?: string;
  duration?: string;
}

export interface DailyEntry {
  date: string;
  wakeTime?: string;
  sleepTime?: string;
  hours: HourBlock[];
  subjects: DailySubjectLog[];
  teachback: string;
  notes: string;
}
