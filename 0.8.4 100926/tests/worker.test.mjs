// Loads the real service worker against stubbed Chrome APIs and drives its
// message router. This covers the wiring the module tests cannot see: that the
// extracted Search Console, Analytics and CallRail modules are reached, that
// the shared scheduler retries a read, and that the cache serves a second
// identical call without hitting the network again.
import test from 'node:test';
import assert from 'node:assert/strict';

const store = { local: {}, session: {} };
const area = name => ({
  get: async keys => {
    if (!keys) return { ...store[name] };
    if (typeof keys === 'string') return { [keys]: store[name][keys] };
    if (Array.isArray(keys)) return Object.fromEntries(keys.map(k => [k, store[name][k]]));
    return { ...keys, ...store[name] };
  },
  set: async values => { Object.assign(store[name], values); },
  remove: async keys => { for (const k of [].concat(keys)) delete store[name][k]; }
});

let onMessage = null;
const offscreen = { open: false, created: 0 };
const badge = { text: '' };
globalThis.chrome = {
  runtime: {
    id: 'test',
    lastError: null,
    getManifest: () => ({ version: '0.8.4' }),
    getPlatformInfo: async () => ({ os: 'win' }),
    onMessage: { addListener: fn => { onMessage = fn; } },
    onInstalled: { addListener: () => {} },
    onConnect: { addListener: () => {} },
    getContexts: async () => offscreen.open ? [{}] : []
  },
  storage: { local: area('local'), session: area('session') },
  identity: {
    getAuthToken: async () => ({ token: 'test-token' }),
    removeCachedAuthToken: async () => {},
    clearAllCachedAuthTokens: async () => {},
    launchWebAuthFlow: async () => '',
    getRedirectURL: () => 'https://test.chromiumapp.org/'
  },
  tabs: { query: async () => [] },
  scripting: { executeScript: async () => [] },
  action: { onClicked: { addListener: () => {} }, setTitle: async () => {}, setBadgeBackgroundColor: async () => {}, setBadgeText: async ({ text }) => { badge.text = text; } },
  offscreen: { createDocument: async () => { offscreen.created += 1; await new Promise(resolve => setTimeout(resolve, 5)); offscreen.open = true; } },
  sidePanel: { setPanelBehavior: async () => {}, open: async () => {} }
};

const calls = [];
let responder = () => ({ ok: true, body: {} });
globalThis.fetch = async (url, options = {}) => {
  calls.push({ url: String(url), method: options.method || 'GET' });
  const result = responder(String(url), options, calls.length);
  return {
    ok: result.ok !== false,
    status: result.status || (result.ok === false ? 500 : 200),
    url: String(url),
    headers: { get: name => (result.headers || {})[name] ?? null },
    text: async () => JSON.stringify(result.body ?? {}),
    json: async () => result.body ?? {}
  };
};

await import('../background.js');

const send = message => new Promise(resolve => {
  const kept = onMessage(message, { id: 'test' }, resolve);
  assert.equal(kept, true, 'the router must keep the message channel open');
});

test('the worker loads and registers a message router', () => {
  assert.equal(typeof onMessage, 'function');
});

test('listSites reaches the extracted Search Console module', async () => {
  calls.length = 0;
  responder = () => ({ body: { siteEntry: [{ siteUrl: 'https://example.com/' }] } });
  const response = await send({ type: 'listSites', forceRefresh: true });
  assert.equal(response.ok, true, response.error);
  assert.deepEqual(response.data, [{ siteUrl: 'https://example.com/' }]);
  assert.equal(calls[0].url, 'https://www.googleapis.com/webmasters/v3/sites');
});

test('a second identical call is served from the cache without another request', async () => {
  calls.length = 0;
  responder = () => ({ body: { siteEntry: [{ siteUrl: 'https://example.com/' }] } });
  const first = await send({ type: 'listSites' });
  const requestsAfterFirst = calls.length;
  const second = await send({ type: 'listSites' });
  assert.deepEqual(second.data, first.data);
  assert.equal(calls.length, requestsAfterFirst, 'the cached list must not re-spend quota');
  assert.equal(second.cache.source, 'cache');
});

test('a rate-limited read is retried by the shared scheduler', async () => {
  calls.length = 0;
  responder = (url, options, attempt) => attempt === 1
    ? { ok: false, status: 429, headers: { 'Retry-After': '0' }, body: { error: { message: 'rate' } } }
    : { body: { siteEntry: [{ siteUrl: 'https://retried.example/' }] } };
  const response = await send({ type: 'listSites', forceRefresh: true });
  assert.equal(response.ok, true, response.error);
  assert.equal(calls.length, 2, 'the first 429 should have been retried, not surfaced');
  assert.deepEqual(response.data, [{ siteUrl: 'https://retried.example/' }]);
});

