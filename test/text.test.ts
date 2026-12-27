import { describe, expect, it } from "vitest";
import { htmlToText } from "../src/text.js";

describe('htmlToText', () => {
  it('keeps words apart at block boundaries and drops scripts', () => {
    expect(htmlToText('<h2>Title</h2><p>One<br>two</p><script>alert(1)</script><ul><li>a</li><li>b</li></ul>')).toBe('Title One two a b');
  });

  it('decodes entities and ignores Ghost card comments', () => {
    expect(htmlToText('<!--kg-card-begin: html--><p>Tom &amp; Jerry&nbsp;go</p><!--kg-card-end: html-->')).toBe('Tom & Jerry go');
  });

  it('returns an empty string for empty input', () => {
    expect(htmlToText('')).toBe('');
  });
});
