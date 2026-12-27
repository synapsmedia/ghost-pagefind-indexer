import { access, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isIndexFolder, updateIndexes, type IndexState, type UpdateOptions, type UpdateResult } from "./update.js";

export interface DirectoryOptions extends Omit<UpdateOptions, 'write' | 'previous'> {
  /** How long a replaced index stays, for pages that were already open. A day by default. */
  keepReplacedMs?: number;
}

export interface DirectoryResult extends UpdateResult {
  /** Folders of replaced indexes that were deleted. */
  deleted: string[];
}

/** What the next update needs to know of this one. Nothing in it is secret: the folder is public. */
interface State {
  indexes: IndexState[];
  /** Replaced folders, and when they were. */
  replaced: Record<string, string>;
}

const STATE_FILE = '.ghost-pagefind-indexer.json';

const exists = (path: string) => access(path).then(() => true, () => false);

/** Without a readable state, everything is built again. */
const readState = async (directory: string): Promise<State> => {
  try {
    const { indexes, replaced } = JSON.parse(await readFile(join(directory, STATE_FILE), 'utf8'));
    return { indexes: indexes ?? [], replaced: replaced ?? {} };
  } catch {
    return { indexes: [], replaced: {} };
  }
};

/** In one step: a visitor never gets half a file. */
const replaceFile = async (path: string, content: string) => {
  await writeFile(`${path}.tmp`, content);
  await rename(`${path}.tmp`, path);
};

/**
 * Brings a folder of indexes in line with the site, ready to be served as it is. The first time it
 * builds everything, and after that only what changed. The folder is for the indexes alone.
 */
export const updateDirectory = async (
  directory: string,
  { keepReplacedMs = 24 * 3600_000, ...options }: DirectoryOptions,
): Promise<DirectoryResult> => {
  await mkdir(directory, { recursive: true });
  const state = await readState(directory);
  const previous: IndexState[] = [];
  for (const index of state.indexes) {
    if (await exists(join(directory, index.folder, 'pagefind-entry.json'))) previous.push(index);
  }

  const result = await updateIndexes({
    ...options,
    previous,
    write: async (folder, files) => {
      for (const { path, content } of files) {
        const target = join(directory, folder, path);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, content);
      }
    },
  });
  await replaceFile(join(directory, 'indexes.json'), JSON.stringify(result.manifest));

  // By what is in the folder, not only by the state: a run that failed halfway left its files too.
  const current = new Set(result.indexes.map(index => index.folder));
  const now = Date.now();
  const replaced: State['replaced'] = {};
  const deleted: string[] = [];
  for (const folder of await readdir(directory)) {
    if (!isIndexFolder(folder) || current.has(folder)) continue;
    const since = state.replaced[folder] ?? new Date(now).toISOString();
    if (now - Date.parse(since) >= keepReplacedMs) {
      await rm(join(directory, folder), { recursive: true });
      deleted.push(folder);
    } else {
      replaced[folder] = since;
    }
  }
  await replaceFile(join(directory, STATE_FILE), JSON.stringify({ indexes: result.indexes, replaced } satisfies State));
  return { ...result, deleted };
};
