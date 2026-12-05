// Run: node --test src/lib/pill-times.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { groupDoses, groupMeds, mealOf } from './pill-times.ts';

test('a time goes with its meal', () => {
  assert.equal(mealOf('09:00'), 'breakfast');
  assert.equal(mealOf('10:59'), 'breakfast');
  assert.equal(mealOf('14:00'), 'lunch');
  assert.equal(mealOf('17:30'), 'snack');
  assert.equal(mealOf('21:00'), 'dinner');
  assert.equal(mealOf('23:30'), 'night');
  assert.equal(mealOf('03:00'), 'night');
});

test('pills with the same time are one group, a pill at two times is in both', () => {
  const meds = [
    { id: 'a', name: 'Sintrom', times: ['09:00:00'] },
    { id: 'b', name: 'Omeprazol', times: ['09:00', '21:00'] },
    { id: 'c', name: 'Atorvastatina', times: ['21:00'] },
  ];
  const groups = groupMeds(meds);
  assert.deepEqual(groups.map((g) => g.time), ['09:00', '21:00']);
  assert.deepEqual(groups[0].meds.map((m) => m.id), ['a', 'b']);
  assert.deepEqual(groups[1].meds.map((m) => m.id), ['b', 'c']);
});

test('a group is taken when all of it is, at the last one marked', () => {
  const dose = (key, time, takenAt) => ({ key, medicationId: key, name: key, time, takenAt, eventId: null });
  const groups = groupDoses([dose('a', '09:00', '09:12'), dose('b', '09:00', '09:15'), dose('c', '21:00', null), dose('d', '21:00', '21:05')]);
  assert.equal(groups[0].taken, 2);
  assert.equal(groups[0].takenAt, '09:15');
  assert.equal(groups[1].taken, 1);
  assert.equal(groups[1].takenAt, null);
});
