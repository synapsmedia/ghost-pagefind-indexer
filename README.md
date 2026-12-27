# @synapsmedia/ghost-pagefind-indexer

Full-text search for a [Ghost](https://ghost.org) site without a search server. It reads the site
through Ghost's Content API and builds static [Pagefind](https://pagefind.app) indexes, which
[`@synapsmedia/search`](https://github.com/synapsmedia/synapsmedia-search) searches in the
visitor's browser.

- **Only public text.** An index is a set of public files. The Content API answers as to a visitor
  who isn't signed in, so members-only text never leaves Ghost. Such posts are still found by their
  title, custom excerpt and public preview.
- **Updates only what changed.** Pagefind can't change an index, so posts are divided over several by
  publish date, and an edit rebuilds only the one it is in.
- **Bounded memory.** One index is built at a time. 1,000 posts need about 300 to 500 MB; lower the
  group size for less. More indexes mean more for visitors to download.
- **Finds posts by tag and author too.** Title matches come first. On a site with a single author,
  the name finds the author, not every post.
- **Filters by year, tag and author,** and results by date.
- **Turkish works** with or without Turkish letters typed.

## Set it up

You need Node.js 22.12 or newer, and a place to serve static files from. Ghost itself can't serve
them, so that is your own web server, a CDN or a static host.

**1. Build the indexes.** Make a custom integration in Ghost Admin (Settings → Integrations) and copy
its Content API key and API URL.

```sh
npx @synapsmedia/ghost-pagefind-indexer --url https://example.com --key <key> --out /var/www/search-index
```

Give it a folder for the indexes alone.

**2. Serve that folder.** With Ghost behind nginx, for example:

```nginx
location /search-index/ {
  alias /var/www/search-index/;
}
location = /search-index/indexes.json {
  alias /var/www/search-index/indexes.json;
  add_header Cache-Control "no-cache";
}
```

Only `indexes.json` ever changes. Every build of an index has a folder of its own, so you can cache
those for as long as you like. From another domain, the files need an `Access-Control-Allow-Origin`
header.

**3. Put the search dialog on your site,** in Settings → Code injection → Site header. It takes over
from Ghost's own search, search buttons and Cmd/Ctrl+K included:

```html
<script src="https://cdn.jsdelivr.net/npm/@synapsmedia/search@0.12/dist/loader-pagefind.js?index=/search-index/"></script>
```

How to change its look, texts and behaviour is in [its README](https://github.com/synapsmedia/synapsmedia-search#readme).

**4. Keep it up to date.** Run the same command again, for example every hour with cron. When nothing
changed it only lists the posts, and builds nothing:

```cron
0 * * * * GHOST_CONTENT_API_KEY=<key> npx --yes @synapsmedia/ghost-pagefind-indexer --url https://example.com --out /var/www/search-index
```

Replaced indexes stay for a day, because a page that is already open still asks for their files.

Add `--full` once in a while, for example every week. A renamed tag or a changed `routes.yaml`
changes posts without updating them, so a normal run doesn't notice.

> **Private sites:** don't publish an index of a site that asks its visitors for a password. The
> Content API answers for such a site too, and the index is public.

## Options

| Command | Code | Default | |
|---|---|---|---|
| `--url` | `url` | | The site's address |
| `--key`, or `GHOST_CONTENT_API_KEY` | `key` | | A Content API key |
| `--out` | the first argument of `updateDirectory` | | The folder for the indexes |
| `--filter` | `filter` | all of them | The posts and pages to index, as a [Ghost filter](https://docs.ghost.org/content-api/filtering), e.g. `tag:-hash-no-search` to leave out those with the internal tag `#no-search` |
| `--hide-tag`, `--hide-author` | `hidden: { tag: [], author: [] }` | none | Slugs of tags and authors to keep out of the results and the filters. Their posts stay, unless `filter` leaves them out |
| `--group-size` | `groupSize` | 1000 | Posts and pages per index |
| `--full` | `full` | off | Builds every index again, changed or not |
| | `keepReplacedMs` | a day | How long `updateDirectory` keeps a replaced index |
| | `maxFragments` | 200 | Files the results of one index are spread over |
| | `timeoutMs` | 10 minutes | For building one index |
| | `fetch` | the global one | Reaches Ghost another way, such as over a private network |

## From code

`updateDirectory` does what the command does:

```js
import { updateDirectory } from '@synapsmedia/ghost-pagefind-indexer';

await updateDirectory('public/search-index', { url: 'https://example.com', key: '…' });
```

`updateIndexes` stores nothing itself, for when the files go somewhere else, such as a storage bucket.
It hands over the files of each new index as soon as it is built, and waits until you have stored them
before it builds the next:

```js
import { updateIndexes } from '@synapsmedia/ghost-pagefind-indexer';

const result = await updateIndexes({
  url: 'https://example.com',
  key: '…',
  previous, // `indexes` of the last result; leave out the first time
  write: async (folder, files) => {
    for (const { path, content } of files) await upload(`search-index/${folder}/${path}`, content);
  },
});

// 1. Store result.manifest as search-index/indexes.json: visitors get the new indexes.
// 2. Keep result.indexes for the next update.
// 3. Delete the folders in result.replaced later, for example after a day.
```

If it fails halfway, `indexes.json` still names the old indexes, so search keeps working.

The package is an ES module. On these versions of Node.js, `require()` loads it too.

## Development

```sh
npm install
npm run typecheck
npm test        # builds first: the tests run the built command
```

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org): each push to
`main` with a `fix:` or `feat:` becomes a release.
