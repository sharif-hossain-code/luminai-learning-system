import type { Passage } from '../retrieval.service.js';
import type { RetrievalCase } from './retrieval-dataset.js';

export interface CaseResult {
  question: string;
  expected: string;
  /** 1-based rank of the expected lesson, null if missing (or, for off-topic, passages returned). */
  rank: number | null;
  passed: boolean;
  returned: string[];
}

export interface EvaluationReport {
  /** Answerable questions whose lesson came back in the top k. */
  hitRate: number;
  /** Mean reciprocal rank of the expected lesson. */
  mrr: number;
  /** Off-topic questions that returned no passages. */
  rejectionRate: number;
  /** Share of returned passages (answerable questions) from the expected course. */
  coursePrecision: number;
  cases: CaseResult[];
}

const label = (p: Pick<Passage, 'courseSlug' | 'lessonTitle'>) =>
  `${p.courseSlug} / ${p.lessonTitle ?? 'overview'}`;

/** Runs the dataset through a search function and scores it. */
export async function evaluateRetrieval(
  dataset: RetrievalCase[],
  search: (question: string) => Promise<Passage[]>,
): Promise<EvaluationReport> {
  const cases: CaseResult[] = [];
  let hits = 0;
  let reciprocal = 0;
  let answerable = 0;
  let offTopic = 0;
  let rejected = 0;
  let returnedTotal = 0;
  let returnedRightCourse = 0;
  for (const item of dataset) {
    const passages = await search(item.question);
    const returned = passages.map(label);
    if (!item.expect) {
      offTopic += 1;
      if (!passages.length) rejected += 1;
      cases.push({
        question: item.question,
        expected: '(nothing)',
        rank: null,
        passed: !passages.length,
        returned,
      });
      continue;
    }
    answerable += 1;
    const expected = `${item.expect.course} / ${item.expect.lesson}`;
    const index = returned.indexOf(expected);
    returnedTotal += passages.length;
    returnedRightCourse += passages.filter((p) => p.courseSlug === item.expect!.course).length;
    if (index >= 0) {
      hits += 1;
      reciprocal += 1 / (index + 1);
    }
    cases.push({
      question: item.question,
      expected,
      rank: index >= 0 ? index + 1 : null,
      passed: index >= 0,
      returned,
    });
  }
  return {
    hitRate: answerable ? hits / answerable : 0,
    mrr: answerable ? reciprocal / answerable : 0,
    rejectionRate: offTopic ? rejected / offTopic : 1,
    coursePrecision: returnedTotal ? returnedRightCourse / returnedTotal : 0,
    cases,
  };
}

export function formatReport(report: EvaluationReport, title: string): string {
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const lines = [
    title,
    `  hit@k ${pct(report.hitRate)} · MRR ${report.mrr.toFixed(2)} · off-topic rejected ${pct(report.rejectionRate)} · right course ${pct(report.coursePrecision)}`,
  ];
  for (const c of report.cases.filter((c) => !c.passed)) {
    lines.push(
      `  ✗ ${c.question}\n      expected ${c.expected}\n      got ${c.returned.join(' | ') || '(nothing)'}`,
    );
  }
  return lines.join('\n');
}
