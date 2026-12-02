// Run: node --test src/lib/
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { enoughClues, hasWord } from './doc-words.ts';

test('a word only counts where a word starts: "ears" is not in "years", "hart" is not in "chart"', () => {
  assert.equal(hasWord('10 years of experience', 'ears'), false);
  assert.equal(hasWord('a gantt chart for the team', 'hart'), false);
  assert.equal(hasWord('i reported to the cto', 'report'), true); // a real start: one clue, not enough alone
});

test('still finds the real words, and their longer forms', () => {
  assert.equal(hasWord('dolor de oidos desde marzo', 'oidos'), true);
  assert.equal(hasWord('informe de cardiologia', 'cardiologia'), true);
  assert.equal(hasWord('consulta de cardiologia infantil', 'cardiolog'), true);
  assert.equal(hasWord('ecg normal', 'ecg'), true);
});

test('one clue is not enough to call a paper medical: a CV that says "reported" stays a CV', () => {
  assert.equal(enoughClues(1, 0), false);
  assert.equal(enoughClues(0, 1), false);
  assert.equal(enoughClues(1, 1), true);
  assert.equal(enoughClues(2, 0), true);
});
