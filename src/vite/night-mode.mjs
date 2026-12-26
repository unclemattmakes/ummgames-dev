// @ts-check
/**
 * The tag that keeps a browser's night mode off a page. Brave's Night Mode on iPhone is the Dark
 * Reader library: it repaints every colour in the page's styles and leaves pictures and canvases
 * alone, so a game's menus turn brown and olive over an unchanged scene. Dark Reader leaves a page
 * alone when its head holds this tag (read in darkreader 4.9.125, the version Brave ships).
 *
 * It has to be in the HTML as served. A tag a script adds comes after the first repaint.
 */
export const DARK_READER_LOCK = '<meta name="darkreader-lock">'

/**
 * Whether a page's HTML already holds the tag. One inside a comment does not count.
 * @param {string} html
 * @returns {boolean}
 */
export function hasDarkReaderLock(html) {
  return /<meta\b[^>]*\bname=["']?darkreader-lock\b/i.test(html.replace(/<!--[\s\S]*?-->/g, ''))
}
