import type { PagefindRecord } from "@synapsmedia/search/pagefind-record";
import { close, createIndex, type PagefindIndex } from "pagefind";

export interface IndexFile {
  path: string;
  content: Uint8Array;
}

/** Pagefind also writes its own search dialogs, which the widget replaces: 430 KB per index. */
const UNUSED_FILE = /^pagefind-(ui|modular-ui|component-ui|highlight)\./;

/** Pagefind runs one indexer process for all builds; the last one to finish stops it, which frees its memory. */
let running = 0;

const withTimeout = async <T>(work: Promise<T>, ms: number): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Building the search index took longer than ${ms / 60_000} minutes`)), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
};

const check = (errors: string[] | undefined) => {
  if (errors?.length) throw new Error(`Pagefind: ${errors.join('; ')}`);
};

/** The files of one Pagefind index of these records. */
export const buildIndexFiles = async (
  records: AsyncIterable<PagefindRecord>,
  { maxFragments, timeoutMs }: { maxFragments: number; timeoutMs: number },
): Promise<IndexFile[]> => {
  running += 1;
  let index: PagefindIndex | undefined;
  let finished = false;

  const build = async () => {
    const created = await createIndex({ maxFragments });
    check(created.errors);
    const current = created.index!;
    index = current;
    for await (const record of records) {
      // Timed out. Stop reading the site, and leave Pagefind alone: a call now would start its process again.
      if (finished) return [];
      check((await current.addCustomRecord(record)).errors);
    }
    if (finished) return [];
    const { files, errors } = await current.getFiles();
    check(errors);
    return files.filter(({ path }) => !UNUSED_FILE.test(path));
  };

  try {
    return await withTimeout(build(), timeoutMs);
  } finally {
    finished = true;
    running -= 1;
    if (running === 0) await close();
    // The process stays for the other builds. Not waited for: after a timeout it may be busy.
    else index?.deleteIndex().catch(() => {});
  }
};
