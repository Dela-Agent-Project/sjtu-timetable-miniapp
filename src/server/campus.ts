import {
  chromium,
  request,
  type APIRequestContext,
  type Browser,
  type Page,
} from 'playwright-core';
import { setTimeout } from 'node:timers/promises';
import { z } from 'zod';
import { parseUndergraduate, semesterParams } from './undergraduate';
import { mapGraduateTimetable, semesterCode } from './graduate';
import { readSession, serviceSession, writeSession, type SavedSession } from './credentials';
import { semesterSchema, termSchema, type TimetableTerm } from '../shared/timetable';

const undergraduateLogin = 'https://i.sjtu.edu.cn/jaccountlogin';
const undergraduateUrl = 'https://i.sjtu.edu.cn/kbcx/xskbcx_cxXsgrkb.html?gnmkdm=N2151';
const graduateLogin =
  'https://yjs.sjtu.edu.cn/gsapp/sys/wdkbapp/*default/index.do?THEME=purple&EMAP_LANG=zh#/xskcb';
const graduateBase = 'https://yjs.sjtu.edu.cn/gsapp/sys/wdkbapp/modules/xskcb/';

export class CampusAuthError extends Error {}

export async function campusJson(
  client: APIRequestContext,
  url: string,
  form: Record<string, string>,
): Promise<unknown> {
  const target = new URL(url);
  if (
    target.protocol !== 'https:' ||
    !['i.sjtu.edu.cn', 'yjs.sjtu.edu.cn'].includes(target.hostname)
  )
    throw new Error('课表请求地址无效');
  const response = await client.post(url, {
    form,
    maxRedirects: 0,
    timeout: 30000,
    headers: {
      'X-Requested-With': 'XMLHttpRequest',
      Referer:
        target.hostname === 'i.sjtu.edu.cn'
          ? 'https://i.sjtu.edu.cn/kbcx/xskbcx_cxXsgrkbIndex.html?gnmkdm=N2151'
          : graduateLogin,
    },
  });
  try {
    const status = response.status();
    if ([301, 302, 303, 307, 308, 401, 403, 901].includes(status))
      throw new CampusAuthError('登录已失效，请登录后重新同步');
    if (!response.ok()) throw new Error(`课表服务暂时无法访问（${status}），原有课表保留`);
    const body = await response.body();
    if (body.length > 2 * 1024 * 1024) throw new Error('课表响应过大，原有课表保留');
    const content = body.toString('utf8');
    if (/^\s*</.test(content)) throw new CampusAuthError('课表接口返回登录页面，请重新登录');
    try {
      return JSON.parse(content);
    } catch {
      throw new Error('课表接口返回了无法识别的数据，原有课表保留');
    }
  } finally {
    await response.dispose();
  }
}

const graduateEnvelope = z.object({
  code: z.union([z.string(), z.number()]),
  datas: z.record(z.string(), z.unknown()).nullish(),
});
async function graduateRows(client: APIRequestContext, operation: string, semester: string) {
  const value = graduateEnvelope.parse(
    await campusJson(client, `${graduateBase}${operation}.do`, {
      XNXQDM: semesterCode(semester),
      XH: '',
      pageNumber: '1',
      pageSize: '999',
    }),
  );
  if (String(value.code) !== '0')
    throw new Error('研究生课表接口返回错误，请在官网确认课表是否可用');
  return z.object({ rows: z.array(z.unknown()) }).parse(value.datas?.[operation]).rows;
}

export async function readTimetable(
  client: APIRequestContext,
  semester: string,
  graduateAuth?: () => Promise<void>,
): Promise<TimetableTerm> {
  semesterSchema.parse(semester);
  const data = parseUndergraduate(
    semester,
    await campusJson(client, undergraduateUrl, {
      ...semesterParams(semester),
      kzlx: 'ck',
      xsdm: '',
    }),
  );
  if (data.lessons.length)
    return termSchema.parse({
      ...data,
      semester,
      source: 'undergraduate',
      lastSyncedAt: new Date().toISOString(),
    });
  const readGraduate = async () => {
    const [schedule, courses] = await Promise.all([
      graduateRows(client, 'xspkjgcx', semester),
      graduateRows(client, 'xsjxrwcx', semester),
    ]);
    return mapGraduateTimetable(semester, schedule, courses);
  };
  let graduate;
  try {
    graduate = await readGraduate();
  } catch (error) {
    if (!(error instanceof CampusAuthError) || !graduateAuth) throw error;
    await graduateAuth();
    graduate = await readGraduate();
  }
  if (!graduate.lessons.length) throw new Error('本科和研究生课表均为空，请确认学期；原有课表保留');
  return termSchema.parse({
    ...graduate,
    semester,
    source: 'graduate',
    lastSyncedAt: new Date().toISOString(),
  });
}

