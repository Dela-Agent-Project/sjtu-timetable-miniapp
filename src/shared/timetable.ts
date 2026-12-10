import { z } from 'zod';

export const semesterSchema = z
  .string()
  .regex(/^\d{4}-\d{4}-[123]$/)
  .refine((value) => {
    const [start, end] = value.split('-').map(Number);
    return start >= 2000 && start <= 2100 && end === start + 1;
  }, '学期应为相邻两个年份，如 2026-2027-1');

export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, '日期不存在');

const text = z.string().max(2000);
export const lessonSchema = z
  .object({
    id: z.number().int().positive(),
    semester: semesterSchema,
    courseCode: text,
    courseName: text.min(1),
    className: text.nullable(),
    teacher: text.nullable(),
    campus: text.nullable(),
    classroom: text.nullable(),
    weekday: z.number().int().min(1).max(7),
    startPeriod: z.number().int().min(1).max(20),
    endPeriod: z.number().int().min(1).max(20),
    periodsText: text,
    weeksText: text,
    weekNumbers: z.array(z.number().int().min(1).max(60)).max(60),
    credits: z.number().finite().nullable(),
    note: text.nullable(),
  })
  .refine((value) => value.endPeriod >= value.startPeriod, '结束节次早于开始节次');
export type TimetableLesson = z.infer<typeof lessonSchema>;

export const termSchema = z.object({
  semester: semesterSchema,
  lastSyncedAt: z.iso.datetime().nullable(),
  semesterStart: dateSchema.nullable(),
  source: z.enum(['undergraduate', 'graduate']).nullable(),
  lessons: z.array(lessonSchema).max(2000),
});
export type TimetableTerm = z.infer<typeof termSchema>;
export type TimetableState = Omit<TimetableTerm, 'lessons'>;
export type SyncState = {
  phase: 'idle' | 'login' | 'sync';
  semester: string | null;
  message: string | null;
  error: string | null;
  needsLogin: boolean;
  storage: 'windows-encrypted' | 'memory-only';
};
export type TimetableSnapshot = { term: TimetableTerm; sync: SyncState; currentSemester: string };

export const classPeriods = [
  [480, 525],
  [535, 580],
  [600, 645],
  [655, 700],
  [720, 765],
  [775, 820],
  [840, 885],
  [895, 940],
  [960, 1005],
  [1015, 1060],
  [1080, 1125],
  [1135, 1180],
  [1190, 1220],
] as const;

export function currentSemester(now = new Date()): string {
  const [year, month] = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
  })
    .format(now)
    .split('-')
    .map(Number);
  if (month >= 9) return `${year}-${year + 1}-1`;
  if (month <= 2) return `${year - 1}-${year}-1`;
  return `${year - 1}-${year}-${month <= 7 ? 2 : 3}`;
}
