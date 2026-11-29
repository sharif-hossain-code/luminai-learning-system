/**
 * Retrieval evaluation dataset (requirements Phase 7). Questions a learner might
 * ask, with the lesson that should come back, over the demo catalogue
 * (src/scripts/demo-courses.ts). Some are worded like the lesson, some are
 * paraphrases; `expect: null` questions are off-topic and should return nothing.
 *
 * Add a case whenever retrieval gets something wrong in practice. Run it with
 * `pnpm --filter @luminai/api rag:eval` (your configured embeddings) or through
 * the integration test (mock embeddings, which only match shared words).
 */
export interface RetrievalCase {
  question: string;
  /** Course slug and lesson title that answer it, "overview" for the course overview, or null. */
  expect: { course: string; lesson: string } | null;
  /** True when the question shares few words with the lesson (needs real embeddings). */
  paraphrase?: boolean;
}

export const RETRIEVAL_DATASET: RetrievalCase[] = [
  // Public speaking essentials
  {
    question: 'Why should my talk have only one message?',
    expect: { course: 'public-speaking-essentials', lesson: 'Start with one message' },
  },
  {
    question: 'What are good ways to open a talk?',
    expect: { course: 'public-speaking-essentials', lesson: 'Open with intent' },
  },
  {
    question: 'How long should I pause after an important sentence?',
    expect: { course: 'public-speaking-essentials', lesson: 'Pace and pauses' },
  },
  {
    question: 'I get nervous and speak too fast on stage. What helps?',
    expect: { course: 'public-speaking-essentials', lesson: 'Pace and pauses' },
    paraphrase: true,
  },
  {
    question: 'How do I answer audience questions calmly?',
    expect: { course: 'public-speaking-essentials', lesson: 'Answer questions calmly' },
  },
  {
    question: "What can I say when someone asks something I don't know?",
    expect: { course: 'public-speaking-essentials', lesson: 'Answer questions calmly' },
  },
  {
    question: 'How do I grab attention in the first 30 seconds?',
    expect: { course: 'public-speaking-essentials', lesson: 'Open with intent' },
  },
  // Professional English writing
  {
    question: 'Where should I put my request in a work email?',
    expect: { course: 'professional-english-writing', lesson: 'Put the ask first' },
  },
  {
    question: 'How do I get busy readers to act on my email?',
    expect: { course: 'professional-english-writing', lesson: 'Put the ask first' },
  },
  {
    question: 'Is formal writing the same as polite writing?',
    expect: { course: 'professional-english-writing', lesson: 'Choose the right tone' },
  },
  {
    question: 'How should I structure a five-sentence summary?',
    expect: { course: 'professional-english-writing', lesson: 'The five-sentence summary' },
  },
  {
    question: 'What goes into a short report for my manager: context, problem, recommendation?',
    expect: { course: 'professional-english-writing', lesson: 'The five-sentence summary' },
  },
  // Pronunciation and fluency
  {
    question: 'Which syllable is stressed in photograph and photography?',
    expect: { course: 'pronunciation-and-fluency', lesson: 'Word stress' },
  },
  {
    question: 'How do I link words together in fast speech?',
    expect: { course: 'pronunciation-and-fluency', lesson: 'Linking words' },
  },
  {
    question: 'Why does "an apple" sound like "a napple"?',
    expect: { course: 'pronunciation-and-fluency', lesson: 'Linking words' },
  },
  // Negotiation basics
  {
    question: 'What is a BATNA?',
    expect: { course: 'negotiation-basics', lesson: 'Know your walk-away point' },
  },
  {
    question: 'What should I do before a negotiation starts?',
    expect: { course: 'negotiation-basics', lesson: 'Know your walk-away point' },
  },
  {
    question: 'What is the difference between positions and interests?',
    expect: { course: 'negotiation-basics', lesson: 'Positions and interests' },
  },
  {
    question: 'Why does the other side ask for what they ask for?',
    expect: { course: 'negotiation-basics', lesson: 'Positions and interests' },
    paraphrase: true,
  },
  // Leadership fundamentals
  {
    question: 'What should a new manager do in the first weeks?',
    expect: { course: 'leadership-fundamentals', lesson: 'Listen before you change' },
  },
  {
    question: 'How do I run a useful one-to-one?',
    expect: { course: 'leadership-fundamentals', lesson: 'One-to-ones that matter' },
  },
  {
    question: 'Whose agenda comes first in a 1:1 meeting with my report?',
    expect: { course: 'leadership-fundamentals', lesson: 'One-to-ones that matter' },
    paraphrase: true,
  },
  // Resolving team conflict
  {
    question: 'Which kinds of team conflict need attention early?',
    expect: { course: 'resolving-team-conflict', lesson: 'Task, process or relationship?' },
  },
  {
    question: 'Are disagreements about tasks healthy?',
    expect: { course: 'resolving-team-conflict', lesson: 'Task, process or relationship?' },
  },
  // Course overviews
  {
    question: 'What will I learn in the negotiation course?',
    expect: { course: 'negotiation-basics', lesson: 'overview' },
  },
  // Off-topic: nothing in the catalogue answers these.
  { question: 'How do I bake sourdough bread?', expect: null },
  { question: 'What is the capital of Australia?', expect: null },
  { question: 'Explain quantum entanglement', expect: null },
];
