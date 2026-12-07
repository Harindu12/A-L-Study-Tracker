import { DailyEntry, Lesson, Subject } from '../types';
import { addDays, mondayOf } from '../utils';
import { getSubjectColorById } from './colors';
import { isDailySubjectLogWatched } from './duration';
import {
  calculateDaysRemaining,
  calculateSubjectMetrics,
  calculateWeeklyTarget,
  calculateWeeksRemaining,
} from './subjectMetrics';

export const CUSTOM_WEEKLY_TARGETS_KEY = 'study_tracker_custom_weekly_targets';

export function readCustomWeeklyTargets(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const saved = localStorage.getItem(CUSTOM_WEEKLY_TARGETS_KEY);
    if (!saved) return {};
    const parsed = JSON.parse(saved);
    if (!parsed || typeof parsed !== 'object') return {};
    const cleaned: Record<string, number> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        cleaned[key] = val;
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

export interface WeeklySubjectPace {
  id: string;
  name: string;
  accentColor: string;
  watchedThisWeek: number;
  weeklyTarget: number;
  autoTarget: number;
  isOverridden: boolean;
  isOnTrack: boolean;
  totalParts: number;
  watchedParts: number;
  remainingParts: number;
  totalLessons: number;
  overallPercent: number;
}

export interface WeeklyPaceSummary {
  subjectPaces: WeeklySubjectPace[];
  weeklyWatched: number;
  totalWeeklyTarget: number;
  pacePercent: number;
  weeksRemaining: number;
  daysRemaining: number;
  daysElapsedThisWeek: number;
  isOnTrack: boolean;
}

export function computeWeeklyPaceSummary(
  subjects: Subject[],
  lessons: Lesson[],
  dailyEntries: Record<string, DailyEntry>,
  examDate: string | undefined,
  today: string,
  customTargetsOverride?: Record<string, number>
): WeeklyPaceSummary {
  const customTargets = customTargetsOverride ?? readCustomWeeklyTargets();
  const monday = mondayOf(today);
  const currentWeekDays = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const idx = currentWeekDays.indexOf(today);
  const daysElapsedThisWeek = idx >= 0 ? idx + 1 : 1;

  const daysRemaining = calculateDaysRemaining(examDate);
  const weeksRemaining = calculateWeeksRemaining(examDate);

  const subjectPaces: WeeklySubjectPace[] = subjects.map((subj) => {
    const accentColor = getSubjectColorById(subj.id, subjects);
    const metrics = calculateSubjectMetrics(subj, lessons);
    const autoTarget = calculateWeeklyTarget(
      metrics.totalPartsAdded,
      metrics.watchedPartsCount,
      weeksRemaining
    );
    const isOverridden =
      typeof customTargets[subj.id] === 'number' && customTargets[subj.id] > 0;
    const weeklyTarget = isOverridden ? customTargets[subj.id] : autoTarget;

    const watchedSet = new Set<string>();
    currentWeekDays.forEach((d) => {
      const entry = dailyEntries[d];
      if (entry && Array.isArray(entry.subjects)) {
        entry.subjects.forEach((s) => {
          if (
            s.subjectId === subj.id &&
            (!s.lessonId || lessons.some((l) => l.id === s.lessonId)) &&
            isDailySubjectLogWatched(s, lessons)
          ) {
            watchedSet.add(`${d}_${s.partId || s.id || s.lessonId}`);
          }
        });
      }
    });

    const watchedThisWeek = watchedSet.size;
    const expectedPace = weeklyTarget * (daysElapsedThisWeek / 7);

    return {
      id: subj.id,
      name: subj.name,
      accentColor,
      watchedThisWeek,
      weeklyTarget,
      autoTarget,
      isOverridden,
      isOnTrack: watchedThisWeek >= expectedPace,
      totalParts: metrics.totalPartsAdded,
      watchedParts: metrics.watchedPartsCount,
      remainingParts: metrics.partsRemaining,
      totalLessons: metrics.totalLessons,
      overallPercent: metrics.percentage,
    };
  });

  const weeklyWatched = subjectPaces.reduce((sum, s) => sum + s.watchedThisWeek, 0);
  const totalWeeklyTarget = subjectPaces.reduce((sum, s) => sum + s.weeklyTarget, 0);
  const pacePercent =
    totalWeeklyTarget > 0
      ? Math.min(100, Math.round((weeklyWatched / totalWeeklyTarget) * 100))
      : weeklyWatched > 0
      ? 100
      : 0;
  const isOnTrack = weeklyWatched >= totalWeeklyTarget * (daysElapsedThisWeek / 7);

  return {
    subjectPaces,
    weeklyWatched,
    totalWeeklyTarget,
    pacePercent,
    weeksRemaining,
    daysRemaining,
    daysElapsedThisWeek,
    isOnTrack,
  };
}
