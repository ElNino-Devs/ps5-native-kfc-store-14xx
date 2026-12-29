/* Read-only public account, queue, and saved-state feed for a captured Store.
 * It never sends a product selection or enables a native action. */
(function (root) {
  'use strict';
  if (!root || root.__kfcStoreRuntimePublicFeedV1) return;
  var NONCE = /^[0-9a-f]{32}$/;
  var PRODUCT = /^KF0000-KFCB00000_00-[0-9A-F]{16}$/;
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  var PHASES = ['queued', 'downloading', 'installing', 'canceling',
    'submitted', 'completed', 'failed', 'canceled'];
  var active = false, nonce = '', timer = null, watchdog = null;
  var controller = null, pending = false, sequence = 0;
  var lastValue = '', lastAccount = '', lastSaved = '';
  var lastCartView = '', cartRepaintTimer = null, cartRepaints = 0;
  var needsRefresh = '';
  var polls = 0, accepted = 0, rejected = 0, refreshed = 0, errors = 0;
  var armedAt = 0, firstAcceptedMs = 0, firstAccepted = false;
  var coldFailures = 0;
  var logOwner = root.console, originalLog = logOwner && logOwner.log;
  function object(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }
  function integer(value, maximum) {
    return Number.isInteger(value) && value >= 0 && value <= maximum;
  }
  function own(value, key) {
    if (!value || (typeof value !== 'object' &&
        typeof value !== 'function')) return undefined;
    try {
      var descriptor = Object.getOwnPropertyDescriptor(value, key);
      return descriptor && Object.prototype.hasOwnProperty.call(
        descriptor, 'value') ? descriptor.value : undefined;
    } catch (_) { return undefined; }
  }
  function mountedCart() {
    try {
      var full = root.KfcFullOverlay;
      if (!full || typeof full.status !== 'function' ||
          full.status().active !== true ||
          typeof full.utilityViewIds !== 'function') return null;
      var cart = full.utilityViewIds().cart;
      if (cart !== '4b464355-544c-8000-8003-4b464355544c') return null;
      // The companion keeps this navigation export pinned to the active
      // Store loader. A public queue poll must not rescan every cached module
      // just to decide whether Cart needs repainting.
      var companions = root.KfcLegacyCompanions;
      var service = companions &&
        typeof companions.navigationService === 'function' ?
          companions.navigationService() : undefined;
      if (service === null) return null; // Active pin failed validation.
      if (service === undefined) {
        // Other Store families and an unfinished companion keep the original
        // dynamic lookup until a navigation pin is available.
        var bgs = root.KfcDynamicBgsExperience;
        var roles = bgs && typeof bgs.roles === 'function' ? bgs.roles() : null;
        var nav = roles && roles.roles && roles.roles.navigation;
        if (!roles || roles.state !== 2 || !nav) return null;
        var exports = nav.exports;
        service = own(exports, 'NavigationService') ||
          own(exports, 'default');
      }
      if (!service) return null;
      var currentRoute = own(service, 'getCurrentRoute');
      var navigatorRef = own(service, 'navigatorRef');
      if (typeof currentRoute !== 'function' || !navigatorRef) return null;
      var current = Reflect.apply(currentRoute, service, []);
      var target = current && current.params && current.params.link;
      var currentLink = typeof target === 'string' ? target :
        object(target) && target.type === 'EMS_VIEW' &&
        typeof target.id === 'string' ? 'EMS_VIEW:' + target.id : '';
      if (!current || current.routeName !== 'StandaloneView' ||
          typeof current.key !== 'string' || !current.key.length ||
          current.key.length > 100 ||
          currentLink !== 'EMS_VIEW:' + cart) return null;
      var navigator = navigatorRef.current;
      return navigator && typeof navigator.dispatch === 'function' ?
        {route: current, navigator: navigator, link: currentLink} : null;
    } catch (_) { return null; }
  }
  function repaintMountedCart() {
    var current = mountedCart();
    if (!active || !current || cartRepaintTimer !== null) return;
    var routeKey = current.route.key;
    // Run after the accepted fetch callback has finished replacing the BGS
    // cache. Never dispatch navigation from inside the fetch callback.
    cartRepaintTimer = root.setTimeout(function () {
      cartRepaintTimer = null;
      if (!active) return;
      var latest = mountedCart();
      var seed = root.KfcColdBgsSeed;
      if (!latest || latest.route.key !== routeKey || !seed ||
          typeof seed.cartViewSignature !== 'function' ||
          seed.cartViewSignature() !== lastCartView) return;
      var params = {link: latest.link, isInternalDeeplink: true};
      if (latest.route.params.exitOnBack === true) params.exitOnBack = true;
      try {
        if (Reflect.apply(latest.navigator.dispatch, latest.navigator,
          [{type: 'Navigation/REPLACE', key: routeKey,
            routeName: 'StandaloneView', params: params,
            immediate: true}]) !== false)
          cartRepaints = Math.min(cartRepaints + 1, 65535);
      } catch (_) { errors = Math.min(errors + 1, 65535); }
    }, 0);
  }
  function observeCartView() {
    var seed = root.KfcColdBgsSeed;
    if (!seed || typeof seed.cartViewSignature !== 'function') return;
    var signature = seed.cartViewSignature();
    if (!signature || signature === lastCartView) return;
    lastCartView = signature;
    repaintMountedCart();
  }
  function publicAccount(value) {
    if (!object(value) || Object.keys(value).length < 1 ||
        Object.keys(value).length > 2 ||
        ['signed_in', 'signed_out', 'pending', 'error'].indexOf(value.state) < 0)
      return false;
    var keys = Object.keys(value);
    if (keys.some(function (key) {
      return key !== 'state' && key !== 'consoleId';
    })) return false;
    return value.consoleId === undefined ||
      typeof value.consoleId === 'string' && UUID.test(value.consoleId);
  }
  function publicQueue(value) {
    if (value === null) return true;
    if (!object(value) || Object.keys(value).length !== 5 ||
        value.version !== 1 || typeof value.online !== 'boolean' ||
        typeof value.truncated !== 'boolean' ||
        !integer(value.unmappedCount, 1000) ||
        !Array.isArray(value.items) || value.items.length > 50) return false;
    return value.items.every(function (item) {
      return object(item) && Object.keys(item).length === 6 &&
        PRODUCT.test(item.productId || '') &&
        PHASES.indexOf(item.phase) >= 0 &&
        integer(item.bytes, Number.MAX_SAFE_INTEGER) &&
        integer(item.total, Number.MAX_SAFE_INTEGER) &&
        item.total >= item.bytes && integer(item.progress, 100) &&
        typeof item.stalled === 'boolean';
    });
  }
  function publicSaved(value) {
    if (value === null) return true;
    if (!object(value) || Object.keys(value).length !== 2 ||
        value.version !== 1 || !Array.isArray(value.items) ||
        value.items.length > 200) return false;
    var seen = Object.create(null);
    return value.items.every(function (id) {
      if (typeof id !== 'string' || !PRODUCT.test(id) || seen[id]) return false;
      seen[id] = true;
      return true;
    });
  }
  function valid(value) {
    return object(value) && Object.keys(value).length === 4 &&
      value.v === 1 && publicAccount(value.account) &&
      publicQueue(value.queue) && publicSaved(value.saved) &&
      (value.account.state === 'signed_in' ||
        value.queue === null && value.saved === null);
  }
  function emit() {
    if (typeof originalLog !== 'function') return;
    try { Reflect.apply(originalLog, logOwner,
      ['kfcpub1|' + [polls, accepted, rejected, refreshed, errors].join('|')]);
    } catch (_) {}
  }
  function clear() {
    if (timer !== null) root.clearTimeout(timer);
    if (watchdog !== null) root.clearTimeout(watchdog);
    timer = null; watchdog = null;
    if (controller) try { controller.abort(); } catch (_) {}
    controller = null;
  }
  function schedule(delay) {
    if (!active || timer !== null) return;
    timer = root.setTimeout(function () { timer = null; poll(); }, delay);
  }
  function retryDelay(usual) {
    // A cold Store has no account or install grant until this feed succeeds.
    // Keep recovery prompt for three failures, then resume the old backoff.
    if (!firstAccepted && coldFailures < 3) {
      ++coldFailures;
      return 500;
    }
    return usual;
  }
  function refresh() {
    if (!needsRefresh) return;
    try {
      var seed = root.KfcColdBgsSeed;
      // Queue progress changes often during a transfer. Only Cart reads the
      // public queue; account or saved-item changes still rebuild all of the
      // dependent views. Older seed helpers retain the full-refresh fallback.
      var method = seed && needsRefresh === 'queue' &&
        typeof seed.refreshQueueViews === 'function' ?
          seed.refreshQueueViews : seed && seed.refreshPublicViews;
      if (typeof method === 'function' &&
          Reflect.apply(method, seed, [])) {
        needsRefresh = '';
        refreshed = Math.min(refreshed + 1, 65535);
      }
    } catch (_) { errors = Math.min(errors + 1, 65535); }
  }
  function apply(value) {
    if (!valid(value)) return false;
    var next = JSON.stringify(value);
    if (next.length > 34 * 1024) return false;
    if (next !== lastValue) {
      var account = JSON.stringify(value.account);
      var saved = JSON.stringify(value.saved);
      if (account !== lastAccount || saved !== lastSaved)
        needsRefresh = 'all';
      else if (!needsRefresh)
        needsRefresh = 'queue';
      root.__kfcStoreAccountStateV1 = value.account;
      root.__kfcStoreQueueStateV1 = value.queue;
      root.__kfcStoreSavedStateV1 = value.saved;
      lastValue = next;
      lastAccount = account; lastSaved = saved;
    }
    refresh();
    observeCartView();
    if (!firstAccepted) {
      firstAccepted = true;
      firstAcceptedMs = Math.max(0, Math.min(3600000,
        Date.now() - armedAt));
    }
    accepted = Math.min(accepted + 1, 65535);
    if ((accepted & 3) === 1) emit();
    return true;
  }
  function poll() {
    if (!active || pending || typeof root.fetch !== 'function') return;
    pending = true;
    polls = Math.min(polls + 1, 65535);
    var current = ++sequence;
    controller = typeof root.AbortController === 'function' ?
      new root.AbortController() : null;
    watchdog = root.setTimeout(function () {
      if (!active || !pending || current !== sequence) return;
      if (controller) try { controller.abort(); } catch (_) {}
      controller = null; pending = false; ++sequence; watchdog = null;
      errors = Math.min(errors + 1, 65535); emit();
      schedule(retryDelay(5000));
    }, 2000);
    var options = {cache: 'no-store'};
    if (controller) options.signal = controller.signal;
    root.fetch('http://127.0.0.1:19183/kfc-store-public/v1/' + nonce,
        options).then(function (response) {
      if (!response || response.status !== 200 ||
          typeof response.text !== 'function') throw new Error('status');
      return response.text();
    }).then(function (body) {
      if (!active || current !== sequence) return;
      if (typeof body !== 'string' || body.length > 34 * 1024 ||
          !apply(JSON.parse(body))) {
        rejected = Math.min(rejected + 1, 65535); emit();
        schedule(retryDelay(3000));
      } else {
        schedule(3000);
      }
    }).catch(function () {
      if (!active || current !== sequence) return;
      errors = Math.min(errors + 1, 65535); emit();
      schedule(retryDelay(5000));
    }).then(function () {
      if (current !== sequence) return;
      pending = false;
      if (watchdog !== null) root.clearTimeout(watchdog);
      watchdog = null; controller = null;
    });
  }
  function arm(value) {
    if (!value || !NONCE.test(value.nonce) ||
        typeof root.fetch !== 'function' ||
        typeof root.setTimeout !== 'function' ||
        typeof root.clearTimeout !== 'function') return false;
    if (active) return nonce === value.nonce;
    nonce = value.nonce;
    armedAt = Date.now(); firstAcceptedMs = 0; firstAccepted = false;
    coldFailures = 0;
    active = true;
    schedule(250);
    return true;
  }
  function stop() {
    active = false; ++sequence; pending = false; clear();
    if (cartRepaintTimer !== null) root.clearTimeout(cartRepaintTimer);
    cartRepaintTimer = null; lastCartView = '';
    nonce = ''; lastValue = ''; lastAccount = ''; lastSaved = '';
    needsRefresh = '';
  }
  function status() {
    return {active: active, polls: polls, accepted: accepted,
      rejected: rejected, refreshed: refreshed, errors: errors,
      firstAcceptedMs: firstAcceptedMs, coldFailures: coldFailures,
      cartRepaints: cartRepaints};
  }
  Object.defineProperty(root, '__kfcStoreRuntimePublicFeedV1', {
    value: Object.freeze({arm: arm, stop: stop, status: status}),
    configurable: false, writable: false
  });
})(typeof globalThis === 'object' ? globalThis : this);
