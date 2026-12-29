/* Typed Search for a discovered legacy BGS Store family. The PS5 keyboard
 * and one-shot mailbox remain native; this module keeps the query in the
 * current Store executor and routes only to a committed KFC result view. */
(function (root) {
  'use strict';
  if (!root || root.KfcLegacyRuntimeSearch) return;
  var searchView = '4b464355-544c-8000-8001-4b464355544c';
  var resultId = /^4b464353-5253-8000-8006-[0-9a-f]{12}$/i;
  var noncePattern = /^[0-9a-f]{32}$/;
  var armed = false, nativePrepared = false, nonce = '', sequence = 0,
    lastPressAt = 0;
  var presses = 0, submissions = 0, rejected = 0, errors = 0;
  var shim = {submitSearchQuery: submitSearchQuery};

  function ready(refreshRoles) {
    try {
      var full = root.KfcFullOverlay;
      var companion = root.KfcLegacyCompanions;
      if (!armed || root.__kfcStoreNativeSearchArmedV1 !== true ||
          !full || typeof full.hasCommittedUtilityViews !== 'function' ||
          !full.hasCommittedUtilityViews() || !companion ||
          typeof companion.status !== 'function') return false;
      var state = companion.status();
      // Query-specific results must stay in this Store executor. An OS
      // action deep-link starts a new executor that cannot read this query's
      // committed view, so require the verified in-app route before opening
      // the native keyboard.
      if ((!state || !state.roles || !state.roles.search ||
           !state.roles.actions || !state.roles.navigation ||
           !state.roles.routes) && refreshRoles !== false &&
          typeof companion.refresh === 'function') {
        if (!companion.refresh()) return false;
        state = companion.status();
      }
      return !!(state && state.roles && state.roles.search &&
        state.roles.actions && state.roles.navigation &&
        state.roles.routes &&
        typeof companion.searchRouteReady === 'function' &&
        companion.searchRouteReady(refreshRoles !== false));
    } catch (_) { ++errors; return false; }
  }

  function press() {
    if (!ready() || !root.console ||
        typeof root.console.warn !== 'function' || sequence >= 4294967295) {
      ++rejected;
      return false;
    }
    var mailbox = root.__kfcStoreSearchMailboxClientV1;
    if (!mailbox || typeof mailbox.start !== 'function') {
      ++rejected;
      return false;
    }
    try {
      var now = Date.now();
      var state = typeof mailbox.status === 'function' ?
        mailbox.status() : null;
      if (state && state.state === 2 && lastPressAt > 0 &&
          now >= lastPressAt && now - lastPressAt < 2000) return true;
      var next = sequence + 1;
      if (!mailbox.start(next, nonce)) { ++rejected; return false; }
      root.console.warn('kfcsearch1|' + nonce + '|' + searchView + '|' +
        ('00000000' + next.toString(16)).slice(-8));
      sequence = next;
      lastPressAt = now;
      ++presses;
      return true;
    } catch (_) {
      ++errors;
      if (typeof mailbox.stop === 'function') mailbox.stop();
      return false;
    }
  }

  function submitSearchQuery(query) {
    if (!ready() || typeof query !== 'string') {
      ++rejected;
      return false;
    }
    try {
      var full = root.KfcFullOverlay;
      var result = full.submitSearchQuery(query);
      if (!result || !resultId.test(result.viewId) ||
          !Number.isInteger(result.total) || result.total < 0 ||
          !root.KfcLegacyCompanions.navigateSearchResult(result.viewId)) {
        ++rejected;
        return false;
      }
      ++submissions;
      return true;
    } catch (_) { ++errors; return false; }
  }

  function arm(options) {
    var mailbox = root.__kfcStoreSearchMailboxClientV1;
    var prior = root.__kfcStoreUtilityAdapterV1;
    if (!options || !noncePattern.test(options.nonce) ||
        (prior && prior !== shim) || !mailbox ||
        typeof mailbox.status !== 'function' ||
        !root.KfcLegacyCompanions || !root.KfcFullOverlay) return false;
    var mailboxState = mailbox.status();
    // RunScript may rearm this Store executor while a keyboard response is
    // still in flight. The mailbox retains that request; keep its route shim
    // installed and accept the new nonce for the next Search press.
    if (!mailboxState || [1, 2, 3].indexOf(mailboxState.state) === -1 ||
        (armed && prior !== shim)) return false;
    if (armed) {
      if (nonce !== options.nonce) {
        nonce = options.nonce;
        sequence = lastPressAt = 0;
        nativePrepared = false;
      }
      return true;
    }
    nonce = options.nonce;
    sequence = lastPressAt = 0;
    root.__kfcStoreUtilityAdapterV1 = shim;
    armed = true;
    return true;
  }

  function disarm() {
    armed = false;
    nativePrepared = false;
    nonce = '';
    lastPressAt = 0;
    if (root.__kfcStoreUtilityAdapterV1 === shim)
      root.__kfcStoreUtilityAdapterV1 = null;
  }

  function prepareNative() {
    var bootstrap = root.KfcStoreFamilyBootstrap;
    var delivery = root.KfcNativeDeliveryCaptured;
    var native = root.KfcTen20NativeSearch;
    try {
      var family = bootstrap && bootstrap.status();
      var captured = delivery && delivery.status();
      if (!armed || !noncePattern.test(nonce) ||
          root.__kfcStoreRuntimeFamilyActionCandidateV1 !== true ||
          root.__kfcNativeDynamicCandidateV1 !== true ||
          !family || family.state !== 3 || family.family !== 2 ||
          !captured || captured.state !== 3 ||
          !native || typeof native.arm !== 'function') return false;
      if (nativePrepared) return true;
      if (!native.arm({nonce: nonce})) return false;
      nativePrepared = true;
      return true;
    } catch (_) { return false; }
  }
  function switchToNative() {
    if (!prepareNative() || !nativePrepared) return false;
    try {
      disarm();
      return true;
    } catch (_) { return false; }
  }

  function status() {
    return {armed: armed, ready: ready(false), presses: presses,
      submissions: submissions, rejected: rejected, errors: errors};
  }

  Object.defineProperty(root, 'KfcLegacyRuntimeSearch', {
    value: Object.freeze({arm: arm, press: press,
      disarm: disarm, prepareNative: prepareNative,
      switchToNative: switchToNative, status: status}),
    configurable: false, writable: false
  });
})(typeof globalThis === 'object' ? globalThis : this);
