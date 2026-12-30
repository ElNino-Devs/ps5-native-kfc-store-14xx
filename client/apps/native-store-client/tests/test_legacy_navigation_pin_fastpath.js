'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const sourceDir = path.join(__dirname, '..', '..', 'store-rnps-js-hook');
const companionsSource = fs.readFileSync(path.join(sourceDir,
  'legacy-runtime-companions.js'), 'utf8');
const installSource = fs.readFileSync(path.join(sourceDir,
  'legacy-runtime-install.js'), 'utf8');

function companionFixture(withNavigation = true) {
  const timers = [];
  const service = {
    navigate() {}, getCurrentRoute() { return null; },
    navigatorRef: {current: {dispatch() {}}},
  };
  const navigation = {NavigationService: service};
  const bgs = {default: class Bgs {}};
  const req = function requireModule() {};
  req.s = 0;
  req.m = [function entry() {}, function bgsFactory() {},
    function navigationFactory() {}, function futureFactory() {}];
  req.c = {
    0: {i: 0, exports: {}}, 1: {i: 1, exports: bgs},
    ...(withNavigation ? {2: {i: 2, exports: navigation}} : {}),
  };
  let scanCount = 0;
  let role = withNavigation ? {moduleId: 2, exports: navigation} : null;
  let ambiguousMask = 0;
  const report = () => ({state: 2, entryId: 0, moduleCount: req.m.length,
    ambiguousMask, roles: {bgs: {moduleId: 1, exports: bgs},
      navigation: role}});
  const context = vm.createContext({
    KfcLegacyBgsRoleResolver: {inspect() { ++scanCount; return report(); }},
    setTimeout(callback, delay) {
      const item = {callback, delay, cancelled: false};
      timers.push(item);
      return item;
    },
    clearTimeout(item) { item.cancelled = true; },
  });
  vm.runInContext(companionsSource, context);
  const api = context.KfcLegacyCompanions;
  assert.equal(api.armCaptured(req, {activeBundle: true, entryId: 0,
    moduleCount: req.m.length, roles: report()}), true);
  assert.equal(api.status().state, 2);
  assert.equal(api.navigationService(), undefined,
    'an in-progress companion must not expose an unverified pin');
  const observerTimeout = timers.find(item => item.delay === 3000);
  assert.ok(observerTimeout);
  observerTimeout.callback();
  assert.equal(api.status().state, 3);
  return {api, req, service, navigation, timers,
    scans: () => scanCount,
    setRole(nextRole, nextAmbiguousMask = 0) {
      role = nextRole; ambiguousMask = nextAmbiguousMask;
    }};
}

test('legacy navigation pin avoids repeat classification and rejects identity changes', () => {
  const fixture = companionFixture();
  const before = fixture.scans();
  for (let i = 0; i < 100; ++i)
    assert.equal(fixture.api.navigationService(), fixture.service);
  assert.equal(fixture.scans(), before);

  fixture.req.c[2].exports = {NavigationService: fixture.service};
  assert.equal(fixture.api.navigationService(), null,
    'changed exports on the same module ID invalidate the pin');
  fixture.req.c[2].exports = fixture.navigation;
  fixture.req.m[2] = function replacementFactory() {};
  assert.equal(fixture.api.navigationService(), null,
    'changed factory with unchanged module count invalidates the pin');
  fixture.api.uninstall();
  assert.equal(fixture.api.navigationService(), null,
    'a stopped companion must fail closed');
});

test('cache growth retains only the exact previously verified ambiguous handle', () => {
  const fixture = companionFixture();
  fixture.req.c[3] = {i: 3, exports: {NavigationService: {
    navigate() {}, getCurrentRoute() {}, navigatorRef: {current: {}}}}};
  fixture.setRole(null, 1 << 7);
  assert.equal(fixture.api.refresh(), true);
  assert.equal(fixture.api.navigationService(), fixture.service);
  assert.equal(fixture.api.status().lateAmbiguousMask & (1 << 7), 1 << 7);

  fixture.setRole({moduleId: 3, exports: fixture.req.c[3].exports});
  assert.equal(fixture.api.refresh(), false,
    'a changed selected role cannot replace the original handle');
  assert.equal(fixture.api.status().state, 5);
  assert.equal(fixture.api.navigationService(), null);
});

test('an unarmed optional navigation role permits original cold discovery', () => {
  const fixture = companionFixture(false);
  assert.equal(fixture.api.navigationService(), undefined);
});

