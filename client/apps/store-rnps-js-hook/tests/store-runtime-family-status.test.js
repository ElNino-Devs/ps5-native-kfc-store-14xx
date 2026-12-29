'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname,
  '..', 'store-runtime-family-status.js'), 'utf8');
const lines = [];
const timers = [];
const stopped = [];
const root = {
  console: {log: value => lines.push(value)},
  setTimeout: (callback, delay) => {
    timers.push({callback, delay});
    return timers.length;
  },
  clearTimeout: id => stopped.push(id),
  KfcStoreFamilyBootstrap: {status: () => ({
    state: 3, reason: 0, family: 3, entryId: 605,
    moduleCount: 1764, calls: 90, handoffs: 1})},
  KfcDynamicBgsExperience: {status: () => ({
    state: 3, bgsCalls: 1, coldSeeds: 1,
    firstViewHandoffs: 1, firstViewDeclines: 0, errors: 0,
    reason: 0, seedGateReason: 0})},
  KfcColdBgsSeed: {status: () => ({
    stage: 6, attempts: 1, seeds: 1, declines: 0,
    pendingFirstView: false, reason: 0, errors: 0})},
  KfcNativeDeliveryCaptured: {status: () => ({
    state: 0, deliveryArmed: false, actionAttempt: 1,
    actionStage: 4, actionReason: 0, actionReady: 1,
    optionalAttachAttempts: 2, optionalAttachReady: 1,
    cacheNotifyAttempts: 3, cacheNotifyReady: 1})},
  __kfcTen20NativeActionStatusV1: {install: true},
  KfcLegacyCompanions: {status: () => ({state: 2, reason: 0,
    lateAmbiguousMask: 64,
    lazyFactories: 7, lazyFactoryCalls: 11,
    searchBackHandled: 2, searchBackRefused: 3,
    roles: {catalog: true, product: true, image: true, navigation: true},
    graph: {bgsNavCalls: 2, bgsNavItems: 5, managerFound: 1,
      managerSceneCalls: 3, managerSceneChildren: 1,
      categoryCalls: 3, categoryProducts: 12},
    utility: {searchHandlerCalls: 1, searchBridgeCalls: 1,
      searchBridgeAccepted: 0, searchBridgeRejected: 1,
      searchUtilityAttempts: 1, searchUtilityOpened: 1,
      searchDelegated: 0, cartHandlerCalls: 1,
      cartUtilityAttempts: 1, cartUtilityOpened: 1,
      cartDelegated: 0, navigationAttempts: 2,
      navigationReturned: 2, navigationRejected: 0}})},
  KfcLegacyRuntimeSearch: {status: () => ({ready: true,
    presses: 0, rejected: 1, errors: 0, submissions: 0})},
  __kfcStoreFetchAdapterV1: {status: () => ({
    installed: true, ownsFetch: true})},
  KfcFullOverlay: {status: () => ({installed: true, active: true,
    mode: 'draft_v2'})},
  KfcLegacyRuntimeInstall: {status: () => ({navigationMask: 159,
    armPolls: 12, armAccepted: 1, armRejected: 0,
    polls: 3, accepted: 2, rejected: 0, pollErrors: 1,
    pollTimeouts: 0, nativeState: 'ready', nativeFresh: true,
    mountedDetail: true, refreshes: 1, remounts: 1, emitted: 0})}
};
vm.createContext(root);
vm.runInContext(script, root);
assert.equal(timers.length, 6);
assert.deepEqual(timers.map(item => item.delay),
  [100, 1500, 4000, 12000, 24000, 45000]);
root.__kfcStoreRuntimeFamilyStatusV1.emit();
assert.equal(lines.length, 5);
// A natural Store entry may replace console.log with a no-op. The status
// module must keep the pre-entry bridge for its delayed report.
root.console.log = () => {};
timers[0].callback();
assert.equal(lines.length, 10);
assert.equal(root.__kfcStoreRuntimeFamilyStatusV1.status().samples, 2);
const fields = lines[0].split('|');
assert.equal(fields[0], 'kfcfam2');
assert.equal(fields.length, 51);
assert.equal(fields[3], '3');
assert.equal(fields[4], '605');
assert.equal(fields[5], '1764');
assert.equal(fields[11], '1');
assert.equal(fields[14], '6');
assert.equal(fields[23], '75');
assert.deepEqual(fields.slice(24, 32),
  ['0', '0', '0', '0', '1', '1', '1', '1']);
assert.deepEqual(fields.slice(32),
  ['2', '5', '0', '0', '0', '0', '1', '0', '0', '0', '3', '1', '0', '3', '12', '0', '2', '159', '12']);
const actions = lines[1].split('|');
assert.equal(actions[0], 'kfcact1');
assert.deepEqual(actions.slice(1),
  ['1', '1', '0', '1', '1', '1', '0', '1', '1', '1', '0',
    '2', '2', '0', '1', '0', '1', '0', '0', '64', '7', '11', '2', '3']);
const install = lines[2].split('|');
assert.equal(install[0], 'kfcinst1');
assert.deepEqual(install.slice(1), ['159', '12', '1', '0', '3', '2',
  '0', '1', '0', '2', '1', '1', '1', '1', '0']);
assert.deepEqual(lines[3].split('|'),
  ['kfcnh1', '1', '4', '0', '1', '2', '1', '3', '1', '1']);
assert.deepEqual(lines[4].split('|'),
  ['kfcrtl1', '0', '0', '0', '0', '0', '0', '0', '0']);
root.__kfcStoreRuntimeFamilyStatusV1.action();
assert.equal(timers.length, 7);
timers[6].callback();
assert.equal(lines.length, 12);
assert.equal(lines[10], lines[1], 'post-startup action uses retained log');
assert.equal(lines[11], lines[2], 'post-startup install status uses retained log');
root.__kfcStoreRuntimeFamilyStatusV1.nativeHandoff();
assert.equal(lines[12], lines[3], 'native handoff uses retained log');
root.__kfcStoreRuntimeFamilyStatusV1.stop();
assert.deepEqual(stopped, [1, 2, 3, 4, 5, 6]);
console.log('runtime family status: ok');
