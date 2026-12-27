import * as cheerio from "cheerio";

const SKIPPED_ELEMENTS = 'script, style, noscript, template, iframe, svg, form, button';
const BLOCK_ELEMENTS = 'p, div, li, h1, h2, h3, h4, h5, h6, blockquote, pre, figcaption, td, th, tr, section, article, aside, figure, dt, dd, hr';

/** Plain text of an HTML fragment, words kept apart at block boundaries, whitespace collapsed. */
export const htmlToText = (html: string): string => {
  if (!html) return '';
  const $ = cheerio.load(html, null, false);
  $(SKIPPED_ELEMENTS).remove();
  $('br').replaceWith(' ');
  $(BLOCK_ELEMENTS).each((_, element) => {
    $(element).append(' ');
  });
  return $.root().text().replace(/\s+/g, ' ').trim();
};
