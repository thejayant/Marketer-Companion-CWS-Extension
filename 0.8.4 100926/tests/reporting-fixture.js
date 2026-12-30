// Synthetic Search Console, GA4 and CallRail responses for the preview server.
// Excluded from the extension package.
//
// window.preview.net controls the conditions a request meets, so loading,
// error and overlap behaviour can be exercised by hand or from a script:
//   latency   ms before a reply (number, or a function of the message)
//   fail      message type -> error reply
//   log       every message the page sent, in order
export const net = { latency: 0, fail: {}, log: [] };

const DAY = 86400000;
const days = (start, end) => {
  const out = [];
  for (let t = Date.parse(start); t <= Date.parse(end); t += DAY) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};
const names = {
  query: i => `sample query ${i + 1}`,
  page: i => `https://example.com/section/page-${i + 1}`,
  country: i => ['usa', 'ind', 'gbr', 'can', 'aus'][i],
  device: i => ['MOBILE', 'DESKTOP', 'TABLET'][i],
  sessionDefaultChannelGroup: i => ['Organic Search', 'Direct', 'Paid Search', 'Referral', 'Email'][i],
  primaryChannelGroup: i => ['Organic Search', 'Direct', 'Paid Search', 'Referral', 'Email'][i],
  eventName: i => ['generate_lead', 'purchase', 'sign_up'][i]
};
const valuesOf = (dim, msg, startKey = 'startDate', endKey = 'endDate') => dim === 'date'
  ? days(msg[startKey], msg[endKey])
  : Array.from({ length: 40 }, (_, i) => (names[dim] || (n => `${dim} ${n + 1}`))(i)).filter(Boolean);

// Repeatable variety: the same key and date always give the same figure, busier
// on weekdays, and a different one in an earlier period.
const seed = text => { let h = 2166136261; for (const c of String(text)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 1000) / 1000; };
const daily = (key, date) => { const at = Date.parse(date), weekend = [0, 6].includes(new Date(at).getUTCDay()); return (weekend ? 0.55 : 1) * (0.8 + seed(key + date) * 0.4) * (1 + (at - Date.parse('2026-12-01')) / DAY / 260); };
const span = (start, end) => days(start, end).length;
const drift = (key, start) => 0.7 + seed(`${key}${start}`) * 0.6;

