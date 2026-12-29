// SPDX-License-Identifier: AGPL-3.0-only
/** What Helvetica, the font that every PDF app has built in, can write. */

const WESTERN = /^[\n\x20-\x7e\xa1-\xac\xae-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/;

/** Whether the built-in font has all letters of a text. Other text is saved as a picture of it. */
export const fitsBuiltInFont = (text: string): boolean => WESTERN.test(text);
