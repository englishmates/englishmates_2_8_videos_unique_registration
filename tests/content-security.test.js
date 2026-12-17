'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const security = require('../netlify/lib/content-security');

test('content session IDs are stable per verified Firebase sign-in and change for a new sign-in', () => {
  const first = security.contentSessionId({ uid: 'learner-123', auth_time: 1797000000 });
  assert.match(first, /^[a-f0-9]{40}$/);
  assert.equal(security.contentSessionId({ uid: 'learner-123', auth_time: 1797000000 }), first);
  assert.notEqual(security.contentSessionId({ uid: 'learner-123', auth_time: 1797000001 }), first);
});

test('content session ID requires server-verified sign-in time', () => {
  assert.throws(() => security.contentSessionId({ uid: 'learner-123', auth_time: 0 }), /sign out and sign in again/i);
  assert.throws(() => security.contentSessionId({ auth_time: 1797000000 }), /sign out and sign in again/i);
});

test('browser labels are reduced to approximate browser and platform, not raw user agent', () => {
  assert.equal(security.browserLabel({ headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0' } }), 'Edge · Windows');
  assert.equal(security.browserLabel({ headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36' } }), 'Chrome · Android');
  assert.equal(security.browserLabel({ headers: {} }), 'Browser · device');
});

test('course attachment validation requires matching extension and allowed MIME type', () => {
  assert.equal(security.validMaterialMetadata('pdf', 'lesson.pdf', 'application/pdf', 1024), true);
  assert.equal(security.validMaterialMetadata('workbook', 'practice.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 1024), true);
  assert.equal(security.validMaterialMetadata('vocabulary', 'words.csv', 'text/csv', 1024), true);
  assert.equal(security.validMaterialMetadata('pdf', 'lesson.pdf', 'application/octet-stream', 1024), false);
  assert.equal(security.validMaterialMetadata('workbook', 'malware.exe', 'application/pdf', 1024), false);
  assert.equal(security.validMaterialMetadata('pdf', 'empty.pdf', 'application/pdf', 0), false);
  assert.equal(security.validMaterialMetadata('workbook', 'large.zip', 'application/zip', 26 * 1024 * 1024), false);
});
