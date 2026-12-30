/* Install intent bridge for a runtime-discovered legacy BGS Store.
 * This script only observes an exact local CTA action and emits the
 * epoch-bound intent marker. The native channel, current UI scene, physical
 * Cross edge, authenticated projection, and helper authorize the install.
 */
(function (root) {
  'use strict';
  if (!root || root.__kfcStoreRuntimeFamilyActionCandidateV1 !== true ||
      root.KfcLegacyRuntimeInstall) return;

  var PRODUCT = /^KF0000-KFCB00000_00-[0-9A-F]{16}$/;
  var HEX32 = /^[0-9a-f]{32}$/;
  var HEX16 = /^[0-9a-f]{16}$/;
  var allowed = null, confirmationProducts = null, detailProducts = null;
  var capability = '', epochHex = '', statusNonce = '';
  var readyReported = false, stopped = false, pending = '', pendingKind = '';
  var pendingSince = 0, sequence = '0000000000000000';
  var pendingSequence = '', nativeStatus = null;
  var lastNativeAt = 0, lastMatch = '', lastMatchAt = 0;
  var timer = null, pendingTimer = null;
  var requestGeneration = 0, polling = false, polls = 0;
  var armTimer = null, armGeneration = 0, armPolling = false;
  var armPolls = 0, armAccepted = 0, armRejected = 0;
  var armStartedAt = 0, statusStartedAt = 0;
  var readyTimer = null, readyAttempts = 0;
  var accepted = 0, rejected = 0, emitted = 0, refreshes = 0;
  var pollErrors = 0, pollTimeouts = 0, remounts = 0;
  var lastMounted = '', lastMountedAt = 0;
  var retryProduct = '';

  function noteStatus() {
    try {
      var reporter = root.__kfcStoreRuntimeFamilyStatusV1;
      if (reporter && typeof reporter.action === 'function')
        reporter.action();
    } catch (_) {}
  }

  function own(value, key) {
    if (!value || (typeof value !== 'object' && typeof value !== 'function'))
      return undefined;
    try {
      var descriptor = Object.getOwnPropertyDescriptor(value, key);
      return descriptor && Object.prototype.hasOwnProperty.call(
        descriptor, 'value') ? descriptor.value : undefined;
    } catch (_) { return undefined; }
  }
  function object(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }
  function copy(value) { return JSON.parse(JSON.stringify(value)); }
  function nextSequence(value) {
    // Keep all 64 bits of the native replay counter without JS Number loss.
    var digits = value.split('');
    for (var i = digits.length - 1; i >= 0; --i) {
      var digit = parseInt(digits[i], 16);
      if (digit < 15) {
        digits[i] = (digit + 1).toString(16);
        return digits.join('');
      }
      digits[i] = '0';
    }
    return '';
  }
  function clearPendingTimer() {
    if (pendingTimer !== null) try { root.clearTimeout(pendingTimer); }
      catch (_) {}
    pendingTimer = null;
  }
  function markUnconfirmed(product, pressSequence) {
    pendingTimer = null;
    if (stopped || pending !== product || pendingKind !== 'queue' ||
        pendingSequence !== pressSequence) return;
    var state = root.__kfcStoreInstallStateV1;
    if (!object(state) || state.pendingProductId !== product) return;
    state.pendingPhase = 'unconfirmed';
    refresh(product);
    replaceMounted(product, false);
    noteStatus();
  }
  function link(value) {
    return typeof value === 'string' ? value :
      object(value) && value.type === 'EMS_VIEW' &&
      typeof value.id === 'string' ? 'EMS_VIEW:' + value.id : '';
  }
  function overlay() {
    var full = root.KfcFullOverlay, adapter = root.__kfcStoreFetchAdapterV1;
    try {
      return full && adapter && full.status().active === true &&
        adapter.status().installed === true &&
        adapter.status().detailViewsEnabled === true ?
        {full: full, adapter: adapter} : null;
    } catch (_) { return null; }
  }
  function service() {
    try {
      var bgs = root.KfcDynamicBgsExperience;
      var roles = bgs && typeof bgs.roles === 'function' ? bgs.roles() : null;
      var nav = roles && roles.roles && roles.roles.navigation;
      if (!roles || roles.state !== 2 || !nav) return null;
      var exports = nav.exports;
      var found = own(exports, 'NavigationService') || own(exports, 'default');
      return found && typeof own(found, 'navigate') === 'function' &&
        typeof own(found, 'getCurrentRoute') === 'function' &&
        own(found, 'navigatorRef') ? found : null;
    } catch (_) { return null; }
  }
  function routeFrom(found) {
    if (!found) return null;
    try {
      var current = Reflect.apply(found.getCurrentRoute, found, []);
      return current && current.routeName === 'StandaloneView' &&
        typeof current.key === 'string' && current.key.length > 0 &&
        current.key.length <= 100 && current.params ?
        {service: found, route: current, link: link(current.params.link)} :
        null;
    } catch (_) { return null; }
  }
  function route() { return routeFrom(service()); }
  function pinnedService() {
    var companions = root.KfcLegacyCompanions;
    return companions && typeof companions.navigationService === 'function' ?
      companions.navigationService() : undefined;
  }
  function readOnlyRoute() {
    var pinned = pinnedService();
    // Cold startup and other Store families can still use discovery. A
    // previously pinned handle that has become invalid returns null and
    // refuses the read-only UI refresh instead of selecting another role.
    return routeFrom(pinned === undefined ? service() : pinned);
  }
  function mountedDetailProduct(current) {
    if (arguments.length === 0) current = route();
    if (!current || !detailProducts ||
        typeof current.link !== 'string') return '';
    var product = detailProducts[current.link];
    return product && allowed && allowed[product] && exactLocal(product) ?
      product : '';
  }
  function mountedConfirmationProduct(current) {
    if (arguments.length === 0) current = route();
    if (!current || !confirmationProducts ||
        typeof current.link !== 'string' ||
        current.link.slice(0, 9) !== 'EMS_VIEW:') return '';
    var product = confirmationProducts[current.link.slice(9)];
    return product && allowed && allowed[product] && exactLocal(product) ?
      product : '';
  }
  function queuePosition(value, product) {
    if (!object(value) || !Array.isArray(value.queue)) return 0;
    for (var i = 0; i < value.queue.length; ++i)
      if (object(value.queue[i]) && value.queue[i].productId === product &&
          value.queue[i].position === i + 1) return i + 1;
    return 0;
  }
  function actionSurfaceChanged(prior, next) {
    // The cold Store caches every detail before the first native status can
    // arrive. A change from Install to Add to queue (or back) affects all
    // product pages, even though progress updates affect only one product.
    if (!prior || prior.state !== next.state ||
        prior.productId !== next.productId ||
        prior.queueOpen !== next.queueOpen) return true;
    var lists = ['queue', 'completedProductIds',
      'reinstallableProductIds'];
    for (var i = 0; i < lists.length; ++i) {
      var before = prior[lists[i]], after = next[lists[i]];
      if (before.length !== after.length) return true;
      for (var j = 0; j < before.length; ++j) {
        var oldId = i === 0 ? before[j].productId : before[j];
        var newId = i === 0 ? after[j].productId : after[j];
        if (oldId !== newId) return true;
      }
    }
    return false;
  }
  function authorized(product) {
    var account = root.__kfcStoreAccountStateV1;
    var now = Date.now();
    if (!allowed || !allowed[product] || !readyReported || !statusNonce ||
        !object(account) || account.state !== 'signed_in' || pending ||
        !nativeStatus || now < lastNativeAt || now - lastNativeAt > 5000 ||
        queuePosition(nativeStatus, product) ||
        nativeStatus.productId === product &&
          ['accepted', 'transferring', 'finalizing'].indexOf(
            nativeStatus.state) >= 0 ||
        Array.isArray(nativeStatus.completedProductIds) &&
          nativeStatus.completedProductIds.indexOf(product) >= 0 &&
          (!Array.isArray(nativeStatus.reinstallableProductIds) ||
           nativeStatus.reinstallableProductIds.indexOf(product) < 0))
      return '';
    if (nativeStatus.queueOpen === true &&
        ['ready', 'completed', 'failed'].indexOf(nativeStatus.state) >= 0)
      return 'install';
    if (nativeStatus.queueOpen === true &&
        ['accepted', 'transferring', 'finalizing'].indexOf(
          nativeStatus.state) >= 0 &&
        Array.isArray(nativeStatus.queue) &&
        nativeStatus.queue.length < 64) return 'queue';
    return '';
  }
  function exactLocal(product) {
    var context = overlay();
    if (!context || !PRODUCT.test(product) ||
        !context.adapter.isSyntheticProductId(product)) return false;
    try {
      return context.adapter.syntheticDetailViewId(product) ===
          context.full.detailViewId(product) &&
        typeof context.full.confirmationViewId(product) === 'string';
    } catch (_) { return false; }
  }
  function confirmationProduct(action) {
    if (stopped || !object(action) || action.type !== 'NAVIGATE' ||
        action.targetType !== 'EMS_VIEW' ||
        typeof action.target !== 'string' || !allowed ||
        !confirmationProducts) return null;
    var product = confirmationProducts[action.target];
    return product && allowed[product] && exactLocal(product) ? product : null;
  }
  function retryConfirmationStatus(product) {
    if (!product || !allowed || !allowed[product] ||
        !exactLocal(product)) return false;
    // The committed view may contain a CTA from an earlier native status.
    // A refused press must never follow its ordinary EMS_VIEW link. Request
    // fresh read-only status here; do not dispatch navigation while the
    // Store's original action callback remains on the stack.
    retryProduct = product;
    schedule(0);
    return true;
  }
  function match(action) {
    var product = confirmationProduct(action);
    if (!product) return null;
    var current = route();
    if (!current) return null;
    var context = overlay();
    if (!context) return null;
    if (current.link !== 'EMS_VIEW:' +
        context.full.detailViewId(product) ||
        !exactLocal(product) || !authorized(product)) return null;
    lastMatch = product;
    lastMatchAt = Date.now();
    return product;
  }
  function refresh(product) {
    try {
      var cold = root.KfcColdBgsSeed;
      if (!cold || typeof cold.refreshPublicViews !== 'function') return false;
      var changed = product ? cold.refreshPublicViews(product) :
        cold.refreshPublicViews();
      if (changed) ++refreshes;
      return changed;
    } catch (_) { return false; }
  }
  function replaceMounted(product, progress) {
    var current = route(), context = overlay();
    if (!current || !context || !exactLocal(product)) return false;
    var detail = 'EMS_VIEW:' + context.full.detailViewId(product);
    var confirmation = 'EMS_VIEW:' +
      context.full.confirmationViewId(product);
    if (current.link !== detail && current.link !== confirmation) return false;
    var navigator = current.service.navigatorRef &&
      current.service.navigatorRef.current;
    if (!navigator || typeof navigator.dispatch !== 'function') return false;
    var target = progress && current.link === detail ? confirmation :
      current.link;
    var now = Date.now();
    var phase = root.__kfcStoreInstallStateV1 || {};
    var signature = product + ':' + target + ':' + phase.state + ':' +
      phase.progress + ':' + phase.pendingPhase + ':' +
      queuePosition(phase, product);
    if (signature === lastMounted ||
        phase.state === 'transferring' && lastMountedAt &&
        now - lastMountedAt < 3000) return true;
    var params = {link: target, isInternalDeeplink: true};
    if (current.route.params.exitOnBack === true) params.exitOnBack = true;
    try {
      if (Reflect.apply(navigator.dispatch, navigator,
        [{type: 'Navigation/REPLACE', key: current.route.key,
          routeName: 'StandaloneView', params: params,
          immediate: true}]) === false) return false;
      lastMounted = signature; lastMountedAt = now;
      ++remounts;
      noteStatus();
      return true;
    } catch (_) { return false; }
  }
  function dispatch(product) {
    var now = Date.now();
    if (stopped || product !== lastMatch || !lastMatchAt ||
        now < lastMatchAt || now - lastMatchAt > 250 ||
        !exactLocal(product)) return false;
    lastMatch = ''; lastMatchAt = 0;
    var current = route(), context = overlay();
    var kind = authorized(product);
    if (!current || !context || !kind ||
        current.link !== 'EMS_VIEW:' +
          context.full.detailViewId(product)) return false;
    var next = nextSequence(sequence);
    if (!next) return false;
    var marker = 'kfcsi3|' + capability + '|' + product.slice(-16) +
      '|' + next;
    if (!root.console || typeof root.console.warn !== 'function')
      return false;
    try { root.console.warn(marker); }
    catch (_) { return false; }
    sequence = pendingSequence = next;
    pending = product; pendingKind = kind; pendingSince = now;
    clearPendingTimer();
    if (kind === 'queue' && typeof root.setTimeout === 'function')
      pendingTimer = root.setTimeout(function () {
        markUnconfirmed(product, next);
      }, 30000);
    root.__kfcStoreInstallStateV1 = kind === 'queue' ?
      {state: nativeStatus.state, productId: nativeStatus.productId,
        progress: nativeStatus.progress, bytes: nativeStatus.bytes,
        total: nativeStatus.total, queueOpen: nativeStatus.queueOpen,
        queue: copy(nativeStatus.queue),
        completedProductIds: nativeStatus.completedProductIds.slice(),
        reinstallableProductIds: nativeStatus.reinstallableProductIds.slice(),
        failedQueueItems: copy(nativeStatus.failedQueueItems || []),
        pendingProductId: product, pendingKind: 'queue',
        pendingPhase: 'submitting'} :
      {state: 'dispatching', productId: product, queueOpen: false,
        queue: []};
    ++emitted;
    refresh(product);
    replaceMounted(product, false);
    // The idle status timer may still be three seconds away. A native press
    // has just been emitted, so request its read-only receipt on the next
    // tick instead of leaving Add to queue waiting for that idle timer.
    schedule(0);
    return true;
  }
  function armShapeAndNativeConfirmation(options) {
    if (stopped || allowed || !object(options) ||
        options.shapeAndNativeConfirmationVerified !== true ||
        !HEX32.test(options.capability) || !HEX16.test(options.epochHex) ||
        !Array.isArray(options.productIds) ||
        options.productIds.length < 1 || options.productIds.length > 1000)
      return false;
    var ids = Object.create(null), confirmations = Object.create(null);
    var details = Object.create(null);
    for (var i = 0; i < options.productIds.length; ++i) {
      var product = options.productIds[i];
      if (!PRODUCT.test(product) || ids[product] || !exactLocal(product))
        return false;
      var target = root.KfcFullOverlay.confirmationViewId(product);
      if (typeof target !== 'string' || confirmations[target]) return false;
      var detail = root.KfcFullOverlay.detailViewId(product);
      var detailLink = 'EMS_VIEW:' + detail;
      if (typeof detail !== 'string' || details[detailLink]) return false;
      ids[product] = true;
      confirmations[target] = product;
      details[detailLink] = product;
    }
    allowed = ids;
    confirmationProducts = confirmations;
    detailProducts = details;
    capability = options.capability;
    epochHex = options.epochHex;
    if (!reportReady()) scheduleReady();
    return true;
  }
  function scheduleReady() {
    if (stopped || !allowed || readyReported || readyTimer !== null ||
        readyAttempts >= 120 || typeof root.setTimeout !== 'function') return;
    readyTimer = root.setTimeout(function () {
      readyTimer = null;
      ++readyAttempts;
      if (!reportReady()) scheduleReady();
    }, 250);
  }
  function reportReady() {
    if (readyReported) return true;
    var companions = root.KfcLegacyCompanions;
    var roles = companions && typeof companions.status === 'function' ?
      companions.status().roles : null;
    if (!roles || !roles.actions || !overlay() || !allowed ||
        !root.console || typeof root.console.warn !== 'function')
      return false;
    try { root.console.warn('kfcir1|' + capability + '|' + epochHex); }
    catch (_) { return false; }
    readyReported = true;
    if (readyTimer !== null) try { root.clearTimeout(readyTimer); }
      catch (_) {}
    readyTimer = null;
    if (statusNonce) schedule(0);
    return true;
  }
  function setStatusNonce(value) {
    if (stopped || !HEX32.test(value) ||
        statusNonce && statusNonce !== value) return false;
    statusNonce = value;
    if (allowed) {
      if (!readyReported) reportReady();
      if (readyReported) schedule(0);
    } else scheduleArm(0);
    return true;
  }
  function validAccountArm(value) {
    var fields = ['v', 'revision', 'mode', 'usernameEntered',
      'passwordEntered', 'confirmEntered', 'signedOut', 'phase', 'message',
      'account', 'installArm', 'queue'];
    if (!object(value) || Object.keys(value).length !== fields.length ||
        fields.some(function (key) {
          return !Object.prototype.hasOwnProperty.call(value, key);
        }) || value.v !== 1 ||
        !Number.isInteger(value.revision) || value.revision < 0 ||
        value.revision > 4294967295 ||
        ['sign_in', 'register'].indexOf(value.mode) < 0 ||
        typeof value.usernameEntered !== 'boolean' ||
        typeof value.passwordEntered !== 'boolean' ||
        typeof value.confirmEntered !== 'boolean' ||
        typeof value.signedOut !== 'boolean' ||
        typeof value.phase !== 'string' || value.phase.length > 32 ||
        typeof value.message !== 'string' || value.message.length > 256 ||
        !object(value.account) ||
        value.account.state !== 'signed_in' ||
        Object.keys(value.account).some(function (key) {
          return key !== 'state' && key !== 'consoleId';
        }) ||
        value.account.consoleId !== undefined &&
          (typeof value.account.consoleId !== 'string' ||
           !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(
             value.account.consoleId)) ||
        !object(value.installArm) ||
        Object.keys(value.installArm).length !== 4 ||
        value.installArm.v !== 1 ||
        !HEX32.test(value.installArm.capability) ||
        !HEX16.test(value.installArm.epochHex) ||
        !Array.isArray(value.installArm.productIds) ||
        value.installArm.productIds.length < 1 ||
        value.installArm.productIds.length > 1000) return false;
    var local = root.__kfcStoreAccountStateV1;
    if (!object(local) || local.state !== 'signed_in' ||
        value.account.consoleId !== undefined &&
        local.consoleId !== value.account.consoleId) return false;
    var seen = Object.create(null);
    for (var i = 0; i < value.installArm.productIds.length; ++i) {
      var id = value.installArm.productIds[i];
      if (typeof id !== 'string' || !PRODUCT.test(id) || seen[id])
        return false;
      seen[id] = true;
    }
    return true;
  }
  function applyAccountArm(value) {
    if (!statusNonce || allowed || !validAccountArm(value)) return false;
    var grant = value.installArm;
    if (!armShapeAndNativeConfirmation({
      shapeAndNativeConfirmationVerified: true,
      capability: grant.capability, epochHex: grant.epochHex,
      productIds: grant.productIds
    })) return false;
    ++armAccepted;
    noteStatus();
    if (armTimer !== null) try { root.clearTimeout(armTimer); }
      catch (_) {}
    armTimer = null;
    return true;
  }
  function scheduleArm(delay) {
    if (stopped || allowed || !statusNonce || armTimer !== null ||
        typeof root.setTimeout !== 'function' || armPolls >= 7200) return;
    armTimer = root.setTimeout(pollArm, delay);
  }
  function armRetryDelay() {
    var age = Date.now() - armStartedAt;
    return !armAccepted && armPolls <= 3 && age >= 0 && age <= 15000 ?
      500 : 3000;
  }
  function pollArm() {
    armTimer = null;
    if (stopped || allowed || !statusNonce || armPolling ||
        typeof root.fetch !== 'function') return;
    ++armPolls;
    if (!armStartedAt) armStartedAt = Date.now();
    armPolling = true;
    var generation = ++armGeneration, controller = null;
    var options = {method: 'GET', credentials: 'omit', cache: 'no-store'};
    if (typeof root.AbortController === 'function') try {
      controller = new root.AbortController(); options.signal = controller.signal;
    } catch (_) { controller = null; }
    var timeout = root.setTimeout(function () {
      if (generation !== armGeneration) return;
      ++armGeneration; armPolling = false;
      if (controller) try { controller.abort(); } catch (_) {}
      scheduleArm(armRetryDelay());
    }, 2500);
    function settled() {
      if (generation !== armGeneration) return false;
      root.clearTimeout(timeout); armPolling = false; return true;
    }
    try {
      root.fetch('http://127.0.0.1:19183/kfc-store-account/v1/' +
        statusNonce, options).then(function (response) {
        if (!response || response.status !== 200 ||
            typeof response.json !== 'function') throw Error('install-arm');
        return response.json();
      }).then(function (value) {
        if (!settled()) return;
        if (!value || value.installArm !== null &&
            !applyAccountArm(value)) ++armRejected;
        scheduleArm(armRetryDelay());
      }, function () {
        if (!settled()) return;
        scheduleArm(armRetryDelay());
      });
    } catch (_) {
      if (settled()) scheduleArm(armRetryDelay());
    }
  }
  function validNativeStatus(value) {
    if (!object(value) || value.v !== 1 ||
        Object.keys(value).length !==
          10 + (Object.prototype.hasOwnProperty.call(value,
            'pressReceipt') ? 1 : 0) +
          (Object.prototype.hasOwnProperty.call(value,
            'failedQueueItems') ? 1 : 0) ||
        ['unavailable', 'ready', 'dispatching', 'accepted',
          'transferring', 'finalizing', 'completed', 'failed',
          'uncertain'].indexOf(value.state) < 0 ||
        typeof value.productId !== 'string' ||
        value.productId && !allowed[value.productId] ||
        !Number.isInteger(value.progress) || value.progress < 0 ||
        value.progress > 100 || !Number.isSafeInteger(value.bytes) ||
        value.bytes < 0 || !Number.isSafeInteger(value.total) ||
        value.total < value.bytes || typeof value.queueOpen !== 'boolean' ||
        !Array.isArray(value.queue) || value.queue.length > 64 ||
        !Array.isArray(value.completedProductIds) ||
        value.completedProductIds.length > 32 ||
        !Array.isArray(value.reinstallableProductIds) ||
        value.reinstallableProductIds.length > 32) return false;
    var seen = Object.create(null), i, item;
    for (i = 0; i < value.queue.length; ++i) {
      item = value.queue[i];
      if (!object(item) || Object.keys(item).length !== 2 ||
          !allowed[item.productId] || item.position !== i + 1 ||
          seen[item.productId]) return false;
      seen[item.productId] = true;
    }
    seen = Object.create(null);
    for (i = 0; i < value.completedProductIds.length; ++i) {
      item = value.completedProductIds[i];
      if (!allowed[item] || seen[item]) return false;
      seen[item] = true;
    }
    if (!Array.isArray(value.reinstallableProductIds) ||
        value.reinstallableProductIds.some(function (id) {
          return !allowed[id] || !seen[id];
        })) return false;
    if (Object.prototype.hasOwnProperty.call(value, 'failedQueueItems')) {
      if (!Array.isArray(value.failedQueueItems) ||
          value.failedQueueItems.length > 16) return false;
      for (i = 0; i < value.failedQueueItems.length; ++i) {
        item = value.failedQueueItems[i];
        if (!object(item) || Object.keys(item).length !== 3 ||
            !HEX16.test(item.sequence) || !allowed[item.productId] ||
            ['account_changed', 'native_state_changed', 'product_absent',
              'title_or_scene_changed', 'native_rejected'].indexOf(
                item.reason) < 0) return false;
      }
    }
    if (Object.prototype.hasOwnProperty.call(value, 'pressReceipt') &&
        value.pressReceipt !== null) {
      var receipt = value.pressReceipt;
      if (!object(receipt) || Object.keys(receipt).length !== 2 ||
          !HEX16.test(receipt.sequence) ||
          ['queued', 'rejected'].indexOf(receipt.state) < 0) return false;
    }
    return true;
  }
  function applyNativeStatus(value) {
    if (!allowed || !readyReported || !statusNonce ||
        !validNativeStatus(value)) {
      ++rejected;
      if (rejected === 1 || rejected % 16 === 0) noteStatus();
      return false;
    }
    var account = root.__kfcStoreAccountStateV1;
    if (!object(account) || account.state !== 'signed_in') {
      nativeStatus = null;
      retryProduct = '';
      root.__kfcStoreInstallStateV1 = {state: 'unavailable'};
      ++rejected;
      if (rejected === 1 || rejected % 16 === 0) noteStatus();
      return false;
    }
    var previousState = nativeStatus && nativeStatus.state;
    var refreshAllDetails = actionSurfaceChanged(nativeStatus, value);
    // Store deep links can create a new Elysion executor while the native
    // press channel keeps its epoch and replay counter. Resume from the
    // validated native receipt before another exact local press is emitted.
    var latestReceipt = value.pressReceipt;
    if (object(latestReceipt) && latestReceipt.sequence > sequence)
      sequence = latestReceipt.sequence;
    nativeStatus = copy(value);
    lastNativeAt = Date.now();
    var state = {state: value.state, productId: value.productId,
      progress: value.progress, bytes: value.bytes, total: value.total,
      queueOpen: value.queueOpen, queue: copy(value.queue),
      completedProductIds: value.completedProductIds.slice(),
      reinstallableProductIds: value.reinstallableProductIds.slice(),
      failedQueueItems: copy(value.failedQueueItems || [])};
    if (value.state === 'ready') state.untilMs = lastNativeAt + 5000;
    var requested = pending;
    if (requested) {
      var acceptedPress = value.productId === requested &&
          ['accepted', 'transferring', 'finalizing', 'completed',
            'failed', 'uncertain'].indexOf(value.state) >= 0 ||
        queuePosition(value, requested) > 0;
      var receipt = value.pressReceipt;
      var receiptMatch = object(receipt) && receipt.sequence ===
        pendingSequence;
      var failedQueue = (value.failedQueueItems || []).some(function (item) {
        return item.productId === requested && item.sequence ===
          pendingSequence;
      });
      if (acceptedPress || receiptMatch && receipt.state === 'rejected' ||
          failedQueue) {
        pending = pendingKind = pendingSequence = ''; pendingSince = 0;
        clearPendingTimer();
        if (!acceptedPress) state.rejectedProductId = requested;
      } else if (pendingKind === 'queue') {
        state.pendingProductId = requested;
        state.pendingKind = 'queue';
        state.pendingPhase = lastNativeAt - pendingSince >= 30000 ?
          'unconfirmed' : 'submitting';
      } else {
        state.state = lastNativeAt - pendingSince >= 30000 ?
          'uncertain' : 'dispatching';
        state.productId = requested;
        delete state.untilMs;
      }
    }
    root.__kfcStoreInstallStateV1 = state;
    ++accepted;
    if (accepted === 1 || previousState !== value.state ||
        accepted % 16 === 0) noteStatus();
    var affected = requested || value.productId;
    // One verified route snapshot is enough for this native status response.
    // A second full role discovery on the same Store JS turn cannot add proof.
    var currentRoute = readOnlyRoute();
    var mounted = mountedDetailProduct(currentRoute);
    var mountedConfirmation = mounted ? '' :
      mountedConfirmationProduct(currentRoute);
    var affectedMounted = affected &&
      (mounted === affected || mountedConfirmation === affected);
    var retryMounted = retryProduct && retryProduct === mounted;
    retryProduct = '';
    if (retryMounted) {
      // The previous render can have the same native phase while its proof
      // has expired. Permit one repaint only after a fresh native response.
      lastMounted = ''; lastMountedAt = 0;
    }
    if (refreshAllDetails) refresh();
    // Native progress changes every status tick. While the user browses the
    // catalog, keep its cached experience intact; the next status poll will
    // refresh a detail or progress view after that exact route is mounted.
    else if (affectedMounted) refresh(affected);
    if (retryMounted && mounted !== affected && !refreshAllDetails)
      refresh(mounted);
    if (affectedMounted && exactLocal(affected)) {
      var progress = value.productId === affected &&
        ['accepted', 'transferring', 'finalizing', 'completed',
          'failed', 'uncertain'].indexOf(value.state) >= 0;
      replaceMounted(affected, progress);
    }
    // A second game's already-mounted detail also needs its cached action
    // repainted when the global queue gate changes. Keep progress remounts
    // scoped to the active game on ordinary status ticks.
    if (refreshAllDetails && mounted && mounted !== affected)
      replaceMounted(mounted, false);
    else if (retryMounted && mounted !== affected)
      replaceMounted(mounted, false);
    return true;
  }
  function clearTimer() {
    if (timer !== null) try { root.clearTimeout(timer); } catch (_) {}
    timer = null;
  }
  function schedule(delay) {
    if (stopped || !allowed || !readyReported || !statusNonce ||
        !root.setTimeout ||
        polls >= 7200) return;
    clearTimer();
    timer = root.setTimeout(poll, delay);
  }
  function statusRetryDelay() {
    if (pending) return 1000;
    var age = Date.now() - statusStartedAt;
    return !accepted && polls <= 3 && age >= 0 && age <= 15000 ?
      500 : 3000;
  }
  function statusSuccessDelay() {
    if (pending) return 1000;
    // The runtime-family Store needs a fresh native admission proof when a
    // different detail opens during an active transfer. The display refresh
    // above is route-scoped, so this faster read-only poll does not rebuild
    // the catalog on every transfer tick.
    if (root.__kfcStoreRuntimeFamilyActionCandidateV1 === true &&
        nativeStatus && ['accepted', 'transferring', 'finalizing'].indexOf(
          nativeStatus.state) >= 0) return 1000;
    return 3000;
  }
  function poll() {
    timer = null;
    if (stopped || !allowed || !statusNonce || polling ||
        typeof root.fetch !== 'function') return;
    ++polls;
    if (!statusStartedAt) statusStartedAt = Date.now();
    polling = true;
    var generation = ++requestGeneration;
    var controller = null;
    var options = {method: 'GET', credentials: 'omit', cache: 'no-store'};
    if (typeof root.AbortController === 'function') try {
      controller = new root.AbortController(); options.signal = controller.signal;
    } catch (_) { controller = null; }
    var timeout = root.setTimeout(function () {
      if (generation !== requestGeneration) return;
      ++requestGeneration; polling = false;
      ++pollTimeouts;
      if (pollTimeouts === 1 || pollTimeouts % 16 === 0) noteStatus();
      if (controller) try { controller.abort(); } catch (_) {}
      schedule(statusRetryDelay());
    }, 2500);
    function settled() {
      if (generation !== requestGeneration) return false;
      root.clearTimeout(timeout); polling = false; return true;
    }
    try {
      root.fetch('http://127.0.0.1:19183/kfc-store-install/v1/' +
        statusNonce, options).then(function (response) {
        if (!response || response.status !== 200 ||
            typeof response.json !== 'function') throw Error('install-status');
        return response.json();
      }).then(function (value) {
        if (!settled()) return;
        applyNativeStatus(value);
        schedule(statusSuccessDelay());
      }, function () {
        if (!settled()) return;
        ++pollErrors;
        if (pollErrors === 1 || pollErrors % 16 === 0) noteStatus();
        schedule(statusRetryDelay());
      });
    } catch (_) {
      if (settled()) {
        ++pollErrors;
        if (pollErrors === 1 || pollErrors % 16 === 0) noteStatus();
        schedule(statusRetryDelay());
      }
    }
  }
  function uninstall() {
    stopped = true; clearTimer(); clearPendingTimer(); ++requestGeneration;
    ++armGeneration; armPolling = false;
    if (armTimer !== null) try { root.clearTimeout(armTimer); }
      catch (_) {}
    armTimer = null;
    if (readyTimer !== null) try { root.clearTimeout(readyTimer); }
      catch (_) {}
    readyTimer = null;
    allowed = confirmationProducts = detailProducts = null;
    capability = epochHex = statusNonce = '';
    readyReported = false; pending = pendingKind = pendingSequence = '';
    nativeStatus = null;
    retryProduct = '';
    lastMatch = ''; lastMatchAt = 0;
    if (root.__kfcStoreLegacyInstallActionV1 === api)
      try { delete root.__kfcStoreLegacyInstallActionV1; } catch (_) {}
    if (root.__kfcStoreInstallPressObserverV1 === api)
      try { delete root.__kfcStoreInstallPressObserverV1; } catch (_) {}
    if (root.KfcLegacyRuntimeInstall === api)
      try { delete root.KfcLegacyRuntimeInstall; } catch (_) {}
  }
  function navigationMask(found) {
    var mask = 0;
    try {
      if (found) {
        mask |= 1;
        if (typeof own(found, 'getCurrentRoute') === 'function') mask |= 2;
        var ref = own(found, 'navigatorRef');
        if (ref && ref.current) {
          mask |= 4;
          if (typeof ref.current.dispatch === 'function') mask |= 8;
        }
        if (mask & 2) {
          var current = Reflect.apply(found.getCurrentRoute, found, []);
          if (current && current.routeName === 'StandaloneView' &&
              typeof current.key === 'string' && current.key.length > 0 &&
              current.key.length <= 100 && current.params &&
              /^EMS_VIEW:[0-9a-f-]{36}$/i.test(link(current.params.link)))
            mask |= 16;
        }
      }
    } catch (_) {}
    if (allowed) mask |= 32;
    if (readyReported) mask |= 64;
    if (statusNonce) mask |= 128;
    return mask;
  }
  function status() {
    // This is diagnostic telemetry, not install authorization. Use the
    // companion's already verified navigation pin so reporting cannot run a
    // full module-cache classifier on the Store navigation thread.
    var found = pinnedService();
    if (found === undefined) found = service();
    var current = routeFrom(found);
    return {state: stopped ? 'stopped' : readyReported ? 'ready' :
      allowed ? 'armed' : 'idle', statusNonceReady: !!statusNonce,
      navigationMask: navigationMask(found),
      pending: !!pending, accepted: accepted, rejected: rejected,
      emitted: emitted, refreshes: refreshes, polls: polls,
      pollErrors: pollErrors, pollTimeouts: pollTimeouts,
      remounts: remounts,
      nativeState: nativeStatus && nativeStatus.state || '',
      nativeFresh: !!nativeStatus && lastNativeAt > 0 &&
        Date.now() >= lastNativeAt && Date.now() - lastNativeAt <= 5000,
      mountedDetail: !!mountedDetailProduct(current),
      armPolls: armPolls, armAccepted: armAccepted,
      armRejected: armRejected,
      queueLength: nativeStatus && nativeStatus.queue ?
        nativeStatus.queue.length : 0};
  }
  var api = Object.freeze({match: match, dispatch: dispatch,
    confirmationProduct: confirmationProduct,
    retryConfirmationStatus: retryConfirmationStatus,
    armShapeAndNativeConfirmation: armShapeAndNativeConfirmation,
    setStatusNonce: setStatusNonce, applyNativeStatus: applyNativeStatus,
    uninstall: uninstall, status: status});
  root.KfcLegacyRuntimeInstall = api;
  root.__kfcStoreInstallPressObserverV1 = api;
  root.__kfcStoreLegacyInstallActionV1 = api;
})(typeof globalThis === 'object' ? globalThis : this);
