import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ghostSite, makePost } from "./ghost.js";

/** The built command, against a Ghost on this computer. */
const CLI = join(import.meta.dirname, '../dist/cli.js');
let server: Server;
let url: string;
let directory: string;

beforeAll(async () => {
  const { fetch } = ghostSite([makePost(1), makePost(2)]);
  server = createServer(async (request, response) => {
    const address = new URL(request.url!, url);
    const allowed = address.searchParams.get('key') === 'secret';
    response.statusCode = allowed ? 200 : 401;
    response.end(JSON.stringify(allowed ? await (await fetch(address.href, { signal: AbortSignal.timeout(1000) })).json() : {}));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  directory = mkdtempSync(join(tmpdir(), 'pagefind-'));
});
afterAll(() => {
  server.close();
  rmSync(directory, { recursive: true });
});

const run = (args: string[], env = {}) => new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
  execFile(CLI, args, { env: { PATH: process.env.PATH, ...env } }, (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, stdout, stderr }));
});

describe('ghost-pagefind-indexer', () => {
  it('builds the indexes, then has nothing to do', async () => {
    const args = ['--url', url, '--out', join(directory, 'search')];
    const first = await run([...args, '--key', 'secret']);
    expect(first).toMatchObject({ code: 0, stderr: '' });
    expect(first.stdout).toMatch(/^2 posts and pages\. Indexes: 1, 1 built\. /);
    expect(JSON.parse(readFileSync(join(directory, 'search/indexes.json'), 'utf8')).indexes).toHaveLength(1);
    expect((await run(args, { GHOST_CONTENT_API_KEY: 'secret' })).stdout).toContain('Indexes: 1, 0 built.');
  });

  it.each([
    [['--out', 'x', '--key', 'k'], '--url has to be'],
    [['--url', 'example.com', '--out', 'x', '--key', 'k'], '--url has to be'],
    [['--url', 'https://example.com', '--key', 'k'], '--out is missing'],
    [['--url', 'https://example.com', '--out', 'x'], '--key is missing'],
    [['--url', 'https://example.com', '--out', 'x', '--key', 'id:secret'], 'Admin API key'],
    [['--url', 'https://example.com', '--out', 'x', '--key', 'k', '--group-size', 'many'], '--group-size has to be'],
    [['--unknown'], '--unknown'],
  ])('explains what is wrong: %j', async (args, message) => {
    const { code, stderr } = await run(args);
    expect(code).toBe(1);
    expect(stderr).toContain(message);
    expect(stderr).toContain('See --help');
  });

  it('fails in one line, without the key', async () => {
    const wrongKey = await run(['--url', url, '--out', join(directory, 'none'), '--key', 'wrong']);
    expect(wrongKey).toEqual({ code: 1, stdout: '', stderr: "Ghost's Content API answered 401 for /settings/\n" });
    const noServer = await run(['--url', 'http://127.0.0.1:1', '--out', join(directory, 'none'), '--key', 'wrong']);
    expect(noServer.stderr).toMatch(/^fetch failed: .+\n$/);
  });
});
