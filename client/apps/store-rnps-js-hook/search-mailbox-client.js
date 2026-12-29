/* Optional fallback for native Search query delivery. The Store JS executor
 * polls a nonce-bound loopback mailbox only after its Search button is pressed.
 * Do not load until the local mailbox fetch path is verified on console. */
(function (root) {
  'use strict';
  var slot = '__kfcStoreSearchMailboxClientV1';
  if (!root || root[slot]) return;
  var urlPrefix = 'http://127.0.0.1:19180/kfc-search-mailbox/v1/';
  var noncePattern = /^[0-9a-f]{32}$/;
  var nonces = [], requestNonce = '', state = 0, timer = null,
    inFlight = false;
  var generation = 0, startedAt = 0, consecutiveErrors = 0;
  var lastSequence = 0, polls = 0, submitted = 0, rejected = 0, errors = 0;
  // Numeric diagnostics only. No query, URL, or full nonce is reported.
  var lastError = 0;
  function bump(value) { return value < 65535 ? value + 1 : value; }
  function hex4(value) { return ('0000' + (value >>> 0).toString(16)).slice(-4); }
  function hex8(value) { return ('00000000' + (value >>> 0).toString(16)).slice(-8); }
  // Read-only, fixed-width status. The native side must never treat it as an
  // action; it contains no query, URL, credentials, or nonce.
  function emitStatus(phase) {
    try {
      if (root.console && typeof root.console.warn === 'function')
        root.console.warn('kfcsm1|' + phase.toString(16) + '|' +
          hex4(polls) + '|' + hex4(submitted) + '|' + hex4(rejected) + '|' +
          hex4(errors) + '|' + hex8(lastSequence) + '|' +
          (requestNonce ? requestNonce.slice(-8) : '00000000'));
    } catch (_) {}
  }
  function stopTimer() {
    if (timer !== null) {
      root.clearTimeout(timer);
      timer = null;
    }
  }
  function schedule(failed) {
    if (state !== 2) return;
    if (polls >= 240 || Date.now() - startedAt >= 120000) {
      lastError = 1;
      state = 4;
      emitStatus(4);
      return;
    }
    if (failed) consecutiveErrors = Math.min(consecutiveErrors + 1, 2);
    else consecutiveErrors = 0;
    // Poll lightly while the keyboard is open. A busy Store must not issue
    // hundreds of loopback requests while waiting for typed text.
    var delay = failed ? 1000 * Math.pow(2, consecutiveErrors - 1) : 1000;
    timer = root.setTimeout(poll, delay);
  }
  function validQuery(value) {
    if (typeof value !== 'string' || !value.length || value.length > 80 ||
        /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value)) return false;
    var words = 0, inside = false;
    for (var i = 0; i < value.length; ++i) {
      var code = value.charCodeAt(i);
      if (code >= 0xd800 && code <= 0xdbff) {
        if (++i >= value.length || value.charCodeAt(i) < 0xdc00 ||
            value.charCodeAt(i) > 0xdfff) return false;
      } else if (code >= 0xdc00 && code <= 0xdfff) return false;
      if (/\s/.test(value.charAt(i))) inside = false;
      else if (!inside) { inside = true; ++words; }
      if (words > 8) return false;
    }
    return words > 0;
  }
  function accept(envelope) {
    if (state !== 2) return;
    var query = envelope && envelope.query;
    if (envelope && typeof envelope === 'object')
      try { envelope.query = ''; } catch (_) {}
    if (!envelope || envelope.v !== 1 ||
        envelope.nonce !== requestNonce ||
        typeof envelope.seq !== 'number' || envelope.seq <= lastSequence ||
        envelope.seq > 4294967295 || Math.floor(envelope.seq) !== envelope.seq ||
        !validQuery(query)) {
      query = '';
      rejected = bump(rejected);
      emitStatus(3);
      lastError = 5;
      state = 4;
      emitStatus(4);
      return;
    }
    var utility = root.__kfcStoreUtilityAdapterV1;
    if (!utility || typeof utility.submitSearchQuery !== 'function') {
      // The route shim can be temporarily absent during a Store remount.
      // Native retains the response until phase 5, so retry its same request.
      query = '';
      errors = bump(errors);
      lastError = 6;
      if (errors === 1 || errors % 16 === 0) emitStatus(3);
      schedule(true);
      return;
    }
    try {
      var accepted = utility.submitSearchQuery(query);
      query = '';
      if (accepted === false) throw new Error('search-route');
      lastSequence = envelope.seq;
      submitted = bump(submitted);
      state = 3;
      lastError = 0;
      emitStatus(5);
    } catch (_) {
      query = '';
      errors = bump(errors);
      lastError = 7;
      state = 4;
      emitStatus(4);
    }
  }
  function poll() {
    timer = null;
    if (state !== 2 || inFlight) return;
    if (polls >= 240 || Date.now() - startedAt >= 120000) {
      lastError = 1;
      state = 4;
      emitStatus(4);
      return;
    }
    ++polls;
    if (polls === 1 || polls % 16 === 0) emitStatus(2);
    inFlight = true;
    var currentGeneration = generation;
    var fetchStep = 2;
    try {
    var response = root.fetch(urlPrefix + requestNonce,
        {method: 'GET', credentials: 'omit', cache: 'no-store'});
      if (!response || typeof response.then !== 'function')
        throw new Error('search-mailbox-fetch');
      response.then(function (value) {
        if (state !== 2 || generation !== currentGeneration) return null;
        if (value && value.status === 204) return null;
        fetchStep = 3;
        if (!value || value.status !== 200 || typeof value.json !== 'function')
          throw new Error('search-mailbox-response');
        fetchStep = 4;
        return value.json();
      }).then(function (envelope) {
        if (generation !== currentGeneration) return;
        inFlight = false;
        if (state !== 2) return;
        if (envelope === null) schedule(false);
        else accept(envelope);
      }, function () {
        if (generation !== currentGeneration) return;
        inFlight = false;
        errors = bump(errors);
        lastError = fetchStep;
        if (errors === 1 || errors % 16 === 0) emitStatus(3);
        schedule(true);
      });
    } catch (_) {
      inFlight = false;
      errors = bump(errors);
      lastError = fetchStep;
      if (errors === 1 || errors % 16 === 0) emitStatus(3);
      schedule(true);
    }
  }
  function arm(options) {
    if (!options || !noncePattern.test(options.nonce) ||
        typeof root.fetch !== 'function' ||
        typeof root.setTimeout !== 'function' ||
        typeof root.clearTimeout !== 'function') return false;
    // A visible Store callback can outlive a newer RunScript entry. Retain
    // its already armed nonce so that its marker and mailbox request agree.
    if (nonces.indexOf(options.nonce) === -1) {
      if (nonces.length === 64) nonces.shift();
      nonces.push(options.nonce);
    }
    // A later RunScript may rearm this singleton while fetch or JSON parsing
    // is in flight. The native mailbox has already served the response, so
    // replacing its generation here would silently lose the only query.
    if (state === 2 || state === 3) {
      emitStatus(state === 2 ? 2 : 5);
      return true;
    }
    stopTimer();
    ++generation;
    requestNonce = '';
    lastSequence = 0;
    polls = submitted = rejected = errors = 0;
    consecutiveErrors = lastError = startedAt = 0;
    inFlight = false;
    state = 1;
    emitStatus(0);
    return true;
  }
  function start(pressSequence, observerNonce) {
    if ((state !== 1 && state !== 2 && state !== 3 && state !== 4) ||
        !noncePattern.test(observerNonce) ||
        nonces.indexOf(observerNonce) === -1 ||
        typeof pressSequence !== 'number' || pressSequence < 1 ||
        pressSequence > 4294967295 ||
        Math.floor(pressSequence) !== pressSequence) return false;
    stopTimer();
    ++generation;
    inFlight = false;
    lastSequence = 0;
    requestNonce = observerNonce.slice(0, 24) +
      hex8((parseInt(observerNonce.slice(24), 16) ^ pressSequence) >>> 0);
    state = 2;
    polls = errors = consecutiveErrors = lastError = 0;
    startedAt = Date.now();
    emitStatus(1);
    // The native worker binds the loopback listener after it accepts the
    // Search marker. Let that bind happen before the first local fetch.
    timer = root.setTimeout(poll, 75);
    return true;
  }
  function stop() {
    stopTimer();
    ++generation;
    nonces = [];
    requestNonce = '';
    state = 5;
  }
  function status() {
    return {state: state, polls: polls, submitted: submitted,
      rejected: rejected, errors: errors, lastSequence: lastSequence,
      lastError: lastError,
      requestTag: requestNonce ? requestNonce.slice(-8) : '00000000'};
  }
  root[slot] = {arm: arm, start: start, stop: stop, status: status};
})(typeof globalThis !== 'undefined' ? globalThis : this);