function perf(msg) {
  const dim = msg.dimensions?.[0];
  const { startDate: start, endDate: end } = msg;
  const shape = (key, clicks, impressions, position) => ({ keys: [key], clicks: Math.round(clicks), impressions: Math.round(impressions), ctr: Math.round(clicks) / Math.max(1, Math.round(impressions)), position });
  const byDay = days(start, end).map(date => shape(date, 320 * daily('clicks', date), 7600 * daily('impressions', date), 9.4 - daily('position', date) * 1.6));
  if (dim === 'date') return { rows: byDay };
  const clicks = byDay.reduce((sum, row) => sum + row.clicks, 0), impressions = byDay.reduce((sum, row) => sum + row.impressions, 0);
  if (!dim) return { rows: [{ clicks, impressions, ctr: clicks / impressions, position: 8.2 + seed(start) }] };
  const keys = valuesOf(dim, msg).filter(key => dim !== 'query' || seed(`has${key}${start}`) > 0.06);
  return { rows: keys.map((key, i) => { const share = drift(key, start) / (i + 2.2) / 3; return shape(key, clicks * share, impressions * share * (0.8 + seed(key)), 1.4 + i * 0.8 * drift(`p${key}`, start)); }).sort((x, y) => y.clicks - x.clicks) };
}
function gaReport(msg) {
  const dims = msg.dimensions?.length ? msg.dimensions : [msg.dimension || 'date'];
  let keys = [[]];
  dims.forEach(dim => { keys = keys.flatMap(prefix => valuesOf(dim, msg).map(value => [...prefix, value])); });
  const metrics = msg.metrics || ['sessions'];
  const size = { sessions: 520, keyEvents: 14, activeUsers: 430, screenPageViews: 1180, eventCount: 3900, engagementRate: 0.6 };
  const width = span(msg.startDate, msg.endDate);
  return {
    dimensionHeaders: dims.map(name => ({ name })), metricHeaders: metrics.map(name => ({ name })),
    rows: keys.map(key => {
      const date = dims.includes('date') ? key[dims.indexOf('date')] : '';
      const share = dims.reduce((part, dim, d) => dim === 'date' ? part : part * drift(key[d], msg.startDate) / (valuesOf(dim, msg).indexOf(key[d]) + 1.6) / 1.4, 1);
      const value = name => name === 'engagementRate' ? 0.4 + seed(key.join()) * 0.4 : Math.round((size[name] || 300) * share * (date ? daily(name, date) : width));
      return { dimensionValues: key.map((value, d) => ({ value: dims[d] === 'date' ? value.replace(/-/g, '') : value })), metricValues: metrics.map(name => ({ value: String(value(name)) })) };
    })
  };
}
function summary(msg) {
  const byDate = msg.group_by === 'date';
  const keys = byDate ? days(msg.start_date, msg.end_date) : ['Google Organic', 'Google Ads', 'Direct', 'Bing Organic', 'Facebook Organic'];
  return { meta: {}, rows: keys.map((key, i) => {
    const total = Math.round(byDate ? 11 * daily('calls', key) : 11 * span(msg.start_date, msg.end_date) * drift(key, msg.start_date) / (i + 1.5) / 1.6);
    const missed = Math.round(total * (0.12 + seed(`m${key}${msg.start_date}`) * 0.2)), seconds = Math.round(70 + seed(`d${key}${msg.start_date}`) * 160);
    return { key, total_calls: total, answered_calls: total - missed, missed_calls: missed, voicemails: msg.include_voicemails ? Math.round(total * 0.07) : 0, first_time_callers: Math.round(total * (0.4 + seed(`f${key}`) * 0.3)), returning_callers: 0, average_duration: seconds, formatted_average_duration: `${Math.floor(seconds / 60)}m ${seconds % 60}s` };
  }) };
}
const usd = value => ({ amountMicros: String(Math.round(value * 1e6)), currencyCode: 'USD' });
function merchant(msg) {
  const list = Array.from({ length: 34 }, (_, i) => ({ i, id: `online~en~US~SKU${i}`, offerId: `SKU${i}`, title: `Sample product ${i + 1}`, brand: ['Northwind', 'Contoso', 'Fabrikam'][i % 3], price: usd(18 + i * 3.5) }));
  const issue = (code, severity) => ({ type: { code }, severity: { aggregatedSeverity: severity } });
  return { rows: {
    product_performance: () => list.map(p => ({ productPerformanceView: { offerId: p.offerId, title: p.title, brand: p.brand, customerCountryCode: p.i % 4 ? 'US' : 'CA', clicks: String(Math.round(400 / (p.i + 1.5))), impressions: String(Math.round(9000 / (p.i + 1.2))), conversions: Math.round(18 / (p.i + 1)) } })),
    product_status: () => list.map(p => ({ productView: { ...p, availability: p.i % 9 ? 'IN_STOCK' : 'OUT_OF_STOCK', clickPotential: ['HIGH', 'MEDIUM', 'LOW'][p.i % 3], itemIssues: p.i % 7 === 2 ? [issue('missing_gtin', 'DISAPPROVED'), issue('image_too_small', 'DEMOTED')] : p.i % 5 === 1 ? [issue('image_too_small', 'DEMOTED')] : [] } })),
    price_competitiveness: () => list.map(p => ({ priceCompetitivenessProductView: { ...p, reportCountryCode: 'US', benchmarkPrice: usd((18 + p.i * 3.5) * (0.85 + seed(p.id) * 0.3)) } })),
    price_insights: () => list.map(p => ({ priceInsightsProductView: { ...p, suggestedPrice: usd((18 + p.i * 3.5) * 0.93), effectiveness: ['HIGH', 'MEDIUM', 'LOW'][p.i % 3], predictedClicksChangeFraction: 0.02 + seed(p.id) * 0.2, predictedImpressionsChangeFraction: 0.1, predictedConversionsChangeFraction: seed(p.title) * 0.1 } })),
    best_sellers: () => list.map(p => ({ bestSellersProductClusterView: { title: p.title, brand: p.brand, rank: String(p.i + 1), previousRank: String(Math.max(1, p.i + 1 + Math.round(seed(p.id) * 8 - 4))), relativeDemand: 'VERY_HIGH', inventoryStatus: ['IN_STOCK', 'NOT_IN_INVENTORY', 'OUT_OF_STOCK'][p.i % 3] } })),
    competitive_visibility: () => Array.from({ length: 9 }, (_, i) => ({ competitiveVisibilityCompetitorView: { domain: i === 3 ? 'example.com' : `store-${i + 1}.example`, isYourDomain: i === 3, rank: String(i + 1), relativeVisibility: 1.3 - i * 0.1, pageOverlapRate: 0.6 - i * 0.05, higherPositionRate: 0.5 - i * 0.04 } }))
  }[msg.preset]?.() || [] };
}
const inspect = msg => ({ inspectionResult: {
  inspectionResultLink: 'https://search.google.com/search-console/inspect',
  indexStatusResult: { verdict: 'PASS', coverageState: 'Submitted and indexed', robotsTxtState: 'ALLOWED', indexingState: 'INDEXING_ALLOWED', pageFetchState: 'SUCCESSFUL', lastCrawlTime: '2026-12-20T08:00:00Z', crawledAs: 'MOBILE', userCanonical: msg.url, googleCanonical: `${msg.url}?ref=1`, sitemap: ['https://example.com/sitemap.xml'], referringUrls: ['https://example.com/', 'https://example.com/blog'] },
  richResultsResult: { verdict: 'PASS', detectedItems: [{ richResultType: 'Breadcrumbs', items: [{ name: 'Unnamed item' }] }] },
  mobileUsabilityResult: { verdict: 'VERDICT_UNSPECIFIED' }
} });
const replies = {
  listSites: () => [{ siteUrl: 'sc-domain:example.com', permissionLevel: 'siteOwner' }, { siteUrl: 'sc-domain:second.example', permissionLevel: 'siteFullUser' }],
  gaListProperties: () => [{ id: '101', displayName: 'Example site', account: 'Acme' }, { id: '202', displayName: 'Second site', account: 'Acme' }],
  gaListKeyEvents: () => ['generate_lead', 'purchase', 'sign_up'].map(eventName => ({ eventName })),
  gaDetectFromTab: () => ({ propertyId: '101', propertyName: 'Example site', measurementId: 'G-EXAMPLE1' }),
  gaReport, perf,
  callrailListAccounts: () => ({ accounts: [{ id: 'ACC1', numeric_id: 111, name: 'Acme' }] }),
  callrailListCompanies: () => ({ companies: [{ id: 'COM1', name: 'Acme North' }, { id: 'COM2', name: 'Acme South' }] }),
  callrailCallSummary: summary,
  callrailListCalls: () => ({ total: 12, calls: Array.from({ length: 12 }, (_, i) => ({ id: `CAL${i}`, customer_name: `Sample Caller ${i + 1}`, answered: i % 3 > 0, start_time: '2026-01-05T10:00:00', duration: 60 + i * 7, recording: i % 4 === 3 ? null : `https://api.callrail.com/v3/a/111/calls/CAL${i}/recording.json`, recording_player: i % 4 === 3 ? null : `https://app.callrail.com/calls/CAL${i}/recording`, recording_duration: '30', first_call: i % 2 === 0, source: 'Google Organic', source_name: 'Website pool' })) }),
  callrailRecording: () => ({ url: toneUrl() }),
  callrailCallDetail: msg => ({ call: { id: msg.callId, source: 'Google Organic' }, transcript: null, transcriptState: 'unavailable' }),
  merchantListAccounts: () => ({ accounts: [{ name: 'accounts/555', accountName: 'Acme Store' }] }),
  merchantRunPreset: merchant,
  inspect
};
// Applies latency and failures to any message; answers the ones it knows.
export async function gate(msg) {
  net.log.push(msg);
  const wait = typeof net.latency === 'function' ? net.latency(msg) : net.latency;
  if (wait) await new Promise(resolve => setTimeout(resolve, wait));
  const failure = net.fail[msg.type];
  if (failure === 'reject') throw new Error('The message port closed before a response was received.');
  if (failure) return { ok: false, error: 'Synthetic failure.', code: 'server', retryable: true, ...failure };
  return replies[msg.type] ? { ok: true, data: replies[msg.type](msg), cache: { source: 'network', fetchedAt: Date.now() } } : null;
}

// Thirty quiet seconds of audio, so the player has something real to play.
let tone = '';
function toneUrl() {
  if (tone) return tone;
  const rate = 8000, samples = rate * 30, view = new DataView(new ArrayBuffer(44 + samples));
  const text = (at, value) => [...value].forEach((char, i) => view.setUint8(at + i, char.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + samples, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true);
  view.setUint32(28, rate, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true); text(36, 'data'); view.setUint32(40, samples, true);
  for (let i = 0; i < samples; i++) view.setUint8(44 + i, 128 + Math.round(2 * Math.sin(i / 6)));
  return tone = URL.createObjectURL(new Blob([view], { type: 'audio/wav' }));
}
