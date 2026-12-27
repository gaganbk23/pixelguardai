import test from 'node:test';
import assert from 'node:assert';
import { approve, retain, improve } from '../lib/satisfaction';
test('states', () => {
  assert.equal(approve(80, 'a').satisfactionStatus, 'satisfied');
  assert.equal(retain(79, 'a').userApproved, false);
  assert.equal(improve([], ' x ').userFeedback, 'x');
});
