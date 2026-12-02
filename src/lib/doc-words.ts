/**
 * How a document's text is matched against the words of a type or a specialty (doc-read.ts).
 * Fixed on 2 Dec 2026: a CV came out as "ENT" ("ears" inside "years") and "Report · Cardiology" ("hart" inside
 * "chart", one "reported"). Now a word must start where a word starts (its longer forms still count:
 * "cardiolog" finds "cardiologia"), and it takes two clues before a paper gets a medical label.
 */

const escape = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The word at the start of a word in the (normalised) text. Short words (≤ 3) must also end there: "ent", "ecg". */
export function hasWord(hay: string, word: string) {
  const end = word.length <= 3 ? '([^a-z0-9]|$)' : '';
  return new RegExp(`(^|[^a-z0-9])${escape(word)}${end}`).test(hay);
}

/** Enough to label it: two clues between the type and the specialty, not one stray word */
export const enoughClues = (kindHits: number, specialtyHits: number) => kindHits + specialtyHits >= 2;
