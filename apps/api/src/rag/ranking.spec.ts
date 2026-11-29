import { describe, expect, it } from 'vitest';
import { fuse, textQueryTerms, type Candidate } from './ranking.js';

const options = { topK: 3, minSimilarity: 0.5, minMatchedTerms: 2, perLesson: 2 };
const c = (id: string, over: Partial<Candidate> = {}): Candidate => ({
  id,
  lessonId: id,
  similarity: null,
  vectorRank: null,
  textRank: null,
  matchedTerms: 0,
  ...over,
});

describe('fuse', () => {
  it('ranks chunks found by both searches above chunks found by one', () => {
    const out = fuse(
      [
        c('vector-only', { similarity: 0.9, vectorRank: 1 }),
        c('both', { similarity: 0.7, vectorRank: 2, textRank: 1, matchedTerms: 3 }),
        c('text-only', { textRank: 2, matchedTerms: 2 }),
      ],
      options,
    );
    expect(out.map((x) => x.id)).toEqual(['both', 'vector-only', 'text-only']);
  });

  it('drops chunks that are neither similar enough nor share enough words', () => {
    const out = fuse(
      [
        c('weak-vector', { similarity: 0.3, vectorRank: 1 }),
        c('one-word', { textRank: 1, matchedTerms: 1 }),
        c('ok', { similarity: 0.6, vectorRank: 2 }),
      ],
      options,
    );
    expect(out.map((x) => x.id)).toEqual(['ok']);
  });

  it('caps passages per lesson and in total', () => {
    const same = (id: string, rank: number) =>
      c(id, { lessonId: 'L', similarity: 0.9, vectorRank: rank });
    const out = fuse(
      [same('a', 1), same('b', 2), same('c', 3), c('d', { similarity: 0.8, vectorRank: 4 })],
      options,
    );
    expect(out.map((x) => x.id)).toEqual(['a', 'b', 'd']);
  });
});

describe('textQueryTerms', () => {
  it('keeps only letters and digits, so input cannot change the query syntax', () => {
    expect(textQueryTerms("What's a BATNA? ') | !(x & y):* <-> z")).toEqual(
      ['what', 'batna', 'x', 'y', 'z'].filter((w) => w.length > 1),
    );
  });
});
