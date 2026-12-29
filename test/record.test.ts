import { describe, expect, it } from "vitest";
import type { GhostPost } from "../src/content-api.js";
import { authorRecord, MAX_TEXT_LENGTH, postRecord, tagRecord } from "../src/record.js";

const post = (overrides: Partial<GhostPost> = {}): GhostPost => ({
  id: '64b000000000000000000001',
  title: 'Hello world',
  url: 'https://example.com/hello/',
  html: '<p>The first paragraph.</p>',
  custom_excerpt: null,
  feature_image: null,
  visibility: 'public',
  published_at: '2026-01-01T00:30:00.000+03:00',
  ...overrides,
});

// A failure here means indexes the search dialog reads differently.
describe('the record format', () => {
  it('of a post, in Turkish', () => {
    expect(postRecord(post({
      title: ' Yurtdışında yaşam ',
      custom_excerpt: 'Kısa özet',
      feature_image: 'https://example.com/a.jpg',
      visibility: 'members',
      html: '<p>Açık kısım.</p>',
      tags: [{ name: 'Yazılar', slug: 'yazilar', visibility: 'public' }, { name: '#import', slug: 'hash-import', visibility: 'internal' }, { name: 'Gezi', slug: 'gezi', visibility: 'public' }],
      authors: [{ name: 'Işıl Ak', slug: 'isil' }, { name: 'Ada', slug: 'ada' }],
    }), 'post', 'tr', true)).toEqual({
      url: 'https://example.com/hello/',
      content: 'Yurtdi\u033cşi\u033cnda yaşam Ki\u033csa özet. Açi\u033ck ki\u033csi\u033cm.',
      language: 'und',
      meta: {
        title: 'Yurtdi\u033cşi\u033cnda yaşam',
        excerpt: 'Ki\u033csa özet',
        tags: 'Yazi\u033clar, Gezi',
        authors: 'Işi\u033cl Ak, Ada',
        image: 'https://example.com/a.jpg',
        date: 'zzcacgabab', // 2026-01-01, in letters
      },
      // 2025 in UTC, but the site shows 1 January 2026.
      filters: { kind: ['post'], visibility: ['members'], year: ['2026'], tag: ['Yazılar', 'Gezi'], author: ['Işıl Ak', 'Ada'] },
      sort: { date: '2025-12-31T21:30:00.000Z' },
    });
  });

  it('of a page, leaving out an excerpt that only repeats the start of the text', () => {
    expect(postRecord(post({ custom_excerpt: 'The first', tags: [], authors: [{ name: 'Ada', slug: 'ada' }], published_at: null }), 'page', 'en-GB', false)).toEqual({
      url: 'https://example.com/hello/',
      content: 'Hello world The first paragraph.',
      language: 'en-GB',
      meta: { title: 'Hello world', excerpt: 'The first' },
      filters: { kind: ['page'], visibility: ['public'] },
    });
  });

  it('of a post with a hidden tag and author: found by their names, but no filter', () => {
    const tags = [{ name: 'News', slug: 'news', visibility: 'public' }, { name: 'Old', slug: 'old', visibility: 'public' }];
    const { meta, filters } = postRecord(post({ tags, authors: [{ name: 'Ada', slug: 'ada' }] }), 'post', 'en', true, { tag: ['old'], author: ['ada'] });
    expect(meta).toMatchObject({ tags: 'News, Old', authors: 'Ada' });
    expect(filters).toEqual({ kind: ['post'], visibility: ['public'], year: ['2026'], tag: ['News'] });
  });

  it('of a very long post, not cut in the middle of an emoji', () => {
    const { content } = postRecord(post({ title: 'Long', html: `<p>${'a'.repeat(MAX_TEXT_LENGTH - 1)}😀 the rest</p>` }), 'post', 'en', false);
    expect(content.slice(-2)).toBe('aa');
  });

  it('of a tag and an author', () => {
    expect(tagRecord({ name: 'News', slug: 'news', url: 'https://e.com/tag/news/', description: 'All of it', feature_image: null }, 'en')).toEqual({
      url: 'https://e.com/tag/news/', content: 'News All of it.', language: 'en', meta: { title: 'News', excerpt: 'All of it' }, filters: { kind: ['tag'], visibility: ['public'] },
    });
    expect(authorRecord({ name: 'Ada', slug: 'ada', url: 'https://e.com/author/ada/', bio: null, profile_image: 'https://e.com/a.jpg' }, 'en')).toEqual({
      url: 'https://e.com/author/ada/', content: 'Ada', language: 'en', meta: { title: 'Ada', image: 'https://e.com/a.jpg' }, filters: { kind: ['author'], visibility: ['public'] },
    });
  });
});
