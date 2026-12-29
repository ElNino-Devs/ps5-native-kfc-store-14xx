'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

test('route timing emits bounded deltas through the saved Store logger', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', '..',
    'store-rnps-js-hook', 'store-runtime-family-status.js'), 'utf8');
  const messages = [];
  const timers = [];
  let now = 1000;
  const context = vm.createContext({
    Date: {now: () => now},
    console: {log: (message) => messages.push(message)},
    setTimeout: (callback, delay) => {
      timers.push({callback, delay});
      return timers.length;
    },
    clearTimeout: () => {},
  });
  vm.runInContext(source, context);
  const route = context.__kfcStoreRuntimeFamilyStatusV1;
  const started = route.routeBackBegin();
  now = 1004;
  route.routeBackDone(1, started);
  // A request started before Back cannot count as the returning view.
  now = 1005;
  route.routeViewReady(990);
  now = 1310;
  route.routeViewReady(1300);
  now = 1420;
  route.routeSceneReady(1415);
  context.console.log = () => {};
  timers.find((item) => item.delay === 200).callback();
  const marker = messages.find((message) => message.startsWith('kfcrtl1|'));
  assert.equal(marker, 'kfcrtl1|1|1|4|310|420|15|5|1');
  assert.ok(!marker.includes('1000'), 'absolute clock is never sent');
});
