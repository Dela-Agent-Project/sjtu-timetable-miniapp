import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { request } from 'playwright-core';
import { parseUndergraduate, parseWeekNumbers, semesterParams } from '../src/server/undergraduate';
import { mapGraduateTimetable, semesterCode } from '../src/server/graduate';
import { createStore } from '../src/server/store';
import { CampusAuthError, campusJson } from '../src/server/campus';
import { serviceSession, protectWindows } from '../src/server/credentials';
import { dateSchema, semesterSchema, type TimetableTerm } from '../src/shared/timetable';

const semester = '2026-2027-1';
const fixture = (): TimetableTerm => ({
  semester,
  semesterStart: '2026-09-14',
  lastSyncedAt: '2026-12-10T00:00:00Z',
  source: 'undergraduate',
  lessons: [
    {
      id: 1,
      semester,
      courseCode: 'TEST101',
      courseName: '测试课程',
      className: null,
      teacher: '示例教师',
      campus: '测试校区',
      classroom: '示例教室',
      weekday: 1,
      startPeriod: 1,
      endPeriod: 2,
      periodsText: '1-2节',
      weeksText: '1-16周(单)',
      weekNumbers: [1, 3, 5],
      credits: 2,
      note: null,
    },
  ],
});

test('undergraduate parsing keeps Dela week rules, dates, periods and ignores unscheduled rows', () => {
  assert.deepEqual(parseWeekNumbers('1-16周(单)'), [1, 3, 5, 7, 9, 11, 13, 15]);
  assert.deepEqual(parseWeekNumbers('2-10周(双)'), [2, 4, 6, 8, 10]);
  assert.deepEqual(semesterParams('2026-2027-2'), { xnm: '2026', xqm: '12' });
  const result = parseUndergraduate(semester, {
    kbList: [
      {
        kcmc: '测试课程',
        xqj: '1',
        jcs: '1-2',
        zcd: '1-16周(单)',
        xm: '示例教师',
        cdmc: '示例教室',
        xf: '2',
      },
      { kcmc: '未排课', xqj: '' },
    ],
    rqazcList: [{ date: '2026/9/14' }],
  });
  assert.equal(result.lessons.length, 1);
  assert.equal(result.semesterStart, '2026-09-14');
  assert.equal(result.lessons[0].endPeriod, 2);
  assert.equal(result.lessons[0].classroom, '示例教室');
  assert.throws(() => parseUndergraduate(semester, { html: 'login' }));
  assert.throws(() => semesterSchema.parse('2026-2030-1'));
  assert.throws(() => dateSchema.parse('2026-02-30'));
});

test('graduate parsing merges adjacent periods and derives the first teaching Monday', () => {
  const row = {
    BJDM: 'fixture-class',
    XQ: '1',
    ZCBH: '1100',
    KCMC: '研究生示例课程',
    JASMC: '示例教室',
    JSXM: '示例教师',
    ZCMC: '1-2周',
  };
  const parsed = mapGraduateTimetable(
    semester,
    [
      { ...row, KSJCDM: '1', JSJCDM: '1' },
      { ...row, KSJCDM: '2', JSJCDM: '2' },
      { ...row, KSJCDM: '5', JSJCDM: '5' },
      { KCMC: '论文，没有排课' },
    ],
    [{ BJDM: 'fixture-class', SCSKRQ: '2026-09-14', KCDM: 'TEST501', XQDM_DISPLAY: '示例校区' }],
  );
  assert.equal(parsed.lessons.length, 2);
  assert.equal(parsed.lessons[0].endPeriod, 2);
  assert.equal(parsed.lessons[1].startPeriod, 5);
  assert.equal(parsed.semesterStart, '2026-09-14');
  assert.deepEqual(parsed.lessons[0].weekNumbers, [1, 2]);
  assert.equal(semesterCode('2026-2027-2'), '202702');
  assert.throws(() => mapGraduateTimetable(semester, [{ unexpected: true }], []));
});

test('cache survives restart and empty sync; Shanghai queries distinguish missing data from free days', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sjtu-timetable-test-'));
  try {
    const store = await createStore(dir);
    const range = { semester, startAt: '2026-09-13T16:00:00Z', endAt: '2026-09-14T16:00:00Z' };
    assert.equal(store.query(range).coverage.complete, false);
    await store.replace(fixture());
    const result = store.query(range);
    assert.equal(result.coverage.complete, true);
    assert.equal(result.items[0].startAt, '2026-09-14T00:00:00.000Z');
    assert.equal(result.items[0].endAt, '2026-09-14T01:40:00.000Z');
    const outside = store.query({
      semester,
      startAt: '2027-04-01T00:00:00Z',
      endAt: '2027-04-02T00:00:00Z',
    });
    assert.equal(outside.items.length, 0);
    assert.equal(outside.coverage.complete, false);
    assert.match(outside.coverage.warnings.join(' '), /教学周/);
    assert.throws(() => store.replace({ ...fixture(), lessons: [] }));
    await store.setSemesterStart(semester, '2026-09-21');
    const reloaded = await createStore(dir);
    assert.equal(reloaded.term(semester).lessons.length, 1);
    assert.equal(reloaded.term(semester).semesterStart, '2026-09-21');
    assert.equal(reloaded.query(range).items.length, 0);
    assert.equal(reloaded.query(range).coverage.complete, false);
    assert.throws(() => store.query({ ...range, endAt: range.startAt }));
    assert.ok((await readFile(join(dir, 'timetable.json'), 'utf8')).includes('测试课程'));
  } finally {
    assert.equal(dirname(await realpath(dir)), await realpath(tmpdir()));
    await rm(dir, { recursive: true, force: true });
  }
});

test('campus transport never follows an API redirect; persisted session excludes SSO and local storage', async () => {
  let requests = 0;
  const server = createServer((_request, response) => {
    requests++;
    response.writeHead(302, { Location: '/unexpected' });
    response.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const client = await request.newContext();
  const original = client.post.bind(client);
  client.post = async (url, options) => {
    assert.equal(new URL(url).hostname, 'i.sjtu.edu.cn');
    assert.equal(options?.maxRedirects, 0);
    return original(`http://127.0.0.1:${address.port}`, options);
  };
  try {
    await assert.rejects(campusJson(client, 'https://i.sjtu.edu.cn/example', {}), CampusAuthError);
    assert.equal(requests, 1);
    await assert.rejects(campusJson(client, 'https://example.com/', {}), /地址/);
    const cookie = {
      name: 'fixture',
      value: 'test-only',
      path: '/',
      expires: -1,
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    };
    const stored = serviceSession({
      cookies: [
        { ...cookie, domain: 'i.sjtu.edu.cn' },
        { ...cookie, domain: 'yjs.sjtu.edu.cn' },
        { ...cookie, domain: 'jaccount.sjtu.edu.cn' },
        { ...cookie, domain: '.sjtu.edu.cn' },
        { ...cookie, domain: 'i.sjtu.edu.cn.evil.test' },
      ],
    });
    assert.equal(stored.cookies.length, 2);
    assert.deepEqual(stored.origins, []);
  } finally {
    await client.dispose();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }
});

test(
  'Windows encryption preserves Unicode without persisting plaintext',
  { skip: process.platform !== 'win32' },
  async () => {
    const input = '仅供测试的会话 test-only-cookie';
    const cipher = await protectWindows(input, 'Protect');
    assert.ok(!cipher.includes('test-only-cookie'));
    assert.equal(await protectWindows(cipher, 'Unprotect'), input);
  },
);
