import { describe, expect, it } from "vitest";
import { contentApi, type Fetch } from "../src/content-api.js";

const id = (n: number) => String(n).padStart(24, '0');

/** A Ghost that answers each resource with these items, page by page, and keeps the requests. */
const ghost = (resources: Record<string, any>, url = 'https://example.com') => {
  const requests: { path: string; params: Record<string, string> }[] = [];
  const fetch: Fetch = async (address) => {
    const { origin, pathname, searchParams } = new URL(address);
    const { key, ...params } = Object.fromEntries(searchParams);
    requests.push({ path: `${origin}${pathname}`, params });
    if (key !== 'key') return { ok: false, status: 401, json: async () => ({}) };
    const resource = pathname.split('/').at(-2)!;
    if (resource === 'settings') return { ok: true, status: 200, json: async () => resources };
    const [limit, page] = [Number(params.limit), Number(params.page ?? 1)];
    const after = params.filter?.match(/id:>'(\w+)'$/)?.[1];
    const items = (resources[resource] ?? []).filter((item: any) => !after || item.id > after);
    return {
      ok: true,
      status: 200,
      json: async () => ({ [resource]: items.slice((page - 1) * limit, page * limit), meta: { pagination: { next: page * limit < items.length ? page + 1 : null } } }),
    };
  };
  return { requests, fetch, api: contentApi({ url, key: 'key', fetch }) };
};

describe('contentApi', () => {
  it('lists every published post and page, a hundred at a time and without their text', async () => {
    const posts = Array.from({ length: 150 }, (_, n) => ({ id: id(n), published_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-02-01T00:00:00.000Z' }));
    const { api, requests } = ghost({ posts, pages: [{ id: id(900), published_at: null, updated_at: null }] });
    const listed = await api.listPosts();
    expect(listed).toHaveLength(151);
    expect(listed[0]).toEqual({ id: id(0), kind: 'post', publishedAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z' });
    expect(listed[150]).toEqual({ id: id(900), kind: 'page', publishedAt: '', updatedAt: '' });
    // After the last id, not page 2: that gets slower with every page.
    expect(requests.map(({ path, params }) => [path, params.page, params.filter])).toEqual([
      ['https://example.com/ghost/api/content/posts/', undefined, undefined],
      ['https://example.com/ghost/api/content/posts/', undefined, `id:>'${id(99)}'`],
      ['https://example.com/ghost/api/content/pages/', undefined, undefined],
    ]);
    expect(requests[0].params.fields).toBe('id,published_at,updated_at');
  });

  it('lists only what a filter lets through', async () => {
    const { requests, fetch } = ghost({ posts: Array.from({ length: 101 }, (_, n) => ({ id: id(n), published_at: null, updated_at: null })) });
    await contentApi({ url: 'https://example.com', key: 'key', filter: 'tag:a,tag:b', fetch }).listPosts();
    // In brackets: a comma means "or", which would let everything after the id through.
    expect(requests.map(({ params }) => params.filter)).toEqual(['(tag:a,tag:b)', `(tag:a,tag:b)+id:>'${id(99)}'`, '(tag:a,tag:b)']);
  });

  it('asks for the visibility with the text: Ghost needs it to leave out what is members-only', async () => {
    const { api, requests } = ghost({ posts: [{ id: id(1) }] });
    await api.getPosts('post', [id(1), id(2)]);
    expect(requests[0].params.filter).toBe(`id:[${id(1)},${id(2)}]`);
    expect(requests[0].params.fields.split(',')).toEqual(expect.arrayContaining(['html', 'visibility']));
    expect(requests[0].params.include).toBe('tags,authors');
    // Cut from the whole text in some versions of Ghost.
    expect(requests[0].params.fields.split(',')).not.toContain('excerpt');
  });

  it('leaves out tags and authors without a published post', async () => {
    const { api } = ghost({
      tags: [{ name: 'Used', count: { posts: 2 } }, { name: 'Unused', count: { posts: 0 } }],
      authors: [{ name: 'Writer', count: { posts: 1 } }, { name: 'Reader' }],
    });
    expect((await api.listTags()).map(tag => tag.name)).toEqual(['Used']);
    expect((await api.listAuthors()).map(author => author.name)).toEqual(['Writer']);
  });

  it('reads a site in a subdirectory', async () => {
    const { api, requests } = ghost({ settings: { url: 'https://example.com/blog/', locale: 'tr' } }, 'https://example.com/blog/');
    expect(await api.readSettings()).toEqual({ siteUrl: 'https://example.com/blog/', language: 'tr' });
    expect(requests[0].path).toBe('https://example.com/blog/ghost/api/content/settings/');
  });

  it('fails on an error, without the key in the message', async () => {
    const { fetch } = ghost({});
    const error = await contentApi({ url: 'https://example.com', key: 'wrong-key', fetch }).listTags().catch(e => e);
    expect(error.message).toBe("Ghost's Content API answered 401 for /tags/");
  });
});
