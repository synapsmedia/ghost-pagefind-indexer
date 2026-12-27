import { vi } from "vitest";
import type { Fetch } from "../src/content-api.js";

export const makePost = (n: number, overrides = {}) => ({
  id: String(n).padStart(24, '0'),
  title: `Post ${n}`,
  url: `https://example.com/post-${n}/`,
  html: `<p>Text number ${n}.</p>`,
  custom_excerpt: null as string | null,
  feature_image: null as string | null,
  visibility: 'public',
  published_at: `2026-01-01T00:00:0${n}.000Z`,
  updated_at: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

/** A Ghost with these posts, no pages, and everything on one page of the API. */
export const ghostSite = (posts: ReturnType<typeof makePost>[], tags: object[] = [], authors: object[] = []) => {
  const settings = { url: 'https://example.com/', locale: 'en' };
  /** Called for each request for posts with their text. */
  const textRequest = vi.fn();
  const fetch: Fetch = async (address) => {
    const { pathname, searchParams } = new URL(address);
    const resource = pathname.split('/').at(-2)!;
    const ids = searchParams.get('filter')?.match(/^id:\[(.*)\]$/)?.[1].split(',');
    if (ids) textRequest();
    const items = ({ posts, tags, authors } as Record<string, any[]>)[resource] ?? [];
    return { ok: true, status: 200, json: async () => ({ [resource]: resource === 'settings' ? settings : items.filter(item => !ids || ids.includes(item.id)) }) };
  };
  return { posts, settings, textRequest, fetch };
};
