const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('assets/guest-welcome.js', 'utf8');

function visitor(initialUser = null, stored = {}) {
  let now = 0, nextId = 0, authChanged, shown = null;
  const timers = new Map(), events = {}, values = { ...stored };
  const document = {
    readyState:'complete', hidden:false, activeElement:null,
    querySelector:() => null,
    addEventListener:(name, fn) => { events[name] = fn; },
    createElement:() => {
      const controls = [{ addEventListener:(_, fn) => { controls[0].dismiss = fn; } }];
      return { setAttribute() {}, querySelectorAll:() => controls, remove() { shown = null; }, controls };
    },
    body:{ appendChild:node => { shown = node; } }
  };
  const firebase = { apps:[{}], auth:() => ({ onAuthStateChanged:fn => { authChanged = fn; fn(initialUser); } }) };
  const context = {
    document, firebase, window:{ firebase, addEventListener:(name, fn) => { events[name] = fn; } },
    sessionStorage:{ getItem:key => values[key] || null, setItem:(key, value) => { values[key] = value; } },
    Date:{ now:() => now },
    setTimeout:(fn, delay) => { const id = ++nextId; timers.set(id, { at:now + delay, fn }); return id; },
    clearTimeout:id => timers.delete(id)
  };
  vm.runInNewContext(source, context);
  function advance(ms) {
    const end = now + ms;
    while (true) {
      const next = [...timers.entries()].sort((a,b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) break;
      now = next[1].at; timers.delete(next[0]); next[1].fn();
    }
    now = end;
  }
  return { advance, document, events, values, get shown() { return shown; }, changeUser:user => authChanged(user) };
}

test('invites a guest after one minute and remembers dismissal', () => {
  const page = visitor();
  page.advance(59999); assert.equal(page.shown, null);
  page.advance(1); assert.ok(page.shown);
  page.shown.controls[0].dismiss(); assert.equal(page.shown, null);
  const nextPage = visitor(null, page.values); nextPage.advance(90000); assert.equal(nextPage.shown, null);
});
test('signed-in visitors never see the invitation', () => {
  const page = visitor({ uid:'student' }); page.advance(90000); assert.equal(page.shown, null);
});
test('background time does not count and elapsed time survives navigation', () => {
  const page = visitor(); page.advance(20000);
  page.document.hidden = true; page.events.visibilitychange(); page.advance(90000);
  assert.equal(page.shown, null);
  const nextPage = visitor(null, page.values); nextPage.advance(39999); assert.equal(nextPage.shown, null);
  nextPage.advance(1); assert.ok(nextPage.shown);
});
