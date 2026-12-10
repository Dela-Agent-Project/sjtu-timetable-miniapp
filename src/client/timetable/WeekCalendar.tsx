import { CalendarDays, MapPin } from 'lucide-react';
import type { TimetableLesson } from '../../shared/timetable';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import {
  blockHeights,
  eventStyle,
  formatMinuteOfDay,
  layoutDayColumns,
  minuteOfDay,
  minutesToRem,
  periodBoundary,
  timelineEnd,
  timelineStart,
  type DayColumnLayout,
} from './timetable-format';
import { calendarColorStyle, colorFor } from '../ui/lib/calendar-colors';
import { addDays, dateKey, dayMilliseconds, startOfDay, weekDays } from '../ui/lib/dates';
import { cn } from '../ui/lib/cn';
import { useNow } from '../ui/hooks/use-now';

// 当前时间线与「今天」高亮的刷新间隔：now 仅在渲染时取值，需定期重渲染保持新鲜。
const NOW_REFRESH_INTERVAL_MS = 60_000;

export type CalendarItemDetail = { lesson: TimetableLesson; date: Date | null };

export function WeekCalendar({
  lessons,
  weekStart,
  onOpen,
}: {
  lessons: readonly TimetableLesson[];
  weekStart: Date | null;
  onOpen: (detail: CalendarItemDetail) => void;
}) {
  const timestamp = useNow(NOW_REFRESH_INTERVAL_MS);
  const endOfTimeline = Math.max(
    timelineEnd,
    ...lessons.map((lesson) => Math.ceil(periodBoundary(lesson.endPeriod, 'end') / 60) * 60),
  );
  const timelineHeight = `${minutesToRem(endOfTimeline - timelineStart)}rem`;
  const now = new Date(timestamp);
  const currentDayIndex = weekStart
    ? Math.floor((startOfDay(now).getTime() - weekStart.getTime()) / dayMilliseconds)
    : -1;
  const showNow =
    currentDayIndex >= 0 &&
    currentDayIndex < 7 &&
    minuteOfDay(now) >= timelineStart &&
    minuteOfDay(now) <= endOfTimeline;
  const hours = Array.from(
    { length: endOfTimeline / 60 - timelineStart / 60 + 1 },
    (_, index) => timelineStart / 60 + index,
  );

  if (lessons.length === 0)
    return (
      <div className="grid min-h-0 flex-1 place-items-center p-6">
        <div className="flex flex-col items-center text-center">
          <CalendarDays className="mb-3 size-8 text-ink-3" />
          <p className="text-base font-medium">本周没有排课</p>
          <p className="mt-1 text-sm text-ink-3">可切换教学周，或同步最新课表。</p>
        </div>
      </div>
    );

  return (
    <div className="@container min-h-0 flex-1 overflow-auto">
      {/* 按内容区宽度切换，给七列课程留出阅读空间，也适配 MiniMax 侧栏。 */}
      <div className="hidden min-w-240 @min-[960px]:block">
        <div className="sticky top-0 z-drawer grid grid-cols-[3.625rem_repeat(7,minmax(6.875rem,1fr))] border-b border-line bg-surface/95 backdrop-blur">
          <div className="sticky left-0 bg-surface" />
          {weekDays.map((day, index) => {
            const date = weekStart ? addDays(weekStart, index) : null;
            const today = date ? dateKey(date) === dateKey(now) : false;
            return (
              <div
                className={cn('border-l px-2 py-2.5 text-center', today && 'bg-inset')}
                key={day}
              >
                <span className="text-xs text-ink-3">{day}</span>
                {date ? (
                  <strong
                    className={cn(
                      'mx-auto mt-0.5 grid size-7 place-items-center rounded-full text-sm font-semibold',
                      today && 'bg-ink text-surface',
                    )}
                  >
                    {date.getDate()}
                  </strong>
                ) : null}
              </div>
            );
          })}
        </div>
        <div
          className="relative grid grid-cols-[3.625rem_repeat(7,minmax(6.875rem,1fr))]"
          style={{ height: timelineHeight }}
        >
          <div className="sticky left-0 z-20 bg-surface">
            {hours.map((hour) => (
              <span
                className={cn(
                  'absolute right-2 text-xs tabular-nums text-ink-3',
                  hour * 60 > timelineStart && '-translate-y-1/2',
                )}
                key={hour}
                style={{ top: `${minutesToRem(hour * 60 - timelineStart)}rem` }}
              >
                {hour}:00
              </span>
            ))}
          </div>
          <div className="pointer-events-none absolute inset-y-0 left-[3.625rem] right-0">
            {hours.map((hour) => (
              <div
                className="absolute inset-x-0 border-t"
                key={hour}
                style={{ top: `${minutesToRem(hour * 60 - timelineStart)}rem` }}
              />
            ))}
          </div>
          {weekDays.map((day, index) => {
            const date = weekStart ? addDays(weekStart, index) : null;
            const dailyLessons = lessons.filter((lesson) => lesson.weekday === index + 1);
            const layout = layoutDayColumns(
              dailyLessons.map((lesson) => ({
                id: `lesson-${lesson.id}`,
                start: periodBoundary(lesson.startPeriod, 'start'),
                end: periodBoundary(lesson.endPeriod, 'end'),
              })),
            );
            return (
              <div
                className={cn('relative border-l', currentDayIndex === index && 'bg-inset/50')}
                key={day}
              >
                {dailyLessons.map((lesson) => (
                  <LessonBlock
                    date={date}
                    key={lesson.id}
                    layout={layout.get(`lesson-${lesson.id}`)!}
                    lesson={lesson}
                    onOpen={onOpen}
                  />
                ))}
                {showNow && currentDayIndex === index ? (
                  <div
                    className="pointer-events-none absolute inset-x-0 z-20 border-t-[1.5px] border-danger"
                    style={{ top: `${minutesToRem(minuteOfDay(now) - timelineStart)}rem` }}
                  >
                    <span className="absolute -left-1 -top-1 size-2 rounded-full bg-danger" />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
      <div className="hidden gap-5 p-4 @max-[960px]:grid">
        {weekDays.map((day, index) => {
          const date = weekStart ? addDays(weekStart, index) : null;
          const dailyLessons = lessons.filter((lesson) => lesson.weekday === index + 1);
          if (!dailyLessons.length) return null;
          return (
            <section className="grid gap-2" key={day}>
              <h2 className="flex items-baseline gap-2 text-sm font-semibold">
                <span>{day}</span>
                {date ? (
                  <span className="text-xs font-normal text-ink-3">
                    {date.getMonth() + 1}月{date.getDate()}日
                  </span>
                ) : null}
              </h2>
              {[...dailyLessons]
                .sort((a, b) => a.startPeriod - b.startPeriod)
                .map((lesson) => (
                  <MobileLesson date={date} key={lesson.id} lesson={lesson} onOpen={onOpen} />
                ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function LessonBlock({
  date,
  layout,
  lesson,
  onOpen,
}: {
  date: Date | null;
  layout: DayColumnLayout;
  lesson: TimetableLesson;
  onOpen: (detail: CalendarItemDetail) => void;
}) {
  const start = periodBoundary(lesson.startPeriod, 'start');
  const end = periodBoundary(lesson.endPeriod, 'end');
  const open = () => onOpen({ lesson, date });
  // 单节课只显示名称；空间足够时逐行显示教室、节次与教师，避免文字被裁半。
  const height = minutesToRem(end - start);
  const showMeta = height >= blockHeights.twoRows;
  const showPeriods = height >= blockHeights.threeRows;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="absolute z-10 flex cursor-pointer flex-col items-start justify-start overflow-hidden rounded-card border-l-2 border-current/20 px-2 py-1.5 text-left outline-none transition-shadow hover:shadow-hairline focus-visible:ring-3 focus-visible:ring-accent-tint"
          onClick={open}
          style={{
            ...calendarColorStyle(colorFor(lesson.courseCode || lesson.courseName)),
            ...eventStyle(start, end),
            left: `calc(${layout.left}% + 0.125rem)`,
            width: `calc(${layout.width}% - 0.25rem)`,
          }}
        >
          <strong
            className={cn(
              'w-full shrink-0 break-words text-sm font-semibold leading-4',
              height >= 5 ? 'line-clamp-2' : 'line-clamp-1',
            )}
          >
            {lesson.courseName}
          </strong>
          {showMeta && (
            <span className="mt-0.5 block w-full shrink-0 truncate text-xs leading-4 opacity-90">
              {lesson.classroom || '地点未定'}
            </span>
          )}
          {showPeriods && (
            <span className="block w-full shrink-0 truncate text-xs leading-4 opacity-70">
              第 {lesson.startPeriod}
              {lesson.endPeriod !== lesson.startPeriod ? `–${lesson.endPeriod}` : ''} 节
            </span>
          )}
          {height >= 6.5 && lesson.teacher ? (
            <span className="mt-0.5 block w-full shrink-0 truncate text-xs leading-4 opacity-70">
              {lesson.teacher}
            </span>
          ) : null}
        </button>
      </TooltipTrigger>
      <TooltipContent className="grid gap-0.5 px-3 py-2 text-left font-normal">
        <strong className="font-semibold">{lesson.courseName}</strong>
        {lesson.teacher ? <span>教师：{lesson.teacher}</span> : null}
        <span>教室：{lesson.classroom || '地点未定'}</span>
        <span>周次：{lesson.weeksText}</span>
      </TooltipContent>
    </Tooltip>
  );
}

function MobileLesson({
  date,
  lesson,
  onOpen,
}: {
  date: Date | null;
  lesson: TimetableLesson;
  onOpen: (detail: CalendarItemDetail) => void;
}) {
  const start = periodBoundary(lesson.startPeriod, 'start');
  const end = periodBoundary(lesson.endPeriod, 'end');
  const open = () => onOpen({ lesson, date });
  return (
    <button
      type="button"
      aria-label={`${lesson.courseName}，${formatMinuteOfDay(start)}–${formatMinuteOfDay(end)}，${lesson.classroom || '地点未定'}`}
      className="grid cursor-pointer grid-cols-[4.5rem_1fr] overflow-hidden rounded-card p-3 text-left outline-none transition-shadow hover:shadow-hairline focus-visible:ring-3 focus-visible:ring-accent-tint"
      onClick={open}
      style={calendarColorStyle(colorFor(lesson.courseCode || lesson.courseName))}
    >
      <div className="border-r pr-3 text-xs leading-5 tabular-nums">
        <strong className="block text-sm font-semibold text-inherit">
          {formatMinuteOfDay(start)}
        </strong>
        <span className="block opacity-70">{formatMinuteOfDay(end)}</span>
        <span className="block whitespace-nowrap opacity-70">
          {lesson.startPeriod}–{lesson.endPeriod}节
        </span>
      </div>
      <div className="min-w-0 pl-3">
        <strong className="block break-words text-sm font-semibold leading-snug">
          {lesson.courseName}
        </strong>
        <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs leading-5 opacity-80">
          <span className="inline-flex items-center gap-1">
            <MapPin className="size-3" />
            {lesson.classroom || '地点未定'}
          </span>
          {lesson.teacher ? <span>{lesson.teacher}</span> : null}
        </span>
      </div>
    </button>
  );
}
