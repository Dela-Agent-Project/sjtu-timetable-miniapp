import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { CampusAuthError, createCampus } from './campus';
import { createStore } from './store';
import { createTimetableMcp } from './mcp';
import { currentSemester, dateSchema, semesterSchema, type SyncState } from '../shared/timetable';
import type { MiniAppContext } from '../shared/miniapp';

async function readJson(request: IncomingMessage) {
  let body = '';
  for await (const chunk of request) {
    body += String(chunk);
    if (body.length > 8192) throw new Error('请求内容过大');
  }
  return JSON.parse(body || '{}') as unknown;
}

export async function start(context: MiniAppContext) {
  const controller = new AbortController();
  const signal = AbortSignal.any([context.signal, controller.signal]);
  const store = await createStore(context.dataDir);
  const campus = createCampus(context.dataDir);
  const metadata = z
    .object({ version: z.string() })
    .parse(JSON.parse(await readFile(join(context.pluginRoot, 'package.json'), 'utf8')));
  const mcp = createMcpHandler(() => createTimetableMcp(store, metadata.version), {
    maxRequestBodySize: 65536,
  });
  const handleMcp = toNodeHandler(mcp, { maxRequestBodySize: 65536 });
  const origin = `http://${context.listen.host}:${context.listen.port}`;
  let job: Promise<void> | null = null;
  let jobController: AbortController | null = null;
  let status: SyncState = {
    phase: 'idle',
    semester: null,
    message: null,
    error: null,
    needsLogin: false,
    storage: process.platform === 'win32' ? 'windows-encrypted' : 'memory-only',
  };

  function begin(semester: string, login: boolean) {
    if (job) throw new Error('已有同步正在进行，请完成或取消后重试');
    jobController = new AbortController();
    const jobSignal = AbortSignal.any([signal, jobController.signal]);
    status = {
      ...status,
      phase: login ? 'login' : 'sync',
      semester,
      error: null,
      needsLogin: false,
      message: login ? '正在打开登录窗口…' : '正在同步课表…',
    };
    job = campus
      .read(semester, login, jobSignal, (message) => {
        status = { ...status, message };
      })
      .then(async (term) => {
        jobSignal.throwIfAborted();
        await store.replace(term);
        status = { ...status, message: '课表已同步' };
      })
      .catch((error: unknown) => {
        status = {
          ...status,
          message: null,
          needsLogin: error instanceof CampusAuthError,
          error: jobSignal.aborted
            ? '同步已取消，原有课表保留'
            : error instanceof Error
              ? error.message
              : '同步失败，原有课表保留',
        };
        context.logger.warn('timetable.sync.failed');
      })
      .finally(() => {
        status = { ...status, phase: 'idle' };
        job = null;
        jobController = null;
      });
  }

  const json = (response: ServerResponse, value: unknown, code = 200) => {
    response.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    response.end(JSON.stringify(value));
  };
  const route = async (request: IncomingMessage, response: ServerResponse) => {
    if (request.headers.host !== new URL(origin).host)
      return json(response, { error: '请求来源无效' }, 403);
    const url = new URL(request.url ?? '/', origin);
    if (url.pathname === '/mcp/timetable') {
      if (request.headers.origin && request.headers.origin !== origin)
        return json(response, { error: '请求来源无效' }, 403);
      response.setHeader('Cache-Control', 'no-store');
      return handleMcp(request, response);
    }
    if (request.method === 'POST') {
      if (
        request.headers['x-timetable-request'] !== '1' ||
        (request.headers.origin && request.headers.origin !== origin)
      )
        return json(response, { error: '请求来源无效' }, 403);
      const input = await readJson(request);
      if (url.pathname === '/api/connect' || url.pathname === '/api/sync') {
        const { semester } = z.object({ semester: semesterSchema }).strict().parse(input);
        if (job) return json(response, { error: '已有同步正在进行' }, 409);
        begin(semester, url.pathname === '/api/connect');
        return json(response, status, 202);
      }
      if (url.pathname === '/api/cancel') {
        z.object({}).strict().parse(input);
        jobController?.abort();
        return json(response, { ok: true });
      }
      if (url.pathname === '/api/semester-start') {
        const { semester, value } = z
          .object({ semester: semesterSchema, value: dateSchema })
          .strict()
          .parse(input);
        await store.setSemesterStart(semester, value);
        return json(response, { ok: true });
      }
    }
    if (request.method !== 'GET') return json(response, { error: '不支持此请求' }, 405);
    if (url.pathname === '/api/state') {
      const semester = semesterSchema.parse(url.searchParams.get('semester') ?? currentSemester());
      return json(response, {
        term: store.term(semester),
        sync: status,
        currentSemester: currentSemester(),
      });
    }
    const asset = /^\/assets\/[a-zA-Z0-9_.-]+\.(js|css|woff2?|png|svg)$/.exec(url.pathname);
    if (url.pathname !== '/' && !asset) return json(response, { error: '未找到页面' }, 404);
    const path = join(
      context.pluginRoot,
      'miniapp/client',
      url.pathname === '/' ? 'index.html' : url.pathname.slice(1),
    );
    const content = await readFile(path);
    const types: Record<string, string> = {
      js: 'text/javascript',
      css: 'text/css',
      woff: 'font/woff',
      woff2: 'font/woff2',
      png: 'image/png',
      svg: 'image/svg+xml',
    };
    response.writeHead(200, {
      'Content-Type': asset ? types[asset[1]] : 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy':
        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'",
    });
    response.end(content);
  };
  const server = createServer((request, response) => {
    void route(request, response).catch((error: unknown) => {
      if (response.headersSent) {
        response.end();
        return;
      }
      context.logger.warn('timetable.request.failed');
      json(
        response,
        {
          error:
            error instanceof z.ZodError || error instanceof SyntaxError
              ? '请求格式或日期无效'
              : '操作未完成，请稍后重试',
        },
        400,
      );
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(context.listen.port, context.listen.host, resolve);
  });
  let disposing: Promise<void> | undefined;
  const dispose = () =>
    (disposing ??= (async () => {
      context.signal.removeEventListener('abort', onAbort);
      controller.abort();
      jobController?.abort();
      await job;
      await store.flush();
      await mcp.close();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    })());
  const onAbort = () => {
    void dispose();
  };
  context.signal.addEventListener('abort', onAbort, { once: true });
  if (context.signal.aborted) await dispose();
  return { dispose };
}
