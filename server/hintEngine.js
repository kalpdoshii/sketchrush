import { randomInt } from 'crypto';
import { WORD_CATEGORIES } from './words.js';

const WORD_TO_CATEGORY = new Map();
for (const [cat, list] of Object.entries(WORD_CATEGORIES)) {
  for (const w of list) {
    const key = w.trim().toLowerCase();
    if (!WORD_TO_CATEGORY.has(key)) WORD_TO_CATEGORY.set(key, cat);
  }
}

export function getCategoryForWord(word) {
  if (!word) return null;
  return WORD_TO_CATEGORY.get(String(word).trim().toLowerCase()) || 'Custom Word';
}

/**
 * Computes a progressive clue without revealing more than 50% of the word.
 * stage 1: Category + word length
 * stage 2: Reveal first letter (non-space)
 * stage 3: Reveal an additional unrevealed letter
 */
export function computeNextHint(word, hintsSet, stage = 1) {
  if (!word || typeof word !== 'string') return null;
  const nonSpace = [...word].map((c, i) => (c !== ' ' ? i : -1)).filter(i => i >= 0);
  if (!nonSpace.length) return null;

  const category = getCategoryForWord(word);
  if (stage <= 1) {
    return {
      stage: 1,
      clue: `${category} • ${nonSpace.length} letters`,
      revealIndex: null,
    };
  }

  // Never reveal more than half of the letters (unless the word has <= 2 letters)
  const maxRevealed = nonSpace.length <= 2 ? 1 : Math.floor(nonSpace.length * 0.5);
  if (hintsSet.size >= maxRevealed) {
    return {
      stage,
      clue: `${category} • ${nonSpace.length} letters`,
      revealIndex: null,
    };
  }

  const unrevealed = nonSpace.filter(i => !hintsSet.has(i));
  if (!unrevealed.length) return null;

  const revealIndex = stage === 2 && !hintsSet.has(nonSpace[0])
    ? nonSpace[0]
    : unrevealed[randomInt(unrevealed.length)];

  return {
    stage,
    clue: `${category} • ${nonSpace.length} letters`,
    revealIndex,
  };
}
