'use strict';
// Light checks for the static site. No browser: script.js runs in a vm
// context with a minimal stub DOM, so only its top-level helpers are tested.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');

function loadScript(document) {
  const context = {
    document,
    window: { matchMedia: () => ({ matches: true }) },
    IntersectionObserver: class { observe() {} },
    console,
    setTimeout,
  };
  vm.createContext(context);
  vm.runInContext(read('script.js'), context, { filename: 'script.js' });
  return context;
}

function stubDocument(overrides = {}) {
  return {
    querySelectorAll: () => [],
    getElementById: () => null,
    createElement: () => ({ style: {} }),
    head: { appendChild() {} },
    body: { appendChild() {}, removeChild() {} },
    ...overrides,
  };
}

test('index.html local assets exist', () => {
  const html = read('index.html');
  const refs = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]);
  assert.ok(refs.includes('style.css') && refs.includes('script.js'));
  for (const ref of refs) {
    assert.ok(fs.existsSync(path.join(root, ref)), `missing asset ${ref}`);
  }
});

test('script.js loads and defines the copy helpers', () => {
  const ctx = loadScript(stubDocument());
  assert.strictEqual(typeof ctx.copyCode, 'function');
  assert.strictEqual(typeof ctx.copyTextFallback, 'function');
});

test('copyTextFallback copies via execCommand and cleans up', () => {
  const calls = [];
  const doc = stubDocument({
    createElement: () => ({ style: {}, focus() {}, select() {} }),
    execCommand: (cmd) => { calls.push(cmd); return true; },
    body: { appendChild: () => calls.push('add'), removeChild: () => calls.push('remove') },
  });
  const ctx = loadScript(doc);
  assert.strictEqual(ctx.copyTextFallback('npm i'), true);
  assert.deepStrictEqual(calls, ['add', 'copy', 'remove']);
});

test('copyTextFallback reports failure when copy throws', () => {
  const doc = stubDocument({
    createElement: () => ({ style: {}, focus() {}, select() {} }),
    execCommand: () => { throw new Error('denied'); },
  });
  const ctx = loadScript(doc);
  ctx.console = { error() {} };
  assert.strictEqual(ctx.copyTextFallback('x'), false);
});
