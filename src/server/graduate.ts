import { z } from 'zod';

const text = z.string().nullish();
const integer = (max: number) => z.coerce.number().int().min(1).max(max);

// 逐行校验：没有排课时间的课程（论文、实践等）整行跳过，不让一行异常拖垮整张课表。
const scheduleRowSchema = z.object({
  BJDM: z.string().min(1),
  BJMC: text,
  JASMC: text,
  JSJCDM: integer(20),
  JSXM: text,
  KBBZ: text,
  KCDM: text,
  KCMC: z.string().min(1),
  KSJCDM: integer(20),
  WID: text,
  XQ: integer(7),
  ZCBH: z.string().regex(/^[01]+$/),
  ZCMC: text,
});

const courseRowSchema = z.object({
  BJDM: z.string().min(1),
  BJMC: text,
  KCDM: text,
  KCMC: text,
  RKJS: text,
  SCSKRQ: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}/)
    .transform((value) => value.slice(0, 10))
    .nullish(),
  XKBZ: text,
  XQDM_DISPLAY: text,
});

type ScheduleRow = z.infer<typeof scheduleRowSchema>;
type CourseRow = z.infer<typeof courseRowSchema>;

function validRows<T>(rows: readonly unknown[], schema: z.ZodType<T>) {
  const valid: T[] = [];
  let issue: string | null = null;
  for (const row of rows) {
    const parsed = schema.safeParse(row);
    if (parsed.success) valid.push(parsed.data);
    else {
      const first = parsed.error.issues[0];
      issue ??= first ? `${first.path.join('.') || '整行'}：${first.message}` : '未知字段';
    }
  }
  return { valid, issue };
}

export function semesterCode(semester: string): string {
  const match = /^(\d{4})-(\d{4})-([123])$/.exec(semester);
  if (!match) throw new Error('学期格式无效');
  const suffix = { '1': '09', '2': '02', '3': '06' }[match[3]!]!;
  return `${match[3] === '1' ? match[1] : match[2]}${suffix}`;
}

function weekNumbers(mask: string): number[] {
  return [...mask].flatMap((value, index) => (value === '1' ? [index + 1] : []));
}

function semesterStart(
  scheduleRows: readonly ScheduleRow[],
  courseRows: readonly CourseRow[],
): string | null {
  const starts = new Set<string>();
  for (const course of courseRows) {
    if (!course.SCSKRQ) continue;
    const offsets = scheduleRows
      .filter((row) => row.BJDM === course.BJDM)
      .flatMap((row) => {
        const firstWeek = weekNumbers(row.ZCBH)[0];
        return firstWeek === undefined ? [] : [(firstWeek - 1) * 7 + row.XQ - 1];
      });
    if (offsets.length === 0) continue;
    const firstDate = new Date(`${course.SCSKRQ}T00:00:00Z`);
    if (
      !Number.isFinite(firstDate.getTime()) ||
      firstDate.toISOString().slice(0, 10) !== course.SCSKRQ
    )
      continue;
    const monday = new Date(firstDate.getTime() - Math.min(...offsets) * 86400000);
    starts.add(monday.toISOString().slice(0, 10));
  }
  return starts.size === 1 ? [...starts][0]! : null;
}

export function mapGraduateTimetable(
  semester: string,
  rawScheduleRows: readonly unknown[],
  rawCourseRows: readonly unknown[],
) {
  const { valid: scheduleRows, issue } = validRows(rawScheduleRows, scheduleRowSchema);
  if (rawScheduleRows.length > 0 && scheduleRows.length === 0)
    throw new Error(`研究生课表返回了无法识别的数据（${issue}）`);
  const courseRows = validRows(rawCourseRows, courseRowSchema).valid;
  const courses = new Map(courseRows.map((row) => [row.BJDM, row]));
  const groups = new Map<string, ScheduleRow[]>();
  for (const row of scheduleRows) {
    const key = JSON.stringify([row.BJDM, row.XQ, row.ZCBH, row.JASMC, row.JSXM]);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }

  const lessons: {
    semester: string;
    sourceId: string;
    courseCode: string;
    courseName: string;
    className: string | null;
    teacher: string | null;
    campus: string | null;
    classroom: string | null;
    weekday: number;
    startPeriod: number;
    endPeriod: number;
    periodsText: string;
    weeksText: string;
    weekNumbers: number[];
    credits: null;
    note: string | null;
  }[] = [];

  for (const rows of groups.values()) {
    rows.sort((a, b) => a.KSJCDM - b.KSJCDM);
    let run: ScheduleRow[] = [];
    const appendRun = () => {
      if (run.length === 0) return;
      const first = run[0]!;
      const last = run.at(-1)!;
      const course = courses.get(first.BJDM);
      lessons.push({
        semester,
        sourceId: first.WID || `${first.BJDM}-${first.XQ}-${first.KSJCDM}`,
        courseCode: course?.KCDM?.trim() || first.KCDM?.trim() || '',
        courseName: course?.KCMC?.trim() || first.KCMC.trim(),
        className: course?.BJMC?.trim() || first.BJMC?.trim() || null,
        teacher: course?.RKJS?.trim() || first.JSXM?.trim() || null,
        campus: course?.XQDM_DISPLAY?.trim() || null,
        classroom: first.JASMC?.trim() || null,
        weekday: first.XQ,
        startPeriod: first.KSJCDM,
        endPeriod: last.JSJCDM,
        periodsText:
          first.KSJCDM === last.JSJCDM ? `${first.KSJCDM}节` : `${first.KSJCDM}-${last.JSJCDM}节`,
        weeksText: first.ZCMC?.trim() || '周次未提供',
        weekNumbers: weekNumbers(first.ZCBH),
        credits: null,
        note: course?.XKBZ?.trim() || first.KBBZ?.trim() || null,
      });
    };
    for (const row of rows) {
      if (run.length > 0 && row.KSJCDM !== run.at(-1)!.JSJCDM + 1) {
        appendRun();
        run = [];
      }
      run.push(row);
    }
    appendRun();
  }

  return {
    lessons: lessons.map((lesson, index) => ({ ...lesson, id: index + 1 })),
    semesterStart: semesterStart(scheduleRows, courseRows),
  };
}
