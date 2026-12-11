import { DailyEntry, HourBlock, RecurringBlock } from '../types';
import { uid } from '../utils';

export interface WeekdayOption {
  value: number; // 0 = Sun ... 6 = Sat
  short: string; // M, T, W...
  label: string; // Mon, Tue, Wed...
}

export const WEEKDAY_OPTIONS: WeekdayOption[] = [
  { value: 1, short: 'M', label: 'Mon' },
  { value: 2, short: 'T', label: 'Tue' },
  { value: 3, short: 'W', label: 'Wed' },
  { value: 4, short: 'T', label: 'Thu' },
  { value: 5, short: 'F', label: 'Fri' },
  { value: 6, short: 'S', label: 'Sat' },
  { value: 0, short: 'S', label: 'Sun' },
];

export const REPEATING_CATEGORIES = [
  'Class',
  'Tuition',
  'Study Block',
  'Revision',
  'Past Paper',
  'Notes',
] as const;

export interface ResolvedHourBlock extends HourBlock {
  /** True when projected dynamically from a RecurringBlock rule (not yet saved to dailyEntries). */
  isVirtualRecurring?: boolean;
}

/** Local-timezone safe weekday lookup (0 = Sun ... 6 = Sat) for YYYY-MM-DD strings. */
export function getWeekdayFromDateStr(dateStr: string): number {
  const d = new Date(dateStr.replace(/-/g, '/'));
  return isNaN(d.getTime()) ? new Date().getDay() : d.getDay();
}

export function doesRecurringBlockMatchDate(
  rule: RecurringBlock,
  dateStr: string
): boolean {
  if (!rule || !Array.isArray(rule.daysOfWeek) || rule.daysOfWeek.length === 0) {
    return false;
  }
  if (rule.startDate && dateStr < rule.startDate) {
    return false;
  }
  if (rule.excludedDates && rule.excludedDates.includes(dateStr)) {
    return false;
  }
  const weekday = getWeekdayFromDateStr(dateStr);
  return rule.daysOfWeek.includes(weekday);
}

/**
 * Merges concrete `dailyEntries[dateStr].hours` with any active `RecurringBlock` rules
 * matching `dateStr` that have not yet been materialized on that date.
 */
export function getMergedHourBlocksForDate(
  dateStr: string,
  dailyEntries: Record<string, DailyEntry>,
  recurringBlocks: RecurringBlock[] = []
): ResolvedHourBlock[] {
  const concreteHours: ResolvedHourBlock[] = (dailyEntries[dateStr]?.hours || []).map((h) => ({
    ...h,
    isVirtualRecurring: false,
  }));

  if (!recurringBlocks || recurringBlocks.length === 0) {
    return concreteHours;
  }

  const materializedRecurringIds = new Set<string>();
  for (const h of concreteHours) {
    if (h.recurringId) {
      materializedRecurringIds.add(h.recurringId);
    }
  }

  const virtualHours: ResolvedHourBlock[] = [];
  for (const rule of recurringBlocks) {
    if (materializedRecurringIds.has(rule.id)) continue;
    if (!doesRecurringBlockMatchDate(rule, dateStr)) continue;

    virtualHours.push({
      id: `rec_${rule.id}_${dateStr}`,
      task: rule.task,
      subjectId: rule.subjectId,
      category: rule.category || 'Class',
      startTime: rule.startTime,
      duration: rule.duration || '1 hr',
      done: false,
      recurringId: rule.id,
      isVirtualRecurring: true,
    });
  }

  return [...concreteHours, ...virtualHours];
}

export function hasRecurringBlocksForDate(
  dateStr: string,
  recurringBlocks: RecurringBlock[] = []
): boolean {
  return recurringBlocks.some((rule) => doesRecurringBlockMatchDate(rule, dateStr));
}

export function materializeRecurringBlock(
  rule: RecurringBlock,
  overrides: Partial<HourBlock> = {}
): HourBlock {
  return {
    id: uid(),
    task: rule.task,
    subjectId: rule.subjectId,
    category: rule.category || 'Class',
    startTime: rule.startTime,
    duration: rule.duration || '1 hr',
    done: false,
    recurringId: rule.id,
    ...overrides,
  };
}

export function formatWeekdaysShort(daysOfWeek: number[]): string {
  const unique = Array.from(new Set(daysOfWeek)).filter((d) => d >= 0 && d <= 6);
  if (unique.length === 0) return 'Weekly';
  if (unique.length === 7) return 'Every day';
  const ordered = WEEKDAY_OPTIONS.filter((opt) => unique.includes(opt.value));
  if (ordered.length === 1) return `Every ${ordered[0].label}`;
  return ordered.map((opt) => opt.label).join(', ');
}
