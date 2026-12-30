"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const sourceFile = path.join(__dirname,
  "../../store-rnps-js-hook/legacy-runtime-status-feed.js");
const source = fs.readFileSync(sourceFile, "utf8");
const anchor = "  function repaintMountedCart() {";
assert.equal(source.split(anchor).length, 2);

function harness(pinned) {
  const cartId = "4b464355-544c-8000-8003-4b464355544c";
  const route = { routeName: "StandaloneView", key: "cart-route",
    params: { link: `EMS_VIEW:${cartId}` } };
  const navigator = { dispatch() { return true; } };
  const service = { getCurrentRoute() { return route; },
    navigatorRef: { current: navigator } };
  let scans = 0;
  const context = {
    console: { log() {} },
    KfcFullOverlay: { status() { return { active: true }; },
      utilityViewIds() { return { cart: cartId }; } },
    KfcLegacyCompanions: { navigationService() { return pinned(service); } },
    KfcDynamicBgsExperience: { roles() {
      ++scans;
      return { state: 2, roles: { navigation: {
        exports: { NavigationService: service } } } };
    } }
  };
  const tested = source.replace(anchor,
    "  root.__testMountedCart = mountedCart;\n" + anchor);
  vm.runInNewContext(tested, context, { filename: sourceFile });
  return { context, route, navigator, scans: () => scans };
}

test("public Cart poll uses a valid pinned navigation service", () => {
  const state = harness(service => service);
  const mounted = state.context.__testMountedCart();
  assert.equal(mounted.route, state.route);
  assert.equal(mounted.navigator, state.navigator);
  assert.equal(state.scans(), 0);
});

test("public Cart poll preserves dynamic lookup before a pin exists", () => {
  const state = harness(() => undefined);
  assert.equal(state.context.__testMountedCart().route, state.route);
  assert.equal(state.scans(), 1);
});

test("public Cart poll fails closed on an invalid established pin", () => {
  const state = harness(() => null);
  assert.equal(state.context.__testMountedCart(), null);
  assert.equal(state.scans(), 0);
});
