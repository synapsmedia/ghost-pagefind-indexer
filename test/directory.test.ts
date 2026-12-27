import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { updateDirectory } from "../src/directory.js";
import { ghostSite, makePost } from "./ghost.js";

let directory: string;
beforeEach(() => { directory = mkdtempSync(join(tmpdir(), 'pagefind-')); });
afterEach(() => { rmSync(directory, { recursive: true }); });

const STATE = '.ghost-pagefind-indexer.json';
const folders = () => readdirSync(directory).filter(name => !name.includes('.'));
const named = () => JSON.parse(readFileSync(join(directory, 'indexes.json'), 'utf8')).indexes.map((path: string) => path.slice(0, -1));

const site = () => {
  const { posts, fetch } = ghostSite([1, 2, 3, 4, 5].map(n => makePost(n)));
  const update = (options = {}) => updateDirectory(directory, { url: 'https://example.com', key: 'key', fetch, groupSize: 3, ...options });
  return { posts, update };
};

describe('updateDirectory', () => {
  it('writes the indexes and the manifest that names them', async () => {
    const { indexes } = await site().update();
    expect(readdirSync(directory).sort()).toEqual([STATE, ...indexes.map(index => index.folder), 'indexes.json'].sort());
    expect(named()).toEqual(indexes.map(index => index.folder).reverse());
    expect(readdirSync(join(directory, indexes[0].folder))).toEqual(expect.arrayContaining(['pagefind.js', 'fragment', 'index']));
  });

  it('builds only what changed since, and keeps the replaced index for a while', async () => {
    const { posts, update } = site();
    const first = await update();
    expect(await update()).toMatchObject({ built: 0, deleted: [] });

    posts[0].updated_at = '2026-02-01T00:00:00.000Z';
    expect(await update()).toMatchObject({ built: 1, deleted: [] });
    expect(folders()).toHaveLength(3);
    expect(named()).toHaveLength(2);
    expect(named()).not.toContain(first.indexes[0].folder);

    expect(await update()).toMatchObject({ built: 0, deleted: [] });
    expect(await update({ keepReplacedMs: 0 })).toMatchObject({ built: 0, deleted: [first.indexes[0].folder] });
    expect(folders().sort()).toEqual(named().sort());
  });

  it('builds an index again whose files are gone', async () => {
    const { update } = site();
    const { indexes } = await update();
    rmSync(join(directory, indexes[0].folder), { recursive: true });
    expect((await update()).built).toBe(1);
    expect(folders().sort()).toEqual(named().sort());
  });

  it('starts over without its state, and still cleans up the earlier indexes', async () => {
    const { update } = site();
    const first = await update();
    writeFileSync(join(directory, STATE), '{"indexes": [');
    expect(await update()).toMatchObject({ built: 2, deleted: [] });
    expect((await update({ keepReplacedMs: 0 })).deleted.sort()).toEqual(first.indexes.map(index => index.folder).sort());
  });

  it("deletes only indexes, not somebody else's files", async () => {
    const { update } = site();
    writeFileSync(join(directory, 'robots.txt'), '');
    await update();
    await update({ full: true, keepReplacedMs: 0 });
    expect(readdirSync(directory)).toContain('robots.txt');
    expect(folders()).toHaveLength(2);
  });

  it('leaves the published indexes alone when Ghost fails', async () => {
    const { posts, update } = site();
    await update();
    const before = readFileSync(join(directory, 'indexes.json'), 'utf8');
    posts[0].updated_at = '2026-02-01T00:00:00.000Z';
    const fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
    await expect(update({ fetch })).rejects.toThrow('503');
    expect(readFileSync(join(directory, 'indexes.json'), 'utf8')).toBe(before);
  });
});
