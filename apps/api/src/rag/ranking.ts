/**
 * Hybrid ranking for course retrieval (ADR-008): reciprocal rank fusion of the
 * vector (meaning) and full-text (wording) result lists, then a relevance gate so
 * the mentor only sees passages that actually relate to the question, and a cap
 * per lesson so one lesson can't fill every slot.
 */

export interface Candidate {
  id: string;
  /** The lesson, or null for the course overview. */
  lessonId: string | null;
  /** Cosine similarity to the question, when vector search ran for this chunk. */
  similarity: number | null;
  /** 1-based rank in the vector list, or null when not in it. */
  vectorRank: number | null;
  /** 1-based rank in the full-text list, or null when not in it. */
  textRank: number | null;
  /** How many distinct question terms the chunk contains. */
  matchedTerms: number;
}

export interface RankOptions {
  topK: number;
  /** Cosine similarity that counts as relevant on its own. */
  minSimilarity: number;
  /** Distinct question terms a chunk needs when its similarity doesn't qualify it. */
  minMatchedTerms: number;
  perLesson: number;
}

/** The standard RRF constant: dampens the gap between the first few ranks. */
const RRF_K = 60;

export function isRelevant(candidate: Candidate, options: RankOptions): boolean {
  if (candidate.similarity !== null && candidate.similarity >= options.minSimilarity) return true;
  return candidate.textRank !== null && candidate.matchedTerms >= options.minMatchedTerms;
}

export function fuse(candidates: Candidate[], options: RankOptions): Candidate[] {
  const score = (c: Candidate) =>
    (c.vectorRank ? 1 / (RRF_K + c.vectorRank) : 0) + (c.textRank ? 1 / (RRF_K + c.textRank) : 0);
  const ranked = candidates
    .filter((c) => isRelevant(c, options))
    .sort(
      (a, b) =>
        score(b) - score(a) || (b.similarity ?? 0) - (a.similarity ?? 0) || (a.id < b.id ? -1 : 1),
    );
  const perLesson = new Map<string, number>();
  const out: Candidate[] = [];
  for (const candidate of ranked) {
    const key = candidate.lessonId ?? 'overview';
    const used = perLesson.get(key) ?? 0;
    if (used >= options.perLesson) continue;
    perLesson.set(key, used + 1);
    out.push(candidate);
    if (out.length >= options.topK) break;
  }
  return out;
}

/**
 * Words for the full-text query: letters and digits only (so nothing the learner
 * types can change the query syntax), without duplicates, at most 32.
 */
export function textQueryTerms(question: string): string[] {
  const words =
    question
      .toLowerCase()
      .normalize('NFKD')
      .match(/[a-z0-9]{2,}/g) ?? [];
  return [...new Set(words)].slice(0, 32);
}
