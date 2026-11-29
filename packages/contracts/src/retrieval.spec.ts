import { describe, expect, it } from 'vitest';
import { citedRefs, sourceLabel } from './retrieval.js';

describe('citedRefs', () => {
  it('finds single and grouped citations, once each, in order', () => {
    expect(citedRefs('Pause [2]. Then open [1] and [2, 3].', [1, 2, 3])).toEqual([1, 2, 3]);
  });

  it('ignores numbers that were never offered as sources', () => {
    expect(citedRefs('See [9] and [0] and [1].', [1, 2])).toEqual([1]);
  });

  it('ignores things that only look like citations', () => {
    expect(citedRefs('Use list item 1. Arrays like a[1] or [1a] or [ ].', [1])).toEqual([1]);
    expect(citedRefs('Nothing here.', [1])).toEqual([]);
  });
});

describe('sourceLabel', () => {
  it('numbers lessons like the outline, and names the overview', () => {
    expect(sourceLabel({ lessonTitle: 'Open with intent', moduleNumber: 1, lessonNumber: 2 })).toBe(
      'Lesson 1.2 · Open with intent',
    );
    expect(sourceLabel({ lessonTitle: null, moduleNumber: null, lessonNumber: null })).toBe(
      'Course overview',
    );
  });
});
