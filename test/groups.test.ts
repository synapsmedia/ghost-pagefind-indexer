import { describe, expect, it } from "vitest";
import { fingerprintOf, type IndexablePost, planGroups } from "../src/groups.js";

describe('planGroups', () => {
  const posts = (from: number, count: number, publishedAt?: string): IndexablePost[] => Array.from({ length: count }, (_, i) => {
    const n = String(from + i).padStart(6, '0');
    return { id: n, kind: 'post', publishedAt: publishedAt ?? `2026-01-01 ${n.slice(0, 2)}:${n.slice(2, 4)}:${n.slice(4)}`, updatedAt: '2026-01-01 00:00:00' };
  });
  const ids = (group: { posts: IndexablePost[] }) => group.posts.map(p => p.id);
  const starts = (groups: { start: string }[]) => groups.map(group => group.start);

  it('divides posts by publish date, oldest first, the newest group taking the rest', () => {
    const groups = planGroups(posts(0, 25).reverse(), [], 10);
    expect(groups.map(group => group.posts.length)).toEqual([10, 10, 5]);
    expect(ids(groups[0])[0]).toBe('000000');
    expect(ids(groups[2])).toEqual(['000020', '000021', '000022', '000023', '000024']);
  });

  it('divides posts published in the same second', () => {
    const groups = planGroups(posts(0, 25, '2026-01-01 00:00:00'), [], 10);
    expect(groups.map(group => group.posts.length)).toEqual([10, 10, 5]);
    // And puts them in the same groups again.
    expect(planGroups(posts(0, 25, '2026-01-01 00:00:00'), starts(groups), 10)).toEqual(groups);
  });

  it('changes one group when an old post is deleted', () => {
    const before = planGroups(posts(0, 25), [], 10);
    const after = planGroups(posts(0, 25).filter(p => p.id !== '000003'), starts(before), 10);
    expect(after.map(group => group.posts.length)).toEqual([9, 10, 5]);
    expect(after.slice(1)).toEqual(before.slice(1));
  });

  it('starts a new group when the newest is full, and leaves the others alone', () => {
    const before = planGroups(posts(0, 20), [], 10);
    const after = planGroups(posts(0, 21), starts(before), 10);
    expect(after.map(group => group.posts.length)).toEqual([10, 10, 1]);
    expect(after.slice(0, 2)).toEqual(before);
  });

  it('splits an old group that posts were backdated into', () => {
    const before = planGroups(posts(0, 25), [], 10);
    const backdated = { ...posts(900, 1)[0], publishedAt: '2026-01-01 00:00:04' };
    const after = planGroups([...posts(0, 25), backdated], starts(before), 10);
    expect(after.map(group => group.posts.length)).toEqual([10, 1, 10, 5]);
    expect(after.slice(2)).toEqual(before.slice(1));
  });

  it('drops a group whose posts are all gone, and has none without posts', () => {
    const before = planGroups(posts(0, 25), [], 10);
    expect(planGroups(posts(10, 15), starts(before), 10).map(group => group.posts.length)).toEqual([10, 5]);
    expect(planGroups([], starts(before), 10)).toEqual([]);
  });

  it('has a fingerprint that changes with an edit, a new post, or what else the index is built from', () => {
    const [group] = planGroups(posts(0, 3), [], 10);
    const same = fingerprintOf(planGroups(posts(0, 3).reverse(), [], 10)[0], ['a']);
    expect(same).toBe(fingerprintOf(group, ['a']));
    const edited = { ...group, posts: group.posts.map((p, i) => (i ? p : { ...p, updatedAt: '2026-02-01 00:00:00' })) };
    expect(new Set([same, fingerprintOf(edited, ['a']), fingerprintOf(planGroups(posts(0, 4), [], 10)[0], ['a']), fingerprintOf(group, ['b'])]).size).toBe(4);
  });
});
