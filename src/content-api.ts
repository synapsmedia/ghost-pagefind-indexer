import type { IndexablePost } from "./groups.js";

export interface GhostPost {
  id: string;
  title: string;
  url: string;
  /** What a visitor who isn't signed in can read. */
  html: string | null;
  custom_excerpt: string | null;
  feature_image: string | null;
  visibility: string;
  /** With the offset of the site's time zone: `2026-01-01T00:30:00.000+03:00`. */
  published_at: string | null;
  tags?: { name: string; slug: string; visibility: string }[];
  authors?: { name: string; slug: string }[];
}

export interface GhostTag {
  name: string;
  slug: string;
  url: string;
  description: string | null;
  feature_image: string | null;
}

export interface GhostAuthor {
  name: string;
  slug: string;
  url: string;
  bio: string | null;
  profile_image: string | null;
}

/** The part of the standard `fetch` that is used here. */
export type Fetch = (
  url: string,
  init: { signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

export interface ContentApiOptions {
  /** The site's address, e.g. `https://example.com` or `https://example.com/blog`. */
  url: string;
  /** A Content API key of the site: 26 hex characters, from an integration in Ghost Admin. */
  key: string;
  /** A Ghost filter (NQL) for the posts and pages to index, e.g. `tag:-hash-no-search`. */
  filter?: string;
  /** Replaces the global `fetch`, to reach Ghost another way than through its public address. */
  fetch?: Fetch;
}

/** The most Ghost returns per page. */
const PAGE_SIZE = 100;
/** Posts with their HTML per request, and ids per filter, which has to fit in a URL. */
export const POSTS_PER_REQUEST = 50;
const TIMEOUT_MS = 60_000;

/**
 * Only what a record is made of: Ghost may keep its answers in a cache. Without
 * `visibility`, Ghost couldn't tell which text to leave out.
 */
const POST_FIELDS = 'id,title,url,html,custom_excerpt,feature_image,visibility,published_at';

type Resource = 'posts' | 'pages' | 'tags' | 'authors' | 'settings';
type Counted<T> = T & { count?: { posts?: number } };

const withPosts = <T>(items: Counted<T>[]): T[] => items.filter(item => (item.count?.posts ?? 0) > 0);

/**
 * Reads a site through Ghost's Content API, which answers as to a visitor who isn't signed
 * in: only what is published, without members-only text.
 */
export const contentApi = ({ url, key, filter, fetch = globalThis.fetch as Fetch }: ContentApiOptions) => {
  const base = `${url.replace(/\/+$/, '')}/ghost/api/content`;

  const get = async (resource: Resource, params: Record<string, string> = {}) => {
    // The key stays out of the errors: they end up in logs.
    const response = await fetch(`${base}/${resource}/?${new URLSearchParams({ ...params, key })}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`Ghost's Content API answered ${response.status} for /${resource}/`);
    return response.json();
  };

  const browse = async <T>(resource: Resource, params: Record<string, string>): Promise<T[]> => {
    const items: T[] = [];
    for (let page = 1; ; page += 1) {
      const result = await get(resource, { limit: String(PAGE_SIZE), page: String(page), ...params });
      items.push(...result[resource]);
      if (!result.meta?.pagination?.next) return items;
    }
  };

  return {
    /** The public address, whatever address Ghost was reached at, and the publication language. */
    async readSettings(): Promise<{ siteUrl: string; language: string }> {
      const { settings } = await get('settings');
      return { siteUrl: settings.url, language: settings.locale || 'en' };
    },

    /**
     * Every published post and page to index, without its text. Continues after the last id
     * instead of asking for page 2, 3 and so on: for those, the database goes through everything
     * before them again.
     */
    async listPosts(): Promise<IndexablePost[]> {
      const posts: IndexablePost[] = [];
      for (const kind of ['post', 'page'] as const) {
        for (let after = ''; ;) {
          const conditions = [...(filter ? [`(${filter})`] : []), ...(after ? [`id:>'${after}'`] : [])];
          const result = await get(`${kind}s`, {
            fields: 'id,published_at,updated_at', order: 'id asc', limit: String(PAGE_SIZE),
            ...(conditions.length ? { filter: conditions.join('+') } : {}),
          });
          const items: { id: string; published_at: string | null; updated_at: string | null }[] = result[`${kind}s`];
          posts.push(...items.map(({ id, published_at, updated_at }) => ({ id, kind, publishedAt: published_at ?? '', updatedAt: updated_at ?? '' })));
          if (!items.length || !result.meta?.pagination?.next) break;
          after = items.at(-1)!.id;
        }
      }
      return posts;
    },

    /** The posts or pages with these ids, at most POSTS_PER_REQUEST. Those unpublished since are missing. */
    getPosts: (kind: 'post' | 'page', ids: string[]) =>
      browse<GhostPost>(`${kind}s`, { fields: POST_FIELDS, include: 'tags,authors', filter: `id:[${ids.join(',')}]` }),

    /** Public tags with at least one published post. */
    listTags: async () => withPosts(await browse<Counted<GhostTag>>('tags', { filter: 'visibility:public', include: 'count.posts' })),

    /** Authors with at least one published post. */
    listAuthors: async () => withPosts(await browse<Counted<GhostAuthor>>('authors', { include: 'count.posts' })),
  };
};

export type ContentApi = ReturnType<typeof contentApi>;
