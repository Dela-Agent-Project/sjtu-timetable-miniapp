import { spawn } from 'node:child_process';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

const cookieSchema = z.object({
  name: z.string().max(256),
  value: z.string().max(8192),
  domain: z
    .string()
    .refine((value) => ['i.sjtu.edu.cn', 'yjs.sjtu.edu.cn'].includes(value.replace(/^\./, ''))),
  path: z.string().max(2048),
  expires: z.number(),
  httpOnly: z.boolean(),
  secure: z.boolean(),
  sameSite: z.enum(['Strict', 'Lax', 'None']),
});
export const sessionSchema = z.object({
  cookies: z.array(cookieSchema).max(100),
  origins: z.tuple([]),
});
export type SavedSession = z.infer<typeof sessionSchema>;

export function serviceSession(state: { cookies: unknown[] }): SavedSession {
  return {
    cookies: state.cookies.flatMap((cookie) => {
      const parsed = cookieSchema.safeParse(cookie);
      return parsed.success ? [parsed.data] : [];
    }),
    origins: [],
  };
}

export async function readSession(
  dataDir: string,
  signal: AbortSignal,
): Promise<SavedSession | null> {
  if (process.platform !== 'win32') return null;
  let encrypted: string;
  try {
    encrypted = await readFile(join(dataDir, 'session.dpapi'), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new Error('无法读取本机登录会话，请重新登录');
  }
  if (encrypted.length > 32000) throw new Error('本机登录会话格式异常，请重新登录');
  return sessionSchema.parse(JSON.parse(await protectWindows(encrypted, 'Unprotect', signal)));
}

export async function writeSession(dataDir: string, value: SavedSession, signal: AbortSignal) {
  if (process.platform !== 'win32') return;
  const encrypted = await protectWindows(
    JSON.stringify(sessionSchema.parse(value)),
    'Protect',
    signal,
  );
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const temporary = join(dataDir, 'session.dpapi.tmp');
  await writeFile(temporary, encrypted, { encoding: 'utf8', mode: 0o600 });
  await rename(temporary, join(dataDir, 'session.dpapi'));
}

// Secrets travel over stdin, never command-line arguments or log messages.
export function protectWindows(
  input: string,
  action: 'Protect' | 'Unprotect',
  signal?: AbortSignal,
): Promise<string> {
  if (process.platform !== 'win32') throw new Error('系统加密仅适用于 Windows');
  const script = [
    '$ErrorActionPreference = "Stop"',
    '[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)',
    '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)',
    'Add-Type -AssemblyName System.Security',
    '$inputText = [Console]::In.ReadToEnd()',
    action === 'Protect'
      ? '$bytes = [Text.Encoding]::UTF8.GetBytes($inputText)'
      : '$bytes = [Convert]::FromBase64String($inputText)',
    '$entropy = [Text.Encoding]::UTF8.GetBytes("sjtu-timetable-miniapp-v1")',
    `$result = [Security.Cryptography.ProtectedData]::${action}($bytes, $entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)`,
    action === 'Protect'
      ? '[Console]::Out.Write([Convert]::ToBase64String($result))'
      : '[Console]::Out.Write([Text.Encoding]::UTF8.GetString($result))',
  ].join('; ');
  return new Promise((resolve, reject) => {
    const child = spawn(
      join(
        process.env.SystemRoot ?? 'C:\\Windows',
        'System32/WindowsPowerShell/v1.0/powershell.exe',
      ),
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], signal, timeout: 10000 },
    );
    let result = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      result += chunk;
      if (result.length > 32000) child.kill();
    });
    child.stderr.resume();
    child.stdin.on('error', () => reject(new Error('无法使用 Windows 系统加密')));
    child.on('error', () => reject(new Error('无法使用 Windows 系统加密')));
    child.on('close', (code) => {
      if (code === 0 && result) resolve(result);
      else reject(new Error('无法读取或保存加密凭据，请使用原来的 Windows 账户'));
    });
    child.stdin.end(input, 'utf8');
  });
}
