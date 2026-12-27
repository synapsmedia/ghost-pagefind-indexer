#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { updateDirectory } from "./directory.js";

const HELP = `Builds Pagefind indexes of a Ghost site, or updates them.

  ghost-pagefind-indexer --url https://example.com --key <key> --out <folder>

  --url <address>        The site's address
  --key <key>            A Content API key, from an integration in Ghost Admin.
                         Or set GHOST_CONTENT_API_KEY
  --out <folder>         Where the indexes go: a folder for them alone
  --filter <filter>      Which posts and pages to index, as a Ghost filter,
                         e.g. "tag:-hash-no-search"
  --hide-tag <slug>      Keeps a tag out of the results and filters; repeatable
  --hide-author <slug>   The same for an author
  --group-size <number>  Posts and pages per index (1000). Fewer need less memory
  --full                 Builds everything again, changed or not
  --help, --version
`;

/** A mistake in the command, which the help explains. */
class UsageError extends Error {}

const readOptions = () => {
  try {
    return parseArgs({
      options: {
        url: { type: 'string' },
        key: { type: 'string' },
        out: { type: 'string' },
        filter: { type: 'string' },
        'hide-tag': { type: 'string', multiple: true, default: [] },
        'hide-author': { type: 'string', multiple: true, default: [] },
        'group-size': { type: 'string' },
        full: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    }).values;
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
};

const run = async () => {
  const options = readOptions();
  if (options.help) return HELP;
  if (options.version) return `${JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version}\n`;

  const { url, out, filter, full } = options;
  const key = options.key ?? process.env.GHOST_CONTENT_API_KEY;
  if (!url || !/^https?:\/\//.test(url) || !URL.canParse(url)) throw new UsageError('--url has to be the address of the site, with https://');
  if (!out) throw new UsageError('--out is missing');
  if (!key) throw new UsageError('--key is missing');
  if (key.includes(':')) throw new UsageError('That is an Admin API key. Use the Content API key of the same integration');
  const groupSize = options['group-size'] === undefined ? undefined : Number(options['group-size']);
  if (groupSize !== undefined && !(Number.isInteger(groupSize) && groupSize > 0)) throw new UsageError('--group-size has to be a whole number above 0');

  const started = Date.now();
  const { posts, indexes, built, deleted } = await updateDirectory(out, {
    url, key, filter, full, groupSize, hidden: { tag: options['hide-tag'], author: options['hide-author'] },
  });
  const removed = deleted.length ? `, ${deleted.length} old deleted` : '';
  return `${posts} posts and pages. Indexes: ${indexes.length}, ${built} built${removed}. ${((Date.now() - started) / 1000).toFixed(1)} s\n`;
};

try {
  process.stdout.write(await run());
} catch (error) {
  const { message, cause } = error as Error;
  // "fetch failed" says nothing without its cause.
  console.error(cause instanceof Error ? `${message}: ${cause.message}` : message);
  if (error instanceof UsageError) console.error('See --help');
  process.exitCode = 1;
}
