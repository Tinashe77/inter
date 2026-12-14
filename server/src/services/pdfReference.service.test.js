import test from 'node:test';
import assert from 'node:assert/strict';
import { isPdfContentType, isUsablePdfReference, resolveSlisPdfReference } from './pdfReference.service.js';

test('rejects SLIS failure markers as PDF references', () => {
  for (const value of ['', null, 'FAILED', 'failed', 'ERROR', 'false']) {
    assert.equal(isUsablePdfReference(value), false);
  }
});

test('resolves valid relative and absolute PDF references', () => {
  assert.equal(
    resolveSlisPdfReference('/reports/test.pdf', 'https://slis.example.com'),
    'https://slis.example.com/reports/test.pdf'
  );
  assert.equal(
    resolveSlisPdfReference('https://files.example.com/report.pdf', 'https://slis.example.com'),
    'https://files.example.com/report.pdf'
  );
});

test('recognises PDF content types', () => {
  assert.equal(isPdfContentType('application/pdf'), true);
  assert.equal(isPdfContentType('application/pdf; charset=binary'), true);
  assert.equal(isPdfContentType('text/html'), false);
});
