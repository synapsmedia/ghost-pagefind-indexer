import { createHash } from "node:crypto";

/**
 * How a site's posts are divided over indexes. Pagefind can't
 * change an index, only build it again, so a site's posts and pages are split by publish
 * date into groups with an index each: a change rebuilds the group it is in, and a
 * build never needs the memory of the whole site.
 */
export interface IndexablePost {
  id: string;
  kind: 'post' | 'page';
  /** Any format that sorts as text, the same for every post and every update: these are compared, not read. */
  publishedAt: string;
  updatedAt: string;
}

export interface PostGroup {
  /** The sort key of the first post the group was made with; '' for the oldest group. */
  start: string;
  posts: IndexablePost[];
}

/** Ids make it unique: an import can give thousands of posts the same second. */
const sortKey = (post: IndexablePost) => `${post.publishedAt} ${post.id}`;

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const chunk = (posts: IndexablePost[], size: number): IndexablePost[][] => {
  const chunks: IndexablePost[][] = [];
  for (let start = 0; start < posts.length; start += size) chunks.push(posts.slice(start, start + size));
  return chunks;
};

/**
 * The site's groups, oldest first. `starts` are those of the last build: keeping them
 * means a deleted old post changes one group instead of moving every later post. A
 * group that outgrew `size` is split. Without `starts`, the posts are divided evenly anew.
 */
export const planGroups = (posts: IndexablePost[], starts: string[], size: number): PostGroup[] => {
  const sorted = [...posts].sort((a, b) => compare(sortKey(a), sortKey(b)));
  const bounds = [...new Set(['', ...starts])].sort(compare);

  const members: IndexablePost[][] = bounds.map(() => []);
  let current = 0;
  for (const post of sorted) {
    while (current + 1 < bounds.length && compare(sortKey(post), bounds[current + 1]) >= 0) current += 1;
    members[current].push(post);
  }

  return members.flatMap((group, index) => chunk(group, size).map((part, partIndex) => ({
    start: partIndex === 0 ? bounds[index] : sortKey(part[0]),
    posts: part,
  })));
};

/** Changes when anything a group's index is built from does. */
export const fingerprintOf = (group: PostGroup, extra: unknown) =>
  createHash('sha1')
    .update(JSON.stringify([extra, group.posts.map(({ id, updatedAt, publishedAt }) => [id, updatedAt, publishedAt])]))
    .digest('hex');
