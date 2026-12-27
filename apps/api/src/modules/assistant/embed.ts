/** Turns texts into vectors. Changing the model means `npm run ops -- reindex`: vectors of two models cannot be compared. */
export interface EmbeddingProvider { model: string; embed(texts: string[]): Promise<number[][]> }

const stopWords = new Set('a about an and any are as at be been but by can could did do does for from give had has have how i in into is it its me my no not of on or our out over please show so tell than that the their them there these they this to up us was we were what when where which who whom why will with would you your'.split(' '));
/** The words of a text that carry meaning, without common endings: "refunds" and "refunded" become "refund". */
export const words = (text: string) =>
  (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !stopWords.has(w)).map((w) => (w.length > 4 ? w.replace(/(ing|ies|ed|es|s)$/, '') : w));

const SIZE = 512;
/** FNV-1a. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/**
 * Runs here, costs nothing and always gives the same result. Every word and every group of three letters adds to one
 * place of the vector, so similar spelling is close together.
 * shortcut: it compares letters, not meaning, so "invoice" and "bill" are strangers. Use a trained model when the measured hit rate is not enough.
 */
export const localEmbeddings: EmbeddingProvider = {
  model: 'local-letters-1',
  embed: async (texts) => texts.map((text) => {
    const vector = new Array<number>(SIZE).fill(0);
    const add = (feature: string, weight: number) => {
      const h = hash(feature);
      vector[h % SIZE]! += h & 0x10000 ? weight : -weight;
    };
    for (const word of words(text)) {
      add(word, 2);
      const padded = `_${word}_`;
      for (let i = 0; i + 3 <= padded.length; i++) add(padded.slice(i, i + 3), 0.7);
    }
    const length = Math.hypot(...vector);
    // A text without words still needs a direction: the distance to a zero vector does not exist.
    return length ? vector.map((v) => Math.round((v / length) * 1e5) / 1e5) : vector.with(0, 1);
  }),
};
