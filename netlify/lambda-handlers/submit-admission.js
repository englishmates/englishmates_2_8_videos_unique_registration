'use strict';

const cors = require('../lib/cors');

exports.handler = async event => {
  if (event.httpMethod === 'OPTIONS') return cors.options(event);
  const headers = Object.assign({
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  }, cors.headers(event));
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers, body: JSON.stringify({ ok: false, error: 'Method not allowed.' }) };
  }
  return {
    statusCode: 410,
    headers,
    body: JSON.stringify({
      ok: false,
      error: 'Homepage registration is closed. Browse the course catalog, open a course, and enroll through secure checkout.'
    })
  };
};
