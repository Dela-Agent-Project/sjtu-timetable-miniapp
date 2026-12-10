import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarDays, ChevronLeft, ChevronRight, LogIn, RefreshCw } from 'lucide-react';
import { errorMessage } from '../api';
import { Button } from '../ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { SemesterStartPicker } from './SemesterStartPicker';
import { TimetableConnectCard } from './TimetableConnectCard';
import { timetableClient, useTimetableState } from './use-timetable';
import { WeekCalendar, type CalendarItemDetail } from './WeekCalendar';
import { EventDetailDialog } from './EventDetailDialog';
import {
  activeInWeek,
  formatSyncTime,
  semesterLabel,
  semesterOptions,
  weekForDate,
  weekStartFor,
} from './timetable-format';
import { addDays, formatMonthDay, mondayOf } from '../ui/lib/dates';
import { cn } from '../ui/lib/cn';
import { showToast } from '../ui/toast';
import { Alert } from '../ui/alert';
import { useNow } from '../ui/hooks/use-now';

export function TimetableView() {
  const timestamp = useNow(60000);
  const queryClient = useQueryClient();
  const [requestedSemester, setRequestedSemester] = useState<string>();
  const stateQuery = useTimetableState(requestedSemester);
  const state = stateQuery.data?.term;
  const syncState = stateQuery.data?.sync;
  const lessons = state?.lessons ?? [];
  // 选中的教学周只在本学期有效：换学期后回到本周，同步或改开学日期不会把用户拉回本周。
  const [weekChoice, setWeekChoice] = useState<{ semester: string; week: number } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const busy = submitting || (syncState !== undefined && syncState.phase !== 'idle');
  const [detail, setDetail] = useState<CalendarItemDetail | null>(null);

  const currentWeek = weekForDate(state?.semesterStart ?? null, new Date(timestamp));
  const lastWeek = Math.max(18, ...lessons.flatMap((lesson) => lesson.weekNumbers));
  const weeks = Array.from({ length: lastWeek }, (_, index) => index + 1);
  const selectedWeek =
    weekChoice && weekChoice.semester === state?.semester
      ? Math.min(weekChoice.week, lastWeek)
      : currentWeek && weeks.includes(currentWeek)
        ? currentWeek
        : 1;
  const selectWeek = (week: number) => {
    if (state) setWeekChoice({ semester: state.semester, week });
  };

  const semesterWeekStart = weekStartFor(state?.semesterStart ?? null, selectedWeek);
  const visibleWeekStart = semesterWeekStart ?? mondayOf(new Date(timestamp));

  const weekLessons = lessons.filter((lesson) => activeInWeek(lesson, selectedWeek));
  const loadError = stateQuery.error;

  const reload = () => queryClient.invalidateQueries({ queryKey: ['timetable'] });

  const sync = async (login: boolean) => {
    if (!state) return;
    setSubmitting(true);
    try {
      if (login) await timetableClient.connect(state.semester);
      else await timetableClient.sync(state.semester);
      await reload();
    } catch (error) {
      showToast({ variant: 'error', title: '同步未开始', description: errorMessage(error) });
    } finally {
      setSubmitting(false);
    }
  };

  const cancel = async () => {
    try {
      await timetableClient.cancel();
      await reload();
    } catch (error) {
      showToast({ variant: 'error', title: '取消未完成', description: errorMessage(error) });
    }
  };

  if (!state) {
    return (
      <div className="grid h-full place-items-center text-sm text-ink-3">
        {stateQuery.error ? errorMessage(stateQuery.error) : '正在读取课表…'}
      </div>
    );
  }
  const semester = state.semester;

  const weekEnd = addDays(visibleWeekStart, 6);
  const headerTitle = semesterWeekStart
    ? `${formatMonthDay(visibleWeekStart)} – ${formatMonthDay(weekEnd)}`
    : `第 ${selectedWeek} 教学周`;

  const step = (direction: -1 | 1) => {
    const next = selectedWeek + direction;
    if (weeks.includes(next)) selectWeek(next);
  };

  const goToday = () => {
    const current = weekForDate(state.semesterStart, new Date());
    selectWeek(current && weeks.includes(current) ? current : (weeks[0] ?? 1));
  };

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-surface">
      <header className="border-b border-line bg-surface px-5 py-4 max-md:px-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
              <CalendarDays className="size-5 shrink-0 text-ink-3" />
              {headerTitle}
            </h1>
            <p className="mt-1 text-xs leading-5 text-ink-3">
              {semesterWeekStart ? `第 ${selectedWeek} 教学周` : '开学日期未设置'}
              {state.lastSyncedAt ? ` · 本周 ${weekLessons.length} 次课` : ' · 尚未同步'}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center rounded-control border border-line bg-surface shadow-hairline">
              <Button
                aria-label="上一周"
                className="rounded-r-none"
                disabled={selectedWeek === weeks[0]}
                onClick={() => step(-1)}
                size="icon-md"
                variant="ghost"
              >
                <ChevronLeft />
              </Button>
              <Button className="rounded-none border-x" onClick={goToday} variant="ghost">
                本周
              </Button>
              <Button
                aria-label="下一周"
                className="rounded-l-none"
                disabled={selectedWeek === lastWeek}
                onClick={() => step(1)}
                size="icon-md"
                variant="ghost"
              >
                <ChevronRight />
              </Button>
            </div>
            <Button
              aria-label="同步课表"
              disabled={busy}
              onClick={() => void sync(false)}
              title={formatSyncTime(state.lastSyncedAt)}
              variant="outline"
            >
              <RefreshCw className={cn('size-3.5', busy && 'animate-spin')} />
              {busy ? '同步中' : '同步课表'}
            </Button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Select onValueChange={setRequestedSemester} value={semester}>
            <SelectTrigger aria-label="学期">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {semesterOptions(stateQuery.data?.currentSemester ?? semester).map((option) => (
                <SelectItem key={option} value={option}>
                  {semesterLabel(option)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select onValueChange={(value) => selectWeek(Number(value))} value={String(selectedWeek)}>
            <SelectTrigger aria-label="教学周">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {weeks.map((week) => (
                <SelectItem key={week} value={String(week)}>
                  第 {week} 周
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <SemesterStartPicker
            onSaved={() => queryClient.invalidateQueries({ queryKey: ['timetable', 'state'] })}
            semester={semester}
            semesterStart={state.semesterStart}
          />
          <div className="ml-auto flex items-center gap-2">
            <span className="text-xs text-ink-3">{formatSyncTime(state.lastSyncedAt)}</span>
            <Button disabled={busy} onClick={() => void sync(true)} size="sm" variant="ghost">
              <LogIn className="size-3.5" />
              {state.lastSyncedAt ? '重新登录' : '登录'}
            </Button>
          </div>
        </div>
      </header>

      {loadError ? (
        <Alert className="mx-4 mt-3" role="alert">
          {errorMessage(loadError)}
        </Alert>
      ) : null}

      {syncState?.phase !== 'idle' && syncState ? (
        <output className="flex items-center justify-between gap-3 border-b px-4 py-2 text-sm">
          <span>{syncState.message}</span>
          <Button size="sm" variant="ghost" onClick={() => void cancel()}>
            取消同步
          </Button>
        </output>
      ) : null}
      {syncState?.error ? (
        <Alert className="mx-4 mt-3" role="alert">
          {syncState.error}
          {syncState.needsLogin ? '，请点击「登录」完成验证。' : ''}
        </Alert>
      ) : null}

      {!state.lastSyncedAt ? (
        <TimetableConnectCard busy={busy} onConnect={() => void sync(true)} />
      ) : (
        <WeekCalendar lessons={weekLessons} onOpen={setDetail} weekStart={semesterWeekStart} />
      )}

      {detail ? <EventDetailDialog detail={detail} onClose={() => setDetail(null)} /> : null}
    </div>
  );
}