export function createCampus(dataDir: string) {
  let saved: SavedSession | null = null;
  let loaded = false;
  return {
    async read(
      semester: string,
      login: boolean,
      signal: AbortSignal,
      progress: (message: string) => void,
    ) {
      if (!loaded) {
        saved = await readSession(dataDir, signal).catch(() => null);
        loaded = true;
      }
      signal.throwIfAborted();
      let browser: Browser | undefined;
      let client: APIRequestContext | undefined;
      const cancel = () => {
        void browser?.close().catch(() => {});
        void client?.dispose().catch(() => {});
      };
      signal.addEventListener('abort', cancel, { once: true });
      try {
        let page: Page | undefined;
        if (login) {
          for (const channel of process.platform === 'win32'
            ? ['msedge', 'chrome']
            : ['chrome', 'msedge']) {
            signal.throwIfAborted();
            try {
              browser = await chromium.launch({ channel, headless: false, timeout: 20000 });
              break;
            } catch {
              /* Try the other installed browser without downloading anything. */
            }
          }
          if (!browser)
            throw new Error('未能启动 Edge 或 Chrome，请安装并更新其中一个浏览器后重试');
          signal.throwIfAborted();
          const context = await browser.newContext({
            ...(saved ? { storageState: saved } : {}),
            acceptDownloads: false,
          });
          client = context.request;
          page = await context.newPage();
          progress('请在独立浏览器窗口完成 jAccount 登录');
          await page.goto(undergraduateLogin, { waitUntil: 'domcontentloaded', timeout: 30000 });
          await page.waitForURL(
            (url) =>
              url.protocol === 'https:' &&
              url.hostname === 'i.sjtu.edu.cn' &&
              !url.pathname.includes('jaccountlogin'),
            { timeout: 600000, waitUntil: 'domcontentloaded' },
          );
        } else {
          if (!saved?.cookies.length) throw new CampusAuthError('请先登录教学信息服务网');
          client = await request.newContext({ storageState: saved });
        }
        signal.throwIfAborted();
        const activeClient = client;
        const graduateAuth = page
          ? async () => {
              progress('正在连接研究生平台；如出现登录页，请在浏览器完成登录');
              await page!.goto(graduateLogin, { waitUntil: 'domcontentloaded', timeout: 30000 });
              const deadline = Date.now() + 600000;
              while (Date.now() < deadline) {
                signal.throwIfAborted();
                if (page!.isClosed()) throw new Error('登录窗口已关闭，同步已取消');
                try {
                  await graduateRows(activeClient, 'xspkjgcx', semester);
                  return;
                } catch (error) {
                  if (!(error instanceof CampusAuthError)) throw error;
                }
                await setTimeout(1500, undefined, { signal });
              }
              throw new Error('等待研究生平台登录超时，请重试');
            }
          : undefined;
        progress('正在读取课程与教学周');
        const term = await readTimetable(activeClient, semester, graduateAuth);
        signal.throwIfAborted();
        const next = serviceSession(await activeClient.storageState());
        await writeSession(dataDir, next, signal);
        saved = next;
        return term;
      } catch (error) {
        if (signal.aborted) throw new Error('同步已取消，原有课表保留');
        if (error instanceof CampusAuthError) throw error;
        if (
          error instanceof Error &&
          !/playwright|browserType|page\.|apiRequest|Target .*closed|Timeout|https?:\/\//i.test(
            error.message,
          )
        )
          throw error;
        throw new Error('浏览器登录或网络请求未完成，请检查网络、登录窗口后重试；原有课表保留');
      } finally {
        signal.removeEventListener('abort', cancel);
        await client?.dispose().catch(() => {});
        await browser?.close().catch(() => {});
      }
    },
  };
}
