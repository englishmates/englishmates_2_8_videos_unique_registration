'use strict';

const crypto = require('crypto');

const MATERIAL_MAX_BYTES = 25 * 1024 * 1024;
const MATERIAL_MIME_BY_EXTENSION = Object.freeze({
  pdf: ['application/pdf'],
  doc: ['application/msword'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  xls: ['application/vnd.ms-excel'],
  xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ppt: ['application/vnd.ms-powerpoint'],
  pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  csv: ['text/csv', 'application/csv', 'application/vnd.ms-excel'],
  zip: ['application/zip', 'application/x-zip-compressed']
});

function contentSessionId(user) {
  const authTime = Number(user && user.auth_time || 0);
  if (!user?.uid || !Number.isFinite(authTime) || authTime <= 0) {
    throw Object.assign(new Error('Please sign out and sign in again to open protected learning content.'), { statusCode: 401 });
  }
  return crypto.createHash('sha256').update(user.uid + ':' + authTime).digest('hex').slice(0, 40);
}

function browserLabel(event) {
  const headers = event && event.headers || {};
  const ua = String(headers['user-agent'] || headers['User-Agent'] || '').slice(0, 500).toLowerCase();
  const browser = /edg\//.test(ua) ? 'Edge' : /firefox\//.test(ua) ? 'Firefox' : /chrome\//.test(ua) ? 'Chrome' : /safari\//.test(ua) && !/chrome\//.test(ua) ? 'Safari' : 'Browser';
  const platform = /android/.test(ua) ? 'Android' : /iphone|ipad|ipod/.test(ua) ? 'iOS' : /windows/.test(ua) ? 'Windows' : /mac os/.test(ua) ? 'macOS' : /linux/.test(ua) ? 'Linux' : 'device';
  return browser + ' · ' + platform;
}

function validMaterialMetadata(kind, name, contentType, size) {
  const extension = String(name || '').split('.').pop().toLowerCase();
  const allowed = MATERIAL_MIME_BY_EXTENSION[extension] || [];
  return ['workbook', 'pdf', 'vocabulary'].includes(kind)
    && allowed.includes(String(contentType || '').toLowerCase())
    && (kind !== 'pdf' || extension === 'pdf')
    && (kind !== 'workbook' || ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'zip'].includes(extension))
    && (kind !== 'vocabulary' || ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'csv', 'zip'].includes(extension))
    && Number(size) > 0 && Number(size) <= MATERIAL_MAX_BYTES;
}

module.exports = Object.freeze({ contentSessionId, browserLabel, validMaterialMetadata });