test('GA4 property listing reaches the extracted module and follows its own URLs', async () => {
  calls.length = 0;
  responder = url => url.includes('/accounts')
    ? { body: { accounts: [{ name: 'accounts/1', displayName: 'Acme' }] } }
    : { body: { properties: [{ name: 'properties/42', displayName: 'Site' }] } };
  const response = await send({ type: 'gaListProperties', forceRefresh: true });
  assert.equal(response.ok, true, response.error);
  assert.deepEqual(response.data, [{ id: '42', displayName: 'Site', account: 'Acme' }]);
  assert.ok(calls.some(c => c.url.includes('analyticsadmin.googleapis.com')));
});

test('a CallRail read reaches the extracted module and pages it', async () => {
  calls.length = 0;
  store.session.callrailApiKey = 'test-key';
  responder = () => ({ body: { accounts: [{ id: 'ACC1', name: 'Acme' }], total_records: 1 } });
  const response = await send({ type: 'callrailListAccounts', forceRefresh: true });
  assert.equal(response.ok, true, response.error);
  assert.deepEqual(response.data.accounts, [{ id: 'ACC1', name: 'Acme' }]);
  assert.ok(calls[0].url.startsWith('https://api.callrail.com/v3/a.json'), calls[0].url);
});

test('a failed refresh serves the last good result, marked stale', async () => {
  calls.length = 0;
  responder = () => ({ body: { siteEntry: [{ siteUrl: 'https://cached.example/' }] } });
  await send({ type: 'listSites', forceRefresh: true });

  responder = () => ({ ok: false, status: 403, body: { error: { message: 'insufficient permission' } } });
  const response = await send({ type: 'listSites', forceRefresh: true });
  assert.equal(response.ok, true, 'a transient failure should not wipe a working report');
  assert.deepEqual(response.data, [{ siteUrl: 'https://cached.example/' }]);
  assert.equal(response.cache.stale, true, 'and the UI must be told the copy is stale');
});

test('an error with nothing cached is reported with its taxonomy instead of throwing', async () => {
  for (const key of Object.keys(store.local)) if (key.startsWith('api_cache:') || key === '__api_cache_index__') delete store.local[key];
  calls.length = 0;
  responder = () => ({ ok: false, status: 403, body: { error: { message: 'insufficient permission' } } });
  const response = await send({ type: 'listSites', forceRefresh: true });
  assert.equal(response.ok, false);
  assert.equal(typeof response.error, 'string');
  assert.equal(response.retryable, false, '403 is the account\'s problem, not a transient one');
  assert.equal(calls.length, 1, 'and it must not be retried');
});

test('a Business Profile change is accepted for the signed-in Chrome account and refused for another', async () => {
  store.local.chromeGoogleProfile = { email: 'Owner@example.com', name: 'Owner' };
  store.local.googleAuthProvider = 'chrome';
  calls.length = 0;
  responder = () => ({ body: { comment: 'Thanks' } });
  const change = { type: 'gbpWrite', operation: 'not-a-real-operation' };

  const own = await send({ ...change, expectedEmail: 'owner@example.com' });
  assert.doesNotMatch(own.error || '', /account changed/i, 'the active Chrome account must pass the identity check');

  const other = await send({ ...change, expectedEmail: 'someone@example.com' });
  assert.equal(other.ok, false);
  assert.match(other.error, /account changed/i);
  assert.equal(calls.filter(c => c.method !== 'GET').length, 0, 'nothing may be sent for an unknown operation');
});

test('simultaneous identical reads share one request', async () => {
  calls.length = 0;
  responder = () => ({ body: { siteEntry: [{ siteUrl: 'https://shared.example/' }] } });
  // A real service takes a moment to answer, which is when the calls overlap.
  const instant = globalThis.fetch;
  globalThis.fetch = async (...args) => { await new Promise(resolve => setTimeout(resolve, 60)); return instant(...args); };
  const replies = await Promise.all([1, 2, 3].map(() => send({ type: 'listSites', forceRefresh: true })));
  globalThis.fetch = instant;
  assert.ok(replies.every(reply => reply.ok && reply.data[0].siteUrl === 'https://shared.example/'));
  assert.equal(calls.length, 1);
});

