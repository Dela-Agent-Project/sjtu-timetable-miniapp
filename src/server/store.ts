import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import {
  currentSemester,
  dateSchema,
  semesterSchema,
  termSchema,
  type TimetableTerm,
} from '../shared/timetable';
import { lessonOccurrences } from './schedule';

const cacheSchema = z.object({ version: z.literal(1), terms: z.array(termSchema).max(100) });
export const scheduleQuerySchema = z
  .object({
    semester: semesterSchema.optional(),
    startAt: z.iso.datetime(),
    endAt: z.iso.datetime(),
  })
  .strict()
  .refine((value) => {
    const duration = Date.parse(value.endAt) - Date.parse(value.startAt);
    return duration > 0 && duration <= 366 * 86400000;
  }, '查询范围须大于零且不超过一年');

export async function createStore(dataDir: string) {
  const path = join(dataDir, 'timetable.json');
  let cache: z.infer<typeof cacheSchema>;
  try {
    cache = cacheSchema.parse(JSON.parse(await readFile(path, 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
      throw new Error('本地课表无法读取，请备份应用数据后检查 timetable.json；原文件未被覆盖');
    cache = { version: 1, terms: [] };
  }
  let pending = Promise.resolve();
  function term(semester = currentSemester()): TimetableTerm {
    return (
      cache.terms.find((item) => item.semester === semester) ?? {
        semester,
        lastSyncedAt: null,
        semesterStart: null,
        source: null,
        lessons: [],
      }
    );
  }
  function save(update: () => TimetableTerm) {
    const operation = pending.then(async () => {
      const next = termSchema.parse(update());
      const updated = cacheSchema.parse({
        version: 1,
        terms: [...cache.terms.filter((item) => item.semester !== next.semester), next],
      });
      await mkdir(dataDir, { recursive: true, mode: 0o700 });
      const temporary = join(dataDir, 'timetable.json.tmp');
      await writeFile(temporary, JSON.stringify(updated), { encoding: 'utf8', mode: 0o600 });
      await rename(temporary, path);
      cache = updated;
    });
    pending = operation.catch(() => {});
    return operation;
  }
  return {
    term,
    setSemesterStart(semester: string, value: string) {
      semesterSchema.parse(semester);
      dateSchema.parse(value);
      return save(() => ({ ...term(semester), semesterStart: value }));
    },
    replace(next: TimetableTerm) {
      if (!next.lessons.length) throw new Error('没有有效课程，原有课表保留');
      return save(() => ({
        ...next,
        semesterStart: next.semesterStart ?? term(next.semester).semesterStart,
      }));
    },
    query(input: unknown) {
      const args = scheduleQuerySchema.parse(input);
      const semester = args.semester ?? currentSemester();
      const saved = term(semester);
      const courses = lessonOccurrences(
        saved.lessons,
        saved.semesterStart,
        args.startAt,
        args.endAt,
      );
      const warnings = [...courses.warnings];
      if (!saved.lastSyncedAt) warnings.push('该学期尚未同步，请在课表页面登录并同步。');
      return {
        semester,
        timezone: 'Asia/Shanghai',
        items: courses.items.sort((a, b) => a.startAt.localeCompare(b.startAt)),
        coverage: { courseSyncedAt: saved.lastSyncedAt, complete: warnings.length === 0, warnings },
      };
    },
    flush: () => pending,
  };
}
