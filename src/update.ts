import { RECORD_FORMAT, type PagefindRecord } from "@synapsmedia/search/pagefind-record";
import { randomBytes } from "node:crypto";
import { buildIndexFiles, type IndexFile } from "./build.js";
import { contentApi, type ContentApi, type ContentApiOptions, POSTS_PER_REQUEST } from "./content-api.js";
import { fingerprintOf, planGroups, type IndexablePost } from "./groups.js";
import { authorRecord, postRecord, tagRecord, type Hidden } from "./record.js";

/** One of a site's indexes. Keep them, and pass them to the next updateIndexes(). */
export interface IndexState {
  /** Where its group of posts begins. */
  start: string;
  /** What it was built from. */
  fingerprint: string;
  /** Its folder: a new one for every build, so its files never change. */
  folder: string;
}

export interface UpdateOptions extends ContentApiOptions {
  /** What the last update returned. Leave out to build everything. */
  previous?: IndexState[];
  /** Divides the posts evenly again and builds every index, changed or not. */
  full?: boolean;
  /**
   * Slugs of tags and authors to keep out of the results and the filters. Their posts stay: leave
   * those out with `filter`.
   */
  hidden?: Hidden;
  /** Posts and pages per index, which decides the memory a build needs. */
  groupSize?: number;
  /** Pagefind's option: how many files the results of one index are spread over. */
  maxFragments?: number;
  /** For building one index. */
  timeoutMs?: number;
  /**
   * Stores the files of a new index, wherever you keep them. Called once per index, and the
   * next one isn't built until it resolves, so only one is in memory at a time.
   */
  write: (folder: string, files: IndexFile[]) => Promise<void>;
}

export interface UpdateResult {
  indexes: IndexState[];
  /** How many of them are new. */
  built: number;
  /** Posts and pages in all indexes. */
  posts: number;
  /** Folders of `previous` that are no longer used. Pages that are already open may still ask for them. */
  replaced: string[];
  /** The content for `indexes.json`, next to the folders: it tells the widget which to search. */
  manifest: { indexes: string[] };
}

const newFolder = () => `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
export const isIndexFolder = (name: string) => /^[0-9a-z]{8,9}-[0-9a-f]{8}$/.test(name);

/** What no route of the site's routes.yaml covers has no page: Ghost gives it this URL. */
const hasPage = (url: string) => !!url && !url.endsWith('/404/');

async function* postRecords(api: ContentApi, posts: IndexablePost[], language: string, withAuthors: boolean, hidden: Hidden): AsyncGenerator<PagefindRecord> {
  for (const kind of ['post', 'page'] as const) {
    const ids = posts.filter(post => post.kind === kind).map(post => post.id);
    // A few at a time: their HTML is dropped once they are indexed.
    for (let start = 0; start < ids.length; start += POSTS_PER_REQUEST) {
      for (const post of await api.getPosts(kind, ids.slice(start, start + POSTS_PER_REQUEST))) yield postRecord(post, kind, language, withAuthors, hidden);
    }
  }
}

async function* withPages(...sources: (Iterable<PagefindRecord> | AsyncIterable<PagefindRecord>)[]): AsyncGenerator<PagefindRecord> {
  for (const source of sources) {
    for await (const record of source) if (hasPage(record.url)) yield record;
  }
}

/**
 * Brings a site's indexes up to date. Pagefind can't change an index, so the posts are
 * divided over several and only those whose content changed are built again. Stores the new
 * ones through `write`; publishing the manifest and deleting `replaced` is up to the caller.
 */
export const updateIndexes = async ({
  url, key, filter, fetch, previous = [], full = false, hidden = { tag: [], author: [] },
  groupSize = 1000, maxFragments = 200, timeoutMs = 10 * 60_000, write,
}: UpdateOptions): Promise<UpdateResult> => {
  const api = contentApi({ url, key, filter, fetch });
  const { siteUrl, language } = await api.readSettings();
  const authors = await api.listAuthors();
  const withAuthors = authors.length > 1;
  const taxonomy = [
    ...(await api.listTags()).filter(({ slug }) => !hidden.tag.includes(slug)).map(tag => tagRecord(tag, language)),
    ...authors.filter(({ slug }) => !hidden.author.includes(slug)).map(author => authorRecord(author, language)),
  ];
  const groups = planGroups(await api.listPosts(), full ? [] : previous.map(index => index.start), groupSize);

  const indexes: IndexState[] = [];
  let built = 0;
  for (const [position, group] of groups.entries()) {
    // Tags and authors go with the newest posts, the group that is rebuilt most anyway.
    const extra = position === groups.length - 1 ? taxonomy : [];
    const fingerprint = fingerprintOf(group, [RECORD_FORMAT, maxFragments, siteUrl, language, withAuthors, hidden, extra]);
    const current = full ? undefined : previous.find(index => index.fingerprint === fingerprint);
    if (current) {
      indexes.push({ ...current, start: group.start });
      continue;
    }
    const folder = newFolder();
    await write(folder, await buildIndexFiles(withPages(postRecords(api, group.posts, language, withAuthors, hidden), extra), { maxFragments, timeoutMs }));
    indexes.push({ start: group.start, fingerprint, folder });
    built += 1;
  }

  const folders = indexes.map(index => index.folder);
  return {
    indexes,
    built,
    posts: groups.reduce((sum, group) => sum + group.posts.length, 0),
    replaced: previous.map(index => index.folder).filter(folder => !folders.includes(folder)),
    // Newest posts first.
    manifest: { indexes: [...folders].reverse().map(folder => `${folder}/`) },
  };
};
