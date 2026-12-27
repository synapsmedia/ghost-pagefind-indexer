import { describe, expect, it } from "vitest";
import type { IndexFile } from "../src/build.js";
import { updateIndexes } from "../src/update.js";
import { ghostSite, makePost } from "./ghost.js";

const site = (...content: Parameters<typeof ghostSite>) => {
  const { settings, textRequest, fetch } = ghostSite(...content);
  const written = new Map<string, IndexFile[]>();
  const source = { url: 'https://example.com', key: 'key', fetch, groupSize: 3 };
  const update = (options = {}) => updateIndexes({ ...source, write: async (folder, files) => { written.set(folder, files); }, ...options });
  const pageCount = (folder: string) =>
    JSON.parse(Buffer.from(written.get(folder)!.find(file => file.path === 'pagefind-entry.json')!.content).toString()).languages.en?.page_count;
  return { update, written, settings, textRequest, pageCount };
};

describe('updateIndexes', () => {
  it('builds an index per group, and a manifest with the newest posts first', async () => {
    const { update, written, pageCount } = site([1, 2, 3, 4, 5].map(n => makePost(n)));
    const { indexes, built, posts, replaced, manifest } = await update();
    expect({ built, posts, replaced }).toEqual({ built: 2, posts: 5, replaced: [] });
    expect(indexes.map(index => pageCount(index.folder))).toEqual([3, 2]);
    expect(manifest).toEqual({ indexes: [`${indexes[1].folder}/`, `${indexes[0].folder}/`] });
    const paths = written.get(indexes[0].folder)!.map(file => file.path);
    expect(paths).toEqual(expect.arrayContaining(['pagefind.js', 'pagefind-worker.js', 'pagefind-entry.json']));
    expect(paths.filter(path => /ui|highlight/.test(path))).toEqual([]);
  });

  it('builds again only what changed, and nothing when nothing did', async () => {
    const posts = [1, 2, 3, 4, 5].map(n => makePost(n));
    const { update, textRequest } = site(posts);
    const first = await update();
    textRequest.mockClear();
    expect(await update({ previous: first.indexes })).toEqual({ ...first, built: 0 });
    expect(textRequest).not.toHaveBeenCalled();

    posts[0].updated_at = '2026-02-01T00:00:00.000Z';
    const second = await update({ previous: first.indexes });
    expect(second).toMatchObject({ built: 1, replaced: [first.indexes[0].folder] });
    expect(second.indexes[1]).toEqual(first.indexes[1]);
  });

  it('leaves hidden tags and authors out, which means new indexes', async () => {
    const line = (slug: string) => ({ slug, name: slug, url: `https://example.com/${slug}/`, count: { posts: 1 } });
    const { update, pageCount } = site([makePost(1)], [line('news'), line('old')], [line('ada')]);
    const all = await update();
    expect(pageCount(all.indexes[0].folder)).toBe(4);
    const without = await update({ previous: all.indexes, hidden: { tag: ['old'], author: ['ada'] } });
    expect(without.built).toBe(1);
    expect(pageCount(without.indexes[0].folder)).toBe(2);
  });

  it.each(['address', 'language', 'full'])('builds everything again: %s', async (change) => {
    const { update, settings } = site([1, 2, 3, 4, 5].map(n => makePost(n)));
    const first = await update();
    if (change === 'address') settings.url = 'https://example.org/';
    if (change === 'language') settings.locale = 'tr';
    const second = await update({ previous: first.indexes, full: change === 'full' });
    expect(second.built).toBe(2);
    expect([...second.replaced].sort()).toEqual(first.indexes.map(index => index.folder).sort());
  });

  it("builds everything again when a second author's post appears: posts are found by author from then on", async () => {
    const author = (name: string) => ({ name, url: `https://example.com/author/${name}/`, bio: null as string | null, profile_image: null as string | null, count: { posts: 1 } });
    const authors = [author('ada')];
    const { update } = site([1, 2, 3, 4, 5].map(n => makePost(n)), [], authors);
    const first = await update();
    authors.push(author('ben'));
    const second = await update({ previous: first.indexes });
    expect(second.built).toBe(2);
    authors.push(author('cem'));
    // Only the newest group, which has the authors themselves.
    expect((await update({ previous: second.indexes })).built).toBe(1);
  });

  it('leaves out what has no page on the site', async () => {
    const tag = { name: 'Hidden', url: 'https://example.com/404/', description: null as string | null, feature_image: null as string | null, count: { posts: 1 } };
    const { update, pageCount } = site([makePost(1), makePost(2, { url: 'https://example.com/404/' })], [tag]);
    const { indexes } = await update();
    expect(pageCount(indexes[0].folder)).toBe(1);
  });

  it('stops at an error, and works again afterwards', async () => {
    const { update, textRequest } = site([makePost(1)]);
    textRequest.mockImplementationOnce(() => { throw new Error('Ghost is down'); });
    await expect(update()).rejects.toThrow('Ghost is down');
    await expect(update({ timeoutMs: 1 })).rejects.toThrow('took longer');
    expect((await update()).built).toBe(1);
  });
});
