import React, { useMemo, useState } from 'react';
import { useStore } from '../store';
import { parseLocalDate, todayStr } from '../utils';
import { StatTile } from './ui/StatTile';
import { Calendar, AlertCircle, Check, Clock, CheckCircle2 } from 'lucide-react';
import { getSubjectColorById } from '../utils/colors';
import { Revisit } from '../types';
import { useSakugaFeedback } from '../sakugaFeedback';

const MS_PER_DAY = 86_400_000;

function getDayDelta(dateStr: string, today: string): number {
  const target = parseLocalDate(dateStr).getTime();
  const base = parseLocalDate(today).getTime();
  return Math.round((target - base) / MS_PER_DAY);
}

function formatShortDate(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatRelativeLabel(deltaDays: number): string {
  if (deltaDays < 0) {
    const abs = Math.abs(deltaDays);
    return abs === 1 ? '1d overdue' : `${abs}d overdue`;
  }
  if (deltaDays === 0) return 'Due today';
  if (deltaDays === 1) return 'Tomorrow';
  return `In ${deltaDays} days`;
}

export const RevisitTab = () => {
  const { revisits, subjects, lessons, updateRevisit } = useStore();
  const { triggerCompletionVfx } = useSakugaFeedback();
  const today = todayStr();
  const [activeView, setActiveView] = useState<'pending' | 'completed'>('pending');

  const { overdue, dueToday, upcoming, completedRevisits, lessonMap, subjectMap } = useMemo(() => {
    const lMap = new Map(lessons.map((l) => [l.id, l]));
    const sMap = new Map(subjects.map((s) => [s.id, s]));

    const valid = revisits.filter((r) => lMap.has(r.lessonId));

    const pending = valid
      .filter((r) => !r.done)
      .sort((a, b) => a.date.localeCompare(b.date));

    const completed = valid
      .filter((r) => r.done)
      .sort((a, b) => b.date.localeCompare(a.date));

    return {
      overdue: pending.filter((r) => r.date < today),
      dueToday: pending.filter((r) => r.date === today),
      upcoming: pending.filter((r) => r.date > today),
      completedRevisits: completed,
      lessonMap: lMap,
      subjectMap: sMap,
    };
  }, [revisits, lessons, subjects, today]);

  const totalPendingCount = overdue.length + dueToday.length + upcoming.length;

  const renderPendingRow = (r: Revisit, bucket: 'overdue' | 'today' | 'upcoming') => {
    const subject = subjectMap.get(r.subjectId);
    const lesson = lessonMap.get(r.lessonId);
    const accentColor = getSubjectColorById(r.subjectId, subjects);
    const deltaDays = getDayDelta(r.date, today);
    const relativeLabel = formatRelativeLabel(deltaDays);

    return (
      <div
        key={r.id}
        className="px-4 sm:px-5 py-3.5 hover:bg-[#F9F7F2] transition-colors flex items-center gap-3"
      >
        {/* 44px touch target single-tap circular completion button */}
        <button
          type="button"
          onClick={(e) => {
            const isClearingAllDue = bucket !== 'upcoming' && overdue.length + dueToday.length === 1;
            updateRevisit(r.id, { done: true });
            triggerCompletionVfx({
              targetEl: e.currentTarget,
              color: accentColor,
              variant: isClearingAllDue ? 'milestone' : 'tick',
              title: isClearingAllDue ? 'All Reviews Caught Up!' : undefined,
              subtitle: isClearingAllDue ? 'Zero due reviews left today' : undefined,
            });
          }}
          aria-label={`Mark ${lesson?.name || 'revisit'} complete`}
          className="w-11 h-11 -ml-2.5 flex items-center justify-center rounded-xl hover:bg-[#EDEAE2] transition-colors cursor-pointer flex-shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#181715]"
        >
          <span
            className="w-5 h-5 rounded-full border-[1.75px] bg-[#FFFDF9] block transition-colors"
            style={{ borderColor: `${accentColor}85` }}
          />
        </button>

        <div className="flex-1 min-w-0">
          <div className="font-sans font-semibold text-sm text-[#181715] leading-snug break-words">
            {lesson?.name || 'Lesson Revisit'}
          </div>

          {/* Unboxed Metadata Line (zero pill capsules) */}
          <div className="flex items-center gap-1.5 flex-wrap mt-1 text-xs font-sans text-[#78716C] tabular-nums">
            <span
              className="inline-flex items-center gap-1.5 font-semibold"
              style={{ color: accentColor }}
            >
              <span
                className="w-2 h-2 rounded-[3px] flex-shrink-0"
                style={{ backgroundColor: accentColor }}
                aria-hidden="true"
              />
              <span>{subject?.name || 'Subject'}</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>{r.type}</span>
            <span aria-hidden="true">·</span>
            <span>{formatShortDate(r.date)}</span>
            <span aria-hidden="true">·</span>
            {bucket === 'overdue' ? (
              <span className="inline-flex items-center gap-1 text-[#DC2626] font-semibold">
                <AlertCircle size={12} aria-hidden="true" />
                <span>{relativeLabel}</span>
              </span>
            ) : bucket === 'today' ? (
              <span className="text-[#181715] font-semibold">{relativeLabel}</span>
            ) : (
              <span className="text-[#57534E] font-medium">{relativeLabel}</span>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderSectionCard = (
    title: string,
    items: Revisit[],
    bucket: 'overdue' | 'today' | 'upcoming',
    icon: React.ReactNode,
    headerTintClass: string,
    titleClass: string,
    countClass: string
  ) => {
    if (items.length === 0) return null;

    return (
      <section
        aria-label={`${title} revisits`}
        className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(24,23,21,0.03)]"
      >
        <div
          className={`px-4 sm:px-5 py-3 border-b border-[#EFECE6] flex items-center justify-between gap-2 ${headerTintClass}`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {icon}
            <h3 className={`font-sans text-xs sm:text-sm font-bold m-0 truncate ${titleClass}`}>
              {title}
            </h3>
          </div>
          <span className={`font-sans text-xs font-bold tabular-nums flex-shrink-0 ${countClass}`}>
            {items.length}
          </span>
        </div>

        <div className="divide-y divide-[#EFECE6]">
          {items.map((r) => renderPendingRow(r, bucket))}
        </div>
      </section>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
        <StatTile icon={AlertCircle} value={overdue.length} label="Overdue" />
        <StatTile icon={Calendar} value={dueToday.length} label="Due today" />
        <StatTile icon={Clock} value={upcoming.length} label="Upcoming" />
      </div>

      {/* Header & Interactive Segmented Filter Control */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-sans text-sm sm:text-base font-bold text-[#181715] m-0">
          Topics to Review
        </h2>

        <div className="inline-flex bg-[#EDEAE2] p-1 rounded-xl border border-[#E4E0D8]">
          <button
            type="button"
            className={`min-h-[36px] py-1.5 px-3 rounded-lg font-sans font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
              activeView === 'pending'
                ? 'bg-[#FFFDF9] text-[#181715] shadow-[0_1px_2px_rgba(24,23,21,0.06)]'
                : 'text-[#78716C] hover:text-[#181715]'
            }`}
            onClick={() => setActiveView('pending')}
          >
            Pending ({totalPendingCount})
          </button>
          <button
            type="button"
            className={`min-h-[36px] py-1.5 px-3 rounded-lg font-sans font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
              activeView === 'completed'
                ? 'bg-[#FFFDF9] text-[#181715] shadow-[0_1px_2px_rgba(24,23,21,0.06)]'
                : 'text-[#78716C] hover:text-[#181715]'
            }`}
            onClick={() => setActiveView('completed')}
          >
            Completed ({completedRevisits.length})
          </button>
        </div>
      </div>

      {/* Active View Body */}
      {activeView === 'pending' ? (
        totalPendingCount === 0 ? (
          <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl py-12 px-5 text-center shadow-[0_1px_2px_rgba(24,23,21,0.03)]">
            <p className="font-sans font-semibold text-sm text-[#181715] m-0">
              All caught up
            </p>
            <p className="font-sans text-xs sm:text-sm text-[#78716C] mt-1 m-0">
              No pending revisits due. Complete a lesson in Curriculum to schedule Day 3, Day 7, and Day 30 reviews.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {overdue.length === 0 && dueToday.length === 0 && upcoming.length > 0 && (
              <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl px-4 sm:px-5 py-3.5 flex items-center gap-3 shadow-[0_1px_2px_rgba(24,23,21,0.03)]">
                <CheckCircle2 size={18} className="text-[#16A34A] flex-shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="font-sans font-semibold text-sm text-[#181715]">
                    Caught up for today
                  </div>
                  <div className="font-sans text-xs text-[#78716C] mt-0.5">
                    Nothing is overdue or due today. Preview your upcoming schedule below.
                  </div>
                </div>
              </div>
            )}

            {renderSectionCard(
              'Overdue',
              overdue,
              'overdue',
              <AlertCircle size={15} className="text-[#DC2626] flex-shrink-0" aria-hidden="true" />,
              'bg-[#FEF2F2]/50',
              'text-[#991B1B]',
              'text-[#DC2626]'
            )}

            {renderSectionCard(
              'Due Today',
              dueToday,
              'today',
              <Calendar size={15} className="text-[#181715] flex-shrink-0" aria-hidden="true" />,
              'bg-[#F6F4EF]/75',
              'text-[#181715]',
              'text-[#57534E]'
            )}

            {renderSectionCard(
              'Upcoming',
              upcoming,
              'upcoming',
              <Clock size={15} className="text-[#78716C] flex-shrink-0" aria-hidden="true" />,
              'bg-[#FFFDF9]',
              'text-[#181715]',
              'text-[#78716C]'
            )}
          </div>
        )
      ) : completedRevisits.length === 0 ? (
        <div className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl py-12 px-5 text-center shadow-[0_1px_2px_rgba(24,23,21,0.03)]">
          <p className="font-sans text-xs sm:text-sm text-[#78716C] m-0">
            No completed revisits yet.
          </p>
        </div>
      ) : (
        <section
          aria-label="Completed revisits"
          className="bg-[#FFFDF9] border border-[#E4E0D8] rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(24,23,21,0.03)] divide-y divide-[#EFECE6]"
        >
          {completedRevisits.map((r) => {
            const subject = subjectMap.get(r.subjectId);
            const lesson = lessonMap.get(r.lessonId);
            const accentColor = getSubjectColorById(r.subjectId, subjects);

            return (
              <div
                key={r.id}
                className="px-4 sm:px-5 py-3.5 bg-[#F9F7F2]/60 flex items-center gap-3 opacity-80 hover:opacity-100 transition-opacity"
              >
                <button
                  type="button"
                  onClick={() => updateRevisit(r.id, { done: false })}
                  aria-label={`Mark ${lesson?.name || 'revisit'} pending`}
                  className="w-11 h-11 -ml-2.5 flex items-center justify-center rounded-xl hover:bg-[#EDEAE2] transition-colors cursor-pointer flex-shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#181715]"
                >
                  <span className="w-5 h-5 rounded-full bg-[#16A34A] border border-[#16A34A] text-[#FFFFFF] flex items-center justify-center">
                    <Check size={11} strokeWidth={3} />
                  </span>
                </button>

                <div className="flex-1 min-w-0">
                  <div className="font-sans font-semibold text-sm text-[#78716C] line-through leading-snug break-words">
                    {lesson?.name || 'Lesson Revisit'}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap mt-1 text-xs font-sans text-[#78716C] tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-[3px] flex-shrink-0 opacity-65"
                        style={{ backgroundColor: accentColor }}
                        aria-hidden="true"
                      />
                      <span>{subject?.name || 'Subject'}</span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{r.type}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatShortDate(r.date)}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
};