function installFixture() {
  const product = 'KF0000-KFCB00000_00-0123456789ABCDEF';
  const detailId = '00000000-0000-0000-0000-000000000001';
  const confirmationId = '00000000-0000-0000-0000-000000000002';
  const timers = [];
  const dispatches = [];
  const refreshes = [];
  const route = {routeName: 'Browse', key: 'browse', params: {}};
  const service = {
    navigate() {}, getCurrentRoute() { return route; },
    navigatorRef: {current: {dispatch(action) {
      dispatches.push(action); return true;
    }}},
  };
  let pinned = service;
  let roleScans = 0;
  const context = vm.createContext({
    __kfcStoreRuntimeFamilyActionCandidateV1: true,
    __kfcStoreAccountStateV1: {state: 'signed_in'},
    KfcLegacyCompanions: {
      navigationService() { return pinned; },
      status() { return {roles: {actions: true}}; },
    },
    KfcDynamicBgsExperience: {roles() {
      ++roleScans;
      return {state: 2, roles: {navigation: {exports: {
        NavigationService: service}}}};
    }},
    KfcFullOverlay: {
      status() { return {installed: true, active: true}; },
      detailViewId() { return detailId; },
      confirmationViewId() { return confirmationId; },
    },
    __kfcStoreFetchAdapterV1: {
      status() { return {installed: true, detailViewsEnabled: true}; },
      isSyntheticProductId(value) { return value === product; },
      syntheticDetailViewId() { return detailId; },
    },
    KfcColdBgsSeed: {refreshPublicViews(value) {
      refreshes.push(value); return true;
    }},
    console: {warn() {}},
    setTimeout(callback, delay) {
      const item = {callback, delay, cancelled: false};
      timers.push(item); return item;
    },
    clearTimeout(item) { item.cancelled = true; },
  });
  vm.runInContext(installSource, context);
  const api = context.KfcLegacyRuntimeInstall;
  assert.equal(api.armShapeAndNativeConfirmation({
    shapeAndNativeConfirmationVerified: true,
    capability: 'a'.repeat(32), epochHex: 'b'.repeat(16),
    productIds: [product],
  }), true);
  assert.equal(api.setStatusNonce('c'.repeat(32)), true);
  const nativeStatus = (bytes, state = 'transferring') => ({
    v: 1, state, productId: product, progress: 20,
    bytes, total: 100, queueOpen: true, queue: [],
    completedProductIds: [], reinstallableProductIds: [],
  });
  return {api, context, product, detailId, route, service,
    nativeStatus, dispatches, refreshes, timers,
    roleScans: () => roleScans, setPinned(value) { pinned = value; }};
}

test('status polling skips full scans and only remounts an affected mounted game', () => {
  const fixture = installFixture();
  assert.equal(fixture.api.applyNativeStatus(fixture.nativeStatus(10)), true);
  const afterFirst = fixture.refreshes.length;
  assert.equal(fixture.api.applyNativeStatus(fixture.nativeStatus(20)), true);
  assert.equal(fixture.roleScans(), 0,
    'background status reads the validated pin without classifying modules');
  assert.equal(fixture.dispatches.length, 0,
    'a background progress tick cannot remount a Browse route');
  assert.equal(fixture.refreshes.length, afterFirst,
    'background progress does not rebuild the catalog');

  fixture.route.routeName = 'StandaloneView';
  fixture.route.key = 'detail';
  fixture.route.params = {link: 'EMS_VIEW:' + fixture.detailId};
  assert.equal(fixture.api.applyNativeStatus(fixture.nativeStatus(30)), true);
  assert.equal(fixture.refreshes.at(-1), fixture.product);
  assert.equal(fixture.dispatches.length, 1,
    'an affected mounted detail still receives its progress remount');
  assert.ok(fixture.roleScans() > 0,
    'the navigation mutation retains its full privileged role scan');
});

test('diagnostic install status uses a valid pin and fails closed on invalid pin', () => {
  const fixture = installFixture();
  fixture.route.routeName = 'StandaloneView';
  fixture.route.key = 'detail';
  fixture.route.params = {link: 'EMS_VIEW:' + fixture.detailId};
  const status = fixture.api.status();
  assert.equal(status.mountedDetail, true);
  assert.equal(status.navigationMask & 3, 3);
  assert.equal(fixture.roleScans(), 0);
  fixture.setPinned(null);
  const failed = fixture.api.status();
  assert.equal(failed.mountedDetail, false);
  assert.equal(failed.navigationMask & 31, 0);
  assert.equal(fixture.roleScans(), 0,
    'an invalid prior pin cannot select another navigation candidate');
  fixture.setPinned(undefined);
  const cold = fixture.api.status();
  assert.equal(cold.mountedDetail, true,
    'before an optional pin is available, cold discovery still works');
  assert.equal(fixture.roleScans(), 1);
});
