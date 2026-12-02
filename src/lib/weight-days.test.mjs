// Run: node --test src/lib/
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { onePerDay } from './weight-days.ts';

test('several weights on one day become one point: the last one saved that day', () => {
  const points = [
    { kg: 54.7, at: '2026-11-26T09:00:00' },
    { kg: 62.0, at: '2026-11-26T09:01:00' },
    { kg: 63.5, at: '2026-11-26T09:02:00' },
    { kg: 62.3, at: '2026-12-01T10:00:00' },
  ];
  assert.deepEqual(onePerDay(points), [
    { kg: 63.5, at: '2026-11-26T09:02:00' },
    { kg: 62.3, at: '2026-12-01T10:00:00' },
  ]);
});

test('keeps the order by time even if the list comes unsorted', () => {
  const points = [
    { kg: 60, at: '2026-12-02T08:00:00' },
    { kg: 61, at: '2026-11-30T08:00:00' },
  ];
  assert.deepEqual(onePerDay(points).map((p) => p.kg), [61, 60]);
});
