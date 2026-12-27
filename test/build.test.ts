import type { PagefindRecord } from "@synapsmedia/search/pagefind-record";
import { describe, expect, it, vi } from "vitest";

const { mockIndexes, mockCalls } = vi.hoisted(() => ({ mockIndexes: [] as any[], mockCalls: [] as string[] }));
vi.mock('pagefind', async (importOriginal) => {
  const pagefind = await importOriginal<typeof import('pagefind')>();
  return {
    createIndex: async (config: object) => {
      const created = await pagefind.createIndex(config);
      const index = created.index!;
      mockIndexes.push(index);
      return { ...created, index: { ...index, addCustomRecord: (record: any) => { mockCalls.push('add'); return index.addCustomRecord(record); } } };
    },
    close: async () => { mockCalls.push('close'); await pagefind.close(); },
  };
});

import { buildIndexFiles } from "../src/build.js";

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const makeRecord = (n: number): PagefindRecord => ({ url: `/${n}/`, content: `Text ${n}`, language: 'en', meta: { title: `${n}` }, filters: {} });
const options = { maxFragments: 10, timeoutMs: 20_000 };

/** Records that keep coming, as from a slow site. */
const slowSite = () => {
  const state = { read: 0, stopped: false };
  const records = (async function* () {
    try {
      for (;;) {
        await wait(20);
        yield makeRecord(state.read += 1);
      }
    } finally {
      state.stopped = true;
    }
  })();
  return { state, records };
};

describe('buildIndexFiles', () => {
  it('stops reading the site after a timeout', async () => {
    const { state, records } = slowSite();
    await expect(buildIndexFiles(records, { ...options, timeoutMs: 150 })).rejects.toThrow('took longer');
    await wait(60);
    const { read } = state;
    await wait(100);
    expect(state).toEqual({ read, stopped: true });
    // A record added after `close` starts Pagefind's process again, and nothing would stop it.
    expect(mockCalls.at(-1)).toBe('close');
  });

  it('drops a failed index at once while another is being built, which is not disturbed', async () => {
    const other = buildIndexFiles((async function* () {
      for (let n = 0; n < 15; n += 1) {
        await wait(20);
        yield makeRecord(n);
      }
    })(), options);
    await expect(buildIndexFiles((async function* () {
      yield makeRecord(1);
      throw new Error('Ghost is down');
    })(), options)).rejects.toThrow('Ghost is down');

    const failed = mockIndexes.at(-1);
    // Pagefind doesn't know the index any more.
    expect((await failed.getFiles()).errors).not.toEqual([]);
    expect((await other).map(file => file.path)).toContain('pagefind.js');
  });
});