test('reports stored at the same time all stay in the cache index', async () => {
  responder = () => ({ body: { rows: [{ keys: ['x'], clicks: 1 }] } });
  const base = { type: 'perf', siteUrl: 'https://example.com/', startDate: '2026-01-01', endDate: '2026-01-31', rowLimit: 10, forceRefresh: true };
  const dimensions = ['query', 'page', 'country', 'device', 'date'];
  await Promise.all(dimensions.map(name => send({ ...base, dimensions: [name] })));
  calls.length = 0;
  const again = await Promise.all(dimensions.map(name => send({ ...base, forceRefresh: false, dimensions: [name] })));
  assert.ok(again.every(reply => reply.cache.source === 'cache'));
  assert.equal(calls.length, 0);
  const stored = Object.keys(store.local).filter(key => key.startsWith('api_cache:'));
  const index = JSON.stringify(store.local.__api_cache_index__);
  for (const key of stored) assert.ok(index.includes(key.replace(/^api_cache:/, '')) || index.includes(key), `${key} is not indexed`);
});

test('a service that times out is reported as retryable, not left hanging', async () => {
  for (const key of Object.keys(store.local)) if (key.startsWith('api_cache:') || key === '__api_cache_index__') delete store.local[key];
  responder = () => { throw new DOMException('The service did not respond in time.', 'TimeoutError'); };
  const response = await send({ type: 'listSites', forceRefresh: true });
  assert.equal(response.ok, false);
  assert.equal(response.code, 'timeout');
  assert.equal(response.retryable, true);
});

test('the GA4 property is found from the web data streams', async () => {
  const query = globalThis.chrome.tabs.query;
  globalThis.chrome.tabs.query = async () => [{ id: 1, url: 'https://www.example.com/' }];
  globalThis.chrome.scripting.executeScript = async () => [{ result: ['G-ABC1234567'] }];
  calls.length = 0;
  responder = url => url.includes('/dataStreams')
    ? { body: { dataStreams: [
        { name: 'properties/42/dataStreams/1', type: 'IOS_APP_DATA_STREAM', iosAppStreamData: {} },
        { name: 'properties/42/dataStreams/2', type: 'WEB_DATA_STREAM', webStreamData: { measurementId: 'G-ABC1234567', defaultUri: 'https://www.example.com' } }] } }
    : url.includes('/accounts')
      ? { body: { accounts: [{ name: 'accounts/1', displayName: 'Acme' }] } }
      : { body: { properties: [{ name: 'properties/42', displayName: 'Site' }] } };
  const response = await send({ type: 'gaDetectFromTab' });
  globalThis.chrome.tabs.query = query;
  assert.equal(response.ok, true, response.error);
  assert.equal(response.data.propertyId, '42');
  assert.ok(calls.some(c => c.url.includes('/properties/42/dataStreams')));
  assert.ok(!calls.some(c => c.url.includes('webDataStreams')));
});

test('a rejected CallRail request reports CallRail\'s reason, not advice about Google reports', async () => {
  store.session.callrailApiKey = 'test-key';
  responder = () => ({ ok: false, status: 400, body: { error: 'group_by is invalid' } });
  const response = await send({ type: 'callrailCallSummary', accountId: 'a', group_by: 'source', start_date: '2026-12-01', end_date: '2026-12-07', forceRefresh: true });
  assert.equal(response.ok, false);
  assert.match(response.error, /CallRail rejected the request: group_by is invalid/);
});

test('recording addresses are requested every time and never stored', async () => {
  store.session.callrailApiKey = 'test-key';
  responder = () => ({ ok: true, body: { url: 'https://media.example/secret-recording.mp3' } });
  const before = calls.length;
  for (let i = 0; i < 2; i++) assert.equal((await send({ type: 'callrailRecording', accountId: 'a', callId: 'CAL1' })).data.url, 'https://media.example/secret-recording.mp3');
  assert.equal(calls.length - before, 2);
  assert.equal(JSON.stringify(store).includes('secret-recording'), false);
});

test('the page that plays recordings is opened once, however many surfaces ask', async () => {
  const replies = await Promise.all([send({ type: 'callAudioOpen' }), send({ type: 'callAudioOpen' })]);
  assert.ok(replies.every(reply => reply.ok));
  await send({ type: 'callAudioOpen' });
  assert.equal(offscreen.created, 1);
});

test('player commands are left for the offscreen page, and the toolbar shows when a recording plays', () => {
  const never = () => assert.fail('the worker must not answer');
  assert.equal(onMessage({ target: 'call-audio', action: 'state' }, {}, never), false);
  assert.equal(onMessage({ type: 'callAudioState', state: { status: 'playing' } }, {}, never), false);
  assert.equal(badge.text, '▶');
  onMessage({ type: 'callAudioState', state: { status: 'paused' } }, {}, never);
  assert.equal(badge.text, '');
});
