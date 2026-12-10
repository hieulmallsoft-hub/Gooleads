import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizePerformanceLabel } from './google-ads-sync.service';

test('stores known performance labels and maps new API labels to UNKNOWN', () => {
  assert.equal(normalizePerformanceLabel('BEST'), 'BEST');
  assert.equal(normalizePerformanceLabel('low'), 'LOW');
  assert.equal(normalizePerformanceLabel(''), 'UNKNOWN');
  assert.equal(normalizePerformanceLabel(undefined), 'UNKNOWN');
  assert.equal(normalizePerformanceLabel('NOT_APPLICABLE'), 'UNKNOWN');
});
