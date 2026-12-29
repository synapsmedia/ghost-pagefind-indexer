import { pagefindRecord, type PagefindRecord } from "@synapsmedia/search/pagefind-record";
import type { GhostAuthor, GhostPost, GhostTag } from "./content-api.js";
import { htmlToText } from "./text.js";

/** Characters of a post's text that are indexed; more only costs memory. */
export const MAX_TEXT_LENGTH = 100_000;

/** Slugs of tags and authors to keep out of the results and the filters. */
export interface Hidden {
  tag: readonly string[];
  author: readonly string[];
}

/** Without the half of an emoji the cut may leave at the end: Pagefind refuses a record with one, and with it the whole index. */
const cut = (text: string) => text.slice(0, MAX_TEXT_LENGTH).replace(/[\uD800-\uDBFF]$/, '');

const NOTHING: Hidden = { tag: [], author: [] };
const named = (items: { name: string; slug: string }[] = [], hidden: readonly string[] = []) => items.filter(({ slug }) => !hidden.includes(slug)).map(({ name }) => name);

/**
 * A post or page as the Content API returns it, which is what a visitor who isn't signed in can
 * read. `withAuthors`: its authors' names find it. Not for a site with a single author, whose
 * name would find every post. The names of hidden tags and authors still find it, too.
 */
export const postRecord = (post: GhostPost, kind: 'post' | 'page', language: string, withAuthors: boolean, hidden = NOTHING): PagefindRecord => {
  // Internal tags (#name) are for the site's staff.
  const tags = post.tags?.filter(tag => tag.visibility === 'public');
  const authors = withAuthors ? post.authors : [];
  return pagefindRecord({
    kind,
    language,
    url: post.url,
    title: post.title,
    text: cut(htmlToText(post.html ?? '')),
    excerpt: post.custom_excerpt,
    tags: named(tags),
    authors: named(authors),
    filterBy: { tags: named(tags, hidden.tag), authors: named(authors, hidden.author) },
    image: post.feature_image,
    visibility: post.visibility,
    publishedAt: post.published_at,
  });
};

export const tagRecord = (tag: GhostTag, language: string): PagefindRecord =>
  pagefindRecord({ kind: 'tag', language, url: tag.url, title: tag.name, excerpt: tag.description, image: tag.feature_image });

export const authorRecord = (author: GhostAuthor, language: string): PagefindRecord =>
  pagefindRecord({ kind: 'author', language, url: author.url, title: author.name, excerpt: author.bio, image: author.profile_image });
