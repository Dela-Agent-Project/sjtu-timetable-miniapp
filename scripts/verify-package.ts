import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { z } from 'zod';
import type { MiniAppContext } from '../src/shared/miniapp';

const root = resolve(process.argv[2] ?? 'packages/sjtu-timetable');
const plugin = JSON.parse(await readFile(join(root, '.minimax-plugin/plugin.json'), 'utf8'));
const metadata = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
assert.equal(plugin.name, 'sjtu-timetable');
assert.equal(plugin.version, metadata.version);
assert.deepEqual(plugin.mcpServers, ['servers.mcp.json']);
assert.deepEqual(plugin.skills, ['skills/curriculum/SKILL.md']);
await readFile(join(root, plugin.skills[0]));
await readFile(join(root, plugin.icon));
assert.match(await readFile(join(root, 'LICENSE'), 'utf8'), /GNU GENERAL PUBLIC LICENSE/);
assert.match(
  await readFile(join(root, 'miniapp/node/vendor/playwright-core/package.json'), 'utf8'),
  /playwright-core/,
);
const dataDir = await mkdtemp(join(tmpdir(), 'timetable-package-test-'));
const reservation = createServer();
await new Promise<void>((resolve) => reservation.listen(0, '127.0.0.1', resolve));
const address = reservation.address();
assert.ok(address && typeof address !== 'string');
const port = address.port;
await new Promise<void>((resolve) => reservation.close(() => resolve()));
const entry = (await import(pathToFileURL(join(root, 'miniapp/node/server.mjs')).href)) as {
  start: (context: MiniAppContext) => Promise<{ dispose(): Promise<void> }>;
};
const lifecycle = await entry.start({
  pluginId: plugin.name,
  pluginRoot: root,
  dataDir,
  listen: { host: '127.0.0.1', port },
  signal: new AbortController().signal,
  logger: { info() {}, warn() {}, error() {} },
});
const origin = `http://127.0.0.1:${port}`;
const client = new Client({ name: 'package-check', version: '1.0.0' });
try {
  const response = await fetch(origin);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /交大课表/);
  for (const asset of html.matchAll(/(?:src|href)="(\/assets\/[^"#]+)"/g))
    assert.equal((await fetch(origin + asset[1])).status, 200);
  const state = await (await fetch(`${origin}/api/state?semester=2026-2027-1`)).json();
  assert.equal(state.term.lastSyncedAt, null);
  assert.equal(state.sync.phase, 'idle');
  assert.equal(
    (
      await fetch(`${origin}/api/connect`, {
        method: 'POST',
        headers: {
          Origin: 'https://evil.test',
          'Content-Type': 'application/json',
          'X-Timetable-Request': '1',
        },
        body: '{"semester":"2026-2027-1"}',
      })
    ).status,
    403,
  );
  assert.equal((await fetch(`${origin}/package.json`)).status, 404);
  const headers = { 'Content-Type': 'application/json', 'X-Timetable-Request': '1' };
  assert.equal(
    (
      await fetch(`${origin}/api/semester-start`, {
        method: 'POST',
        headers,
        body: '{"semester":"2026-2027-1","value":"2026-02-30"}',
      })
    ).status,
    400,
  );
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp/timetable', origin)));
  const tools = await client.listTools();
  assert.deepEqual(tools.tools.map((tool) => tool.name).sort(), [
    'query_schedule',
    'timetable_status',
  ]);
  assert.ok(tools.tools.every((tool) => tool.annotations?.readOnlyHint === true));
  const status = await client.callTool({
    name: 'timetable_status',
    arguments: { semester: '2026-2027-1' },
  });
  z.object({ lessonCount: z.literal(0), lastSyncedAt: z.null() }).parse(status.structuredContent);
  const query = await client.callTool({
    name: 'query_schedule',
    arguments: { semester: '2026-2027-1', startDate: '2026-09-14', endDate: '2026-09-14' },
  });
  z.object({ coverage: z.object({ complete: z.literal(false) }) }).parse(query.structuredContent);
  const invalid = await client.callTool({
    name: 'query_schedule',
    arguments: { startDate: '2026-02-30', endDate: '2026-03-01' },
  });
  assert.equal(invalid.isError, true);
  await client.close();
  const started = Date.now();
  await lifecycle.dispose();
  assert.ok(Date.now() - started < 2000);
  console.log('成品验证通过：页面、资源、MCP、空缓存提示、日期校验、请求来源与资源回收');
} finally {
  await client.close();
  await lifecycle.dispose();
  assert.equal(dirname(await realpath(dataDir)), await realpath(tmpdir()));
  await rm(dataDir, { recursive: true, force: true });
}
