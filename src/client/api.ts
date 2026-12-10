import type { TimetableSnapshot } from '../shared/timetable';

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '操作未完成，请重试';
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers:
      body === undefined ? {} : { 'Content-Type': 'application/json', 'X-Timetable-Request': '1' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(30000),
  });
  const value = await response.json();
  if (!response.ok) throw new Error(typeof value.error === 'string' ? value.error : '请求未完成');
  return value as T;
}

export const timetableClient = {
  state: (semester?: string) =>
    call<TimetableSnapshot>(
      `/api/state${semester ? `?semester=${encodeURIComponent(semester)}` : ''}`,
    ),
  connect: (semester: string) => call('/api/connect', { semester }),
  sync: (semester: string) => call('/api/sync', { semester }),
  cancel: () => call('/api/cancel', {}),
  setSemesterStart: (input: { semester: string; value: string }) =>
    call('/api/semester-start', input),
};
