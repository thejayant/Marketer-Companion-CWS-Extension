import { ADS_REPORTS, ADS_METRICS, getReport, metricKeys, formatValue, csvCell, reportDates, addMetrics, calculateMetrics } from './ads-reporting.js';
import { createReportKit, dateSpan } from './report-kit.js';

const LAST_RUN = 'adsLastRun';

export function createAdsUI({ request, escape, kit = createReportKit({ escape, csvCell }), store = null, getIdentity = () => '' }) {
  const $ = id => document.getElementById(id);
  const state = { accounts: [], options: null, optionsFor: '', loadingFor: '', optionsPromise: null, optionsToken: 0, runToken: 0, busy: false, data: null, stale: false, page: 0, pageSize: 25, sort: { key: 'cost', direction: -1 }, visible: new Set(), search: '', heat: 'cost', pendingFilters: null };
  const FILTER_FIELDS = { campaign: 'adsCampaign', campaignName: 'adsCampaignName', status: 'adsCampaignStatus', channel: 'adsChannel', adGroup: 'adsAdGroup', adGroupStatus: 'adsAdGroupStatus', device: 'adsDevice', network: 'adsNetwork', matchType: 'adsMatchType', keywordText: 'adsKeywordText', termText: 'adsTermText', termExclude: 'adsTermExclude', country: 'adsCountry', conversionAction: 'adsConversionAction', productId: 'adsProductId', brand: 'adsBrand', productType: 'adsProductType', productLabel: 'adsProductLabel' };
  const option = (value, text) => `<option value="${escape(String(value))}">${escape(String(text))}</option>`;
  const account = () => state.accounts.find(item => item.customerId === $('adsCustomer')?.value);
  const selected = id => [...($(id)?.selectedOptions || [])].map(item => item.value).filter(Boolean);
  function message(text, error = false) {
    const el = $('adsStatus');
    if (!el) return;
    el.textContent = text;
    el.title = text;
    el.classList.toggle('ads-status--error', error);
  }
  function updateRunButton() {
    const button = $('adsRun');
    if (!button) return;
    button.disabled = state.busy || !state.options || state.optionsFor !== $('adsCustomer')?.value;
    button.textContent = state.busy ? 'Loading…' : state.stale ? 'Update' : 'Run';
    $('adsResult')?.setAttribute('aria-busy', String(state.busy));
  }
  function invalidate() {
    state.runToken++;
    state.busy = false;
    state.stale = !!state.data;
    updateRunButton();
    notice();
    syncLine();
    if (state.data) message('Settings changed. Select Update to refresh the report.');
  }
  function readFilters() {
    const definition = getReport($('adsPreset').value);
    const result = {};
    for (const [key, id] of Object.entries(FILTER_FIELDS)) {
      if (!definition.filters.includes(key)) continue;
      const el = $(id);
      const value = el?.multiple ? selected(id) : el?.value?.trim() || '';
      if (Array.isArray(value) ? value.length : value) result[key] = value;
    }
    result.thresholds = [...document.querySelectorAll('#adsThresholds .ads-threshold')].map(row => {
      const metric = row.querySelector('[data-metric]').value;
      const value = row.querySelector('[data-value]').value;
      return { metric, operator:row.querySelector('[data-operator]').value, value:value !== '' && ADS_METRICS[metric].type === 'percent' ? Number(value)/100 : value };
    }).filter(rule => rule.value !== '');
    return result;
  }
  function updateFilterCount() {
    const filters = readFilters();
    const count = Object.keys(filters).filter(key => key !== 'thresholds').length + filters.thresholds.length;
    $('adsFilterCount').textContent = count || '';
    document.querySelectorAll('#adsFilters select[multiple]').forEach(select => {
      const span = select.closest('label')?.querySelector('span');
      if (!span) return;
      span.dataset.base ??= span.textContent.replace(/\s·\s*optional, multiple$/, '');
      const total = select.selectedOptions.length;
      span.innerHTML = total ? `${escape(span.dataset.base)} · <em>${total} selected</em>` : escape(span.dataset.base);
    });
    const add = $('adsAddThreshold');
    if (add) add.disabled = $('adsThresholds').children.length >= 5;
  }
  // Native multi-selects need Ctrl/Cmd to add an option, which is easy to miss
  // in a narrow panel. A plain click toggles one option; Shift keeps the
  // native range selection.
  function enhanceMultiSelect(select) {
    select.addEventListener('mousedown', event => {
      const item = event.target.closest?.('option');
      if (!item || item.disabled || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
      const top = select.scrollTop;
      item.selected = !item.selected;
      select.focus({ preventScroll: true });
      select.scrollTop = top;
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
  function fitMultiSelect(select) {
    select.size = Math.max(2, Math.min(6, select.options.length || 2));
  }
  function fillAdGroups() {
    const select = $('adsAdGroup');
    const previous = selected('adsAdGroup');
    const campaigns = selected('adsCampaign');
    select.innerHTML = (state.options?.adGroups || []).filter(row => !campaigns.length || campaigns.includes(String(row.campaign?.id))).map(row => option(row.adGroup.id, `${row.adGroup.name} · ${row.adGroup.id}`)).join('');
    for (const item of select.options) item.selected = previous.includes(item.value);
    fitMultiSelect(select);
  }
  async function accountChanged() {
    const current = account();
    if (!state.data && current) await restoreRun(current);
    // Reopening the tab for the same account is not a change of settings.
    if (state.data?.account.customerId !== current?.customerId || state.busy) { state.data = null; state.stale = false; $('adsResult').innerHTML = ''; invalidate(); }
    if (state.optionsFor === current?.customerId && state.options) return;
    if (current && state.loadingFor === current.customerId) { try { await state.optionsPromise; } catch {} return; }
    const token = ++state.optionsToken;
    state.loadingFor = current?.customerId || '';
    state.options = null;
    state.optionsFor = '';
    for (const id of ['adsCampaign', 'adsAdGroup', 'adsConversionAction', 'adsCountry']) $(id).innerHTML = '';
    updateFilterCount();
    $('adsAccountMeta').textContent = current ? `${current.currencyCode || 'Currency unavailable'} · ${current.timeZone || 'Timezone unavailable'}` : 'Choose a client account';
    updateRunButton();
    if (!current || current.manager) { message('Choose a client account to report.'); return; }
    message('Loading campaigns and filters…');
    try {
      state.optionsPromise = request('googleAdsGetOptions', { customerId: current.customerId, loginCustomerId: current.loginCustomerId || '' });
      const data = await state.optionsPromise;
      if (token !== state.optionsToken) return;
      state.options = data;
      state.optionsFor = current.customerId;
      Object.assign(current, data.account);
      $('adsAccountMeta').textContent = `${current.currencyCode} · ${current.timeZone}`;
      $('adsCampaign').innerHTML = data.campaigns.map(row => option(row.campaign.id, `${row.campaign.name} · ${(row.campaign.status || 'unknown').toLowerCase()}`)).join('');
      fillAdGroups();
      $('adsConversionAction').innerHTML = data.conversionActions.map(row => option(row.conversionAction.id, row.conversionAction.name)).join('');
      fitMultiSelect($('adsCampaign')); fitMultiSelect($('adsConversionAction'));
      $('adsCountry').innerHTML = option('', 'All countries') + data.countries.map(row => option(row.geoTargetConstant.id, row.geoTargetConstant.name)).join('');
      updateReport();
      applySavedFilters();
      message(data.warnings.length ? data.warnings.join(' ') : state.data ? state.stale ? 'Settings changed. Select Update to refresh the report.' : loadedText() : 'Ready. Choose a report and select Run.');
    } catch (error) { if (token === state.optionsToken) message(error.message, true); }
    finally { if (token === state.optionsToken) { state.loadingFor = ''; state.optionsPromise = null; updateRunButton(); } }
  }
  function setAccounts(items) {
    const previous = $('adsCustomer').value;
    state.accounts = items;
    state.optionsToken++;
    state.loadingFor = '';
    state.options = null;
    state.optionsFor = '';
    const clients = items.filter(item => !item.manager && item.status !== 'CANCELED' && item.status !== 'CLOSED');
    const managers = items.filter(item => item.manager);
    const label = item => `${item.descriptiveName || 'Google Ads'} · ${item.customerId.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3')}`;
    const clientOptions = clients.map(item => option(item.customerId, label(item))).join('');
    const managerOptions = managers.map(item => `<option disabled value="${escape(item.customerId)}">${escape(label(item))} · Manager</option>`).join('');
    $('adsCustomer').innerHTML = clients.length
      ? `<optgroup label="Client accounts">${clientOptions}</optgroup>${managers.length ? `<optgroup label="Managers · choose a client below them">${managerOptions}</optgroup>` : ''}`
      : option('', 'No reporting accounts available');
    if (clients.some(item => item.customerId === previous)) $('adsCustomer').value = previous;
    updateRunButton();
  }
  function updateReport() {
    const definition = getReport($('adsPreset').value);
    $('adsReportNote').textContent = definition.note;
    $('adsReportNote').hidden = !definition.note || !!state.data;
    document.querySelectorAll('#adsFilters [data-ads-filter]').forEach(el => {
      const enabled = definition.filters.includes(el.dataset.adsFilter);
      el.hidden = !enabled;
      el.querySelectorAll('input,select').forEach(input => { input.disabled = !enabled; });
    });
    for (const el of $('adsChannel').options) el.disabled = !!el.value && !!definition.channels && !definition.channels.includes(el.value);
    if ($('adsChannel').selectedOptions[0]?.disabled) $('adsChannel').value = '';
    const metrics = metricKeys(definition).filter(key => !key.includes('Share'));
    document.querySelectorAll('#adsThresholds [data-metric]').forEach(el => {
      const previous = el.value;
      if (!metrics.includes(previous)) { el.closest('.ads-threshold').remove(); return; }
      el.innerHTML = metrics.map(key => option(key, ADS_METRICS[key].label)).join('');
      if (metrics.includes(previous)) el.value = previous;
    });
    updateDates();
    updateFilterCount();
  }
  function updateDates() {
    $('adsCustom').hidden = $('adsRange').value !== 'custom';
    $('adsCompareCustom').hidden = $('adsCompare').value !== 'custom';
    const current = account();
    if (current?.timeZone && $('adsRange').value !== 'custom') {
      try {
        const range = reportDates($('adsRange').value, current.timeZone);
        $('adsDateHint').textContent = dateSpan({ start: range.startDate, end: range.endDate });
      } catch (error) { $('adsDateHint').textContent = error.message; }
    } else $('adsDateHint').textContent = current?.timeZone ? `Dates use ${current.timeZone}` : 'Dates use the account timezone';
  }
  function addThreshold(focus = true) {
    if ($('adsThresholds').children.length >= 5) return;
    const definition = getReport($('adsPreset').value);
    const row = document.createElement('div');
    row.className = 'ads-threshold';
    row.innerHTML = `<select data-metric aria-label="Condition metric">${metricKeys(definition).filter(key => !key.includes('Share')).map(key => option(key, ADS_METRICS[key].label)).join('')}</select><select data-operator aria-label="Condition operator">${[['gte','≥'],['gt','>'],['lte','≤'],['lt','<'],['eq','=']].map(([value,label]) => option(value,label)).join('')}</select><input data-value type="number" min="0" step="any" aria-label="Condition value" placeholder="Value"><button type="button" data-remove-condition aria-label="Remove condition">×</button>`;
    $('adsThresholds').append(row);
    updateFilterCount();
    if (focus) row.querySelector('input').focus();
  }
  async function run() {
    if (state.busy) return;
    const current = account();
    if (!current || !state.options) { message('Select a client account and load its filters first.', true); return; }
    const payload = { customerId: current.customerId, loginCustomerId: current.loginCustomerId || '', preset: $('adsPreset').value, range: $('adsRange').value,
      custom: { startDate: $('adsStart').value, endDate: $('adsEnd').value }, compareMode: $('adsCompare').value,
      compareCustom: { startDate: $('adsCompareStart').value, endDate: $('adsCompareEnd').value }, filters: readFilters() };
    const token = ++state.runToken;
    state.busy = true;
    updateRunButton();
    document.querySelectorAll('#panelGoogleAds .ws-pop[open]').forEach(pop => { pop.open = false; });
    message('Loading…');
    notice('loading', `Loading ${getReport(payload.preset).label.toLowerCase()}…`);
    try {
      // Running a report is the user asking Google for current numbers, so it
      // bypasses the cache. The cached copy stays as the fallback the service
      // worker serves if that refresh fails.
      const data = await request('googleAdsRunPreset', { ...payload, forceRefresh: true });
      if (token !== state.runToken) return;
      state.data = data;
      state.stale = false;
      state.page = 0;
      state.search = '';
      state.loadedAt = Date.now();
      resetTable();
      notice();
      render();
      message(loadedText());
      void saveRun(payload);
    } catch (error) {
      if (token !== state.runToken) return;
      state.stale = !!state.data;
      message('The last request failed.', true);
      notice('error', error.message);
      syncLine();
    }
    finally { if (token === state.runToken) { state.busy = false; updateRunButton(); } }
  }
  const loadedText = () => `Loaded ${new Date(state.loadedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  function resetTable() {
    const definition = getReport(state.data.preset), metrics = metricKeys(definition);
    state.page = 0; state.search = '';
    state.sort = { key: metrics.includes('cost') ? 'cost' : 'conversions', direction: -1 };
    state.visible = new Set([...definition.dimensions.filter(d => d.type !== 'id' || ['Ad ID','Asset ID'].includes(d.label)).map(d => d.key), ...metrics]);
  }
  // A popup closes as soon as the reader clicks elsewhere, so the last report is
  // kept for the browser session and comes back with the settings that made it.
  async function saveRun(payload) {
    if (!store) return;
    const saved = { identity: getIdentity(), payload, data: state.data, savedAt: state.loadedAt };
    if (JSON.stringify(saved).length < 3000000) await store.set(LAST_RUN, saved);
    else await store.clear(LAST_RUN);
  }
  async function restoreRun(current) {
    const token = state.runToken;
    const saved = await store?.get(LAST_RUN);
    if (!saved?.data || state.data || token !== state.runToken || saved.identity !== getIdentity() || saved.payload.customerId !== current.customerId || account() !== current) return;
    const { payload } = saved;
    try {
      const values = { adsPreset: payload.preset, adsRange: payload.range, adsStart: payload.custom.startDate, adsEnd: payload.custom.endDate, adsCompare: payload.compareMode, adsCompareStart: payload.compareCustom.startDate, adsCompareEnd: payload.compareCustom.endDate };
      for (const [id, value] of Object.entries(values)) $(id).value = value;
      state.data = saved.data; state.loadedAt = saved.savedAt; state.stale = false; state.pendingFilters = payload.filters;
      updateReport();
      resetTable();
      render();
    } catch { state.data = null; $('adsResult').innerHTML = ''; }
  }
  function applySavedFilters() {
    const filters = state.pendingFilters;
    state.pendingFilters = null;
    if (!filters) return;
    const set = (key, value) => {
      const el = $(FILTER_FIELDS[key]);
      if (el?.multiple) for (const item of el.options) item.selected = value.includes(item.value);
      else if (el) el.value = value;
    };
    for (const [key, value] of Object.entries(filters)) if (FILTER_FIELDS[key] && key !== 'adGroup') set(key, value);
    fillAdGroups();
    if (filters.adGroup) set('adGroup', filters.adGroup);
    $('adsThresholds').innerHTML = '';
    for (const rule of filters.thresholds || []) {
      addThreshold(false);
      const row = $('adsThresholds').lastElementChild;
      row.querySelector('[data-metric]').value = rule.metric;
      row.querySelector('[data-operator]').value = rule.operator;
      row.querySelector('[data-value]').value = ADS_METRICS[rule.metric].type === 'percent' ? Number((rule.value * 100).toFixed(6)) : rule.value;
    }
    updateFilterCount();
  }
  function columns() {
    const definition = getReport(state.data.preset);
    return [...definition.dimensions, ...metricKeys(definition).map(key => ({ key, ...ADS_METRICS[key], metric: true }))];
  }
  const rowValue = (row, column) => column.metric ? row.metrics[column.key] : row.dimensions[column.key];
  function countryName(value) {
    const item = state.options?.countries.find(row => String(row.geoTargetConstant.id) === String(value));
    return item ? `${item.geoTargetConstant.name} (${value})` : String(value || 'Unknown');
  }
  function tableRows() {
    const cols = columns();
    const search = state.search.toLowerCase();
    return state.data.rows.filter(row => !search || cols.some(column => String(rowValue(row, column) ?? '').toLowerCase().includes(search))).slice().sort((a, b) => {
      const column = cols.find(item => item.key === state.sort.key);
      if (!column) return 0;
      const av = rowValue(a, column), bv = rowValue(b, column);
      if (av == null) return bv == null ? 0 : 1;
      if (bv == null) return -1;
      return state.sort.direction * (column.metric || ['number','moneyMicros'].includes(column.type) ? Number(av) - Number(bv) : String(av).localeCompare(String(bv), undefined, { numeric: true }));
    });
  }
  function changeLabel(current, previous, type = '') {
    if (current == null || previous == null) return '—';
    if (type === 'share') return `${((current-previous)*100).toFixed(1)} pp`;
    if (previous === 0) return current === 0 ? 'No change' : 'New';
    const change = (current - previous) / Math.abs(previous) * 100;
    return `${change > 0 ? '+' : ''}${change.toFixed(1)}%`;
  }
  /* ---------- report view ---------- */
  const COLOUR = '#4a8fe7';
  // What each report is about, and whether rows from several campaigns are one
  // subject (Mobile is one device, however many campaigns ran on it).
  const SUBJECT = {
    ad_group_performance: ['adGroup.name', 'Ad groups', 'Ad group'],
    ad_performance: ['adGroupAd.ad.id', 'Ads', 'Ad'],
    keyword_performance: ['adGroupCriterion.keyword.text', 'Keywords', 'Keyword'],
    search_terms: ['searchTermView.searchTerm', 'Search terms', 'Search term'],
    pmax_search_terms: ['campaignSearchTermView.searchTerm', 'Search terms', 'Search term'],
    asset_performance: ['asset.name', 'Assets', 'Asset'],
    conversion_actions: ['segments.conversionActionName', 'Conversion actions', 'Action', true],
    device_performance: ['segments.device', 'Devices', 'Device', true],
    network_performance: ['segments.adNetworkType', 'Networks', 'Network', true],
    location_performance: ['geographicView.countryCriterionId', 'Countries', 'Country', true],
    schedule_performance: ['segments.hour', 'Day and hour', 'Time', true],
    landing_pages: ['landingPageView.unexpandedFinalUrl', 'Landing pages', 'Landing page', true],
    pmax_asset_groups: ['assetGroup.name', 'Asset groups', 'Asset group'],
    pmax_channels: ['segments.adSubNetworkType', 'Channels', 'Channel', true],
    shopping_products: ['segments.productTitle', 'Products', 'Product']
  };
  const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
  const RATES = ['ctr', 'cpc', 'cvr', 'cpa', 'roas'];
  const words = value => { const text = String(value || '').replace(/_/g, ' ').toLowerCase(); return text.charAt(0).toUpperCase() + text.slice(1); };
  const enumName = (id, value) => [...($(id)?.options || [])].find(item => item.value && item.value === value)?.text || words(value);
  const hourName = value => `${String(value ?? 0).padStart(2, '0')}:00`;
  function money(value) {
    if (value == null) return '—';
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: state.data.account.currencyCode, maximumFractionDigits: Math.abs(value) >= 1000 ? 0 : 2 }).format(value);
  }
  const show = (key, value) => ADS_METRICS[key].type === 'money' ? money(value) : formatValue(value, ADS_METRICS[key].type, state.data.account.currencyCode);
  function axisLabel(key, value) {
    const type = ADS_METRICS[key].type;
    if (type === 'money' && !value) return '0';
    if (type === 'money') return new Intl.NumberFormat(undefined, { style: 'currency', currency: state.data.account.currencyCode, notation: value >= 10000 ? 'compact' : 'standard', maximumFractionDigits: value >= 10 ? 0 : 2 }).format(value);
    return type === 'percent' || type === 'ratio' ? show(key, value) : new Intl.NumberFormat(undefined, { notation: value >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(value);
  }
  // Spending more is neither good nor bad on its own; paying more per result is bad.
  function deltaRule(key) {
    if (key === 'cost') return { better: 'none' };
    if (['cpa', 'cpc', 'searchBudgetLostImpressionShare', 'searchRankLostImpressionShare'].includes(key)) return key.includes('Share') ? { better: 'down', type: 'points' } : { better: 'down' };
    return ['percent', 'share'].includes(ADS_METRICS[key].type) ? { type: 'points', digits: 2 } : {};
  }
  const SHORT = { searchImpressionShare: 'Impr. share', searchBudgetLostImpressionShare: 'Lost to budget', searchRankLostImpressionShare: 'Lost to rank' };
  const metricColumn = key => ({ key, label: SHORT[key] || ADS_METRICS[key].label, format: value => show(key, value), delta: deltaRule(key), sum: RATES.includes(key) || key.includes('Share') ? false : undefined, bar: RATES.includes(key) ? false : undefined });
  function subjectLabel(preset, dims) {
    const key = SUBJECT[preset]?.[0] || 'campaign.name';
    const value = dims[key];
    if (preset === 'device_performance') return enumName('adsDevice', value);
    if (preset === 'network_performance') return enumName('adsNetwork', value);
    if (preset === 'pmax_channels') return words(value && value !== 'UNSPECIFIED' ? value : dims['segments.adNetworkType']);
    if (preset === 'location_performance') return countryName(value).replace(/ \(\d+\)$/, '');
    if (preset === 'schedule_performance') return `${words(dims['segments.dayOfWeek']).slice(0, 3)} ${hourName(value)}`;
    if (preset === 'ad_performance') return `Ad ${value} · ${words(dims['adGroupAd.ad.type'])}`;
    if (preset === 'asset_performance') return value || `Asset ${dims['asset.id']}`;
    return String(value || '(not set)');
  }
  function subjectSub(preset, dims) {
    if (!SUBJECT[preset]) return `${enumName('adsChannel', dims['campaign.advertisingChannelType'])} · ${words(dims['campaign.status'])}`;
    return [dims['campaign.name'], preset === 'ad_group_performance' ? '' : dims['adGroup.name'], preset === 'keyword_performance' ? words(dims['adGroupCriterion.keyword.matchType']) : ''].filter(Boolean).join(' · ');
  }
  // Adds rows that share a key, for both periods, and joins the two. The report
  // is complete, so a row missing from one period had no activity in it.
  function grouped(keyOf, describe) {
    const data = state.data, definition = getReport(data.preset);
    const fold = rows => {
      const map = new Map();
      for (const row of rows) {
        const key = keyOf(row);
        const item = map.get(key) || { row, raw: {}, size: 0, metrics: null };
        addMetrics(item.raw, row.rawMetrics, definition.metrics);
        item.size++;
        // Impression shares are ratios Google returns per row; they cannot be added.
        item.metrics = item.size === 1 ? row.metrics : calculateMetrics(item.raw);
        map.set(key, item);
      }
      return map;
    };
    const now = fold(data.rows), before = data.previous ? fold(data.previousRows || []) : new Map();
    const none = calculateMetrics({});
    const make = (key, item, prev, gone) => ({ key, gone, ...describe(item.row), values: gone ? none : item.metrics, prev: data.previous ? prev?.metrics || none : null, facet: item.metrics.conversions > 0 ? 'converted' : 'none' });
    const rows = [...now].map(([key, item]) => make(key, item, before.get(key), false));
    before.forEach((item, key) => { if (!now.has(key)) rows.push(make(key, item, item, true)); });
    return rows;
  }
  function insight(data, hasCost) {
    const now = data.summary, before = data.previousSummary;
    const plural = value => `${show('conversions', value)} conversion${Number(value) === 1 ? '' : 's'}`;
    if (!hasCost) {
      if (!now.conversions) return { text: 'No conversions were recorded in this period.', tone: 'bad' };
      const moved = before ? kit.change(now.conversions, before.conversions) : null;
      return { text: `${plural(now.conversions)}, worth ${money(now.value)}.${moved?.direction ? ` That is ${moved.text === 'New' ? 'new this period' : `${moved.text} ${moved.direction > 0 ? 'more' : 'fewer'} than before`}.` : ''}`, tone: moved?.tone || 'neutral' };
    }
    if (!now.cost && !now.impressions) return { text: 'No ads ran in this period.', tone: 'neutral' };
    if (!now.conversions) return { text: `${money(now.cost)} spent with no conversions recorded.`, tone: now.cost ? 'bad' : 'neutral' };
    const moved = before?.cpa != null ? kit.change(now.cpa, before.cpa, { better: 'down', digits: 0 }) : null;
    return { text: `${money(now.cost)} brought ${plural(now.conversions)} at ${money(now.cpa)} each.${moved ? moved.direction ? ` Each one cost ${moved.text} ${moved.direction > 0 ? 'more' : 'less'} than before.` : ' The cost of each one held steady.' : ''}`, tone: moved?.tone || 'neutral' };
  }
  function highlights(rows, key, tab) {
    return rows.filter(row => row.prev).map(row => ({ row, size: Number(row.values[key] || 0) - Number(row.prev[key] || 0) })).filter(item => Math.abs(item.size) >= 1)
      .sort((a, b) => Math.abs(b.size) - Math.abs(a.size)).slice(0, 3)
      .map(({ row, size }) => ({ label: row.label, tab, row: row.key, gone: row.gone, delta: { text: `${show(key, Math.abs(size))} ${key === 'cost' ? 'spend' : 'conversions'}`, direction: size > 0 ? 1 : -1, tone: key === 'cost' ? '' : size > 0 ? 'good' : 'bad' } }));
  }
  function heatmapTab() {
    const metric = state.heat || 'cost';
    const cells = new Map();
    for (const row of state.data.rows) {
      const key = `${row.dimensions['segments.dayOfWeek']}:${Number(row.dimensions['segments.hour'])}`;
      cells.set(key, (cells.get(key) || 0) + Number(row.metrics[metric] || 0));
    }
    const max = Math.max(...cells.values(), 0) || 1;
    const hours = Array.from({ length: 24 }, (_, hour) => hour);
    return { key: 'heat', label: 'Week at a glance',
      controls: `<label>Shade by<select id="adsHeatMetric">${['cost', 'conversions', 'clicks'].map(key => `<option value="${key}"${key === metric ? ' selected' : ''}>${ADS_METRICS[key].label}</option>`).join('')}</select></label>`,
      html: `<div class="rk-heat" role="img" aria-label="${escape(`${ADS_METRICS[metric].label} by weekday and hour. The Day and hour tab lists every value.`)}">${DAYS.map(day => `<b>${words(day).slice(0, 3)}</b>${hours.map(hour => { const value = cells.get(`${day}:${hour}`) || 0; return `<i style="--v:${(value / max * 100).toFixed(0)}%" title="${escape(`${words(day)} ${hourName(hour)}: ${show(metric, value)}`)}"></i>`; }).join('')}`).join('')}<b></b>${hours.map(hour => `<span>${hour % 6 === 0 ? hour : ''}</span>`).join('')}</div><div class="rk-foot"><span>Darkest to brightest: none to ${escape(show(metric, max))} in one hour of the week</span></div>` };
  }
  function tableTab() {
    const data = state.data, cols = columns();
    return { key: 'table', label: 'Full table', count: data.rows.length, open: renderTable, controls: '',
      html: `<div class="ads-table-tools"><input id="adsTableSearch" type="search" placeholder="Find a row" aria-label="Find a row" autocomplete="off" value="${escape(state.search)}"><details class="ads-columns"><summary>Columns <small id="adsColumnCount">${state.visible.size}/${cols.length}</small></summary><div>${cols.map(column => `<label><input type="checkbox" data-column="${escape(column.key)}" ${state.visible.has(column.key) ? 'checked' : ''}>${escape(column.label)}</label>`).join('')}</div></details><label>Rows<select id="adsPageSize">${[25, 50, 100].map(value => `<option value="${value}"${value === state.pageSize ? ' selected' : ''}>${value}</option>`).join('')}</select></label><button type="button" class="rk-link" id="adsExport">Export all columns</button><button type="button" class="rk-link" id="adsExportDaily">Export by day</button></div><div id="adsTable"></div>` };
  }
  function render() {
    const data = state.data, preset = data.preset;
    const definition = getReport(preset);
    const metrics = metricKeys(definition);
    const hasCost = metrics.includes('cost');
    const [, tabLabel, heading, merge] = SUBJECT[preset] || ['campaign.name', 'Campaigns', 'Campaign'];
    const tile = (key, mini) => ({ key, mini, label: ADS_METRICS[key].label, value: show(key, data.summary[key]), colour: COLOUR,
      delta: data.previousSummary ? kit.change(data.summary[key], data.previousSummary[key], deltaRule(key)) : null,
      was: data.previousSummary ? show(key, data.previousSummary[key]) : '', spark: data.series.map(row => row[key]) });
    const lead = (hasCost ? ['cost', 'conversions', 'cpa', 'roas'] : ['conversions', 'value', 'allConversions', 'allValue']).filter(key => metrics.includes(key));
    const rest = ['value', 'clicks', 'impressions', 'ctr', 'cpc', 'cvr', 'allConversions', 'allValue'].filter(key => metrics.includes(key) && !lead.includes(key));
    const series = Object.fromEntries([...lead, ...rest].map(key => [key, { label: ADS_METRICS[key].label, colour: COLOUR, format: value => show(key, value), axisFormat: value => axisLabel(key, value), delta: deltaRule(key),
      values: data.series.map(row => row[key]), prev: data.previousSeries?.length ? data.series.map((_, index) => data.previousSeries[index]?.[key] ?? null) : null,
      weight: { ctr: data.series.map(row => row.impressions), cpc: data.series.map(row => row.clicks), cvr: data.series.map(row => row.interactions), cpa: data.series.map(row => row.conversions), roas: data.series.map(row => row.cost) }[key],
      prevWeight: { ctr: 'impressions', cpc: 'clicks', cvr: 'interactions', cpa: 'conversions', roas: 'cost' }[key] ? data.series.map((_, index) => data.previousSeries?.[index]?.[{ ctr: 'impressions', cpc: 'clicks', cvr: 'interactions', cpa: 'conversions', roas: 'cost' }[key]] ?? 0) : undefined }]));
    const shares = metrics.includes('searchImpressionShare');
    const list = (shares ? ['cost', 'searchImpressionShare', 'searchBudgetLostImpressionShare', 'searchRankLostImpressionShare'] : hasCost ? ['cost', 'conversions', 'cpa', 'roas', 'clicks'] : lead).filter(key => metrics.includes(key)).map(metricColumn);
    const primary = hasCost ? 'cost' : 'conversions';
    const facts = dims => definition.dimensions.filter(item => item.key !== 'campaign.name' && item.type !== 'id' && !merge).map(item => [item.label, item.type === 'moneyMicros' ? formatValue(dims[item.key], 'moneyMicros', data.account.currencyCode) : /^[A-Z_]+$/.test(dims[item.key] || '') ? words(dims[item.key]) : dims[item.key]]);
    const subject = grouped(merge ? row => subjectLabel(preset, row.dimensions) : row => row.key,
      row => ({ label: subjectLabel(preset, row.dimensions), sub: merge ? '' : subjectSub(preset, row.dimensions), facts: facts(row.dimensions), link: row.dimensions['landingPageView.unexpandedFinalUrl'] || '' }));
    const tab = (key, label, head, rows, extra = {}) => ({ key, label, heading: head, noun: label.toLowerCase(), primary, count: rows.filter(row => !row.gone).length, colour: COLOUR, columns: list, rows, emptyTitle: 'No matching activity', emptyText: 'Try a longer date range or clear the filters.', ...extra });
    const byCampaign = !!SUBJECT[preset] && grouped(row => String(row.dimensions['campaign.id']), row => ({ label: row.dimensions['campaign.name'] || '(not set)', sub: enumName('adsChannel', row.dimensions['campaign.advertisingChannelType']) }));
    const byType = grouped(row => row.dimensions['campaign.advertisingChannelType'] || '', row => ({ label: enumName('adsChannel', row.dimensions['campaign.advertisingChannelType']) }));
    const plain = shares ? { columns: ['cost', 'conversions', 'cpa', 'roas', 'clicks'].map(metricColumn) } : {};
    const spent = facet => subject.filter(row => !row.gone && row.facet === facet).reduce((sum, row) => sum + Number(row.values.cost || 0), 0);
    kit.render($('adsResult'), {
      id: `ads-${preset}`, file: `google-ads-${data.account.customerId}-${preset}`,
      context: `${definition.label} · ${data.account.descriptiveName} · ${dateSpan({ start: data.range.startDate, end: data.range.endDate })}${data.previous ? `, compared with ${dateSpan({ start: data.previous.startDate, end: data.previous.endDate })}` : ''}`,
      insight: insight(data, hasCost), notices: data.warnings || [],
      highlights: highlights(subject, primary, 'main'), metric: primary,
      tiles: [...lead.map(key => tile(key)), ...rest.map(key => tile(key, true))],
      chart: { axis: data.series.map(row => row.date), series },
      split: hasCost && spent('none') > 0 ? { title: 'Where the money went', note: 'Select a group to list it.', tab: 'main', format: money, parts: [
        { key: 'converted', label: 'Brought conversions', colour: '#1fae5c', value: spent('converted') },
        { key: 'none', label: 'No conversions', colour: '#fbb315', ink: '#2b1d00', value: spent('none') }] } : null,
      explorer: { tabs: [
        ...(preset === 'schedule_performance' ? [heatmapTab()] : []),
        tab('main', tabLabel, heading, subject, { note: definition.note }),
        ...(byCampaign && byCampaign.length > 1 ? [tab('campaigns', 'Campaigns', 'Campaign', byCampaign, plain)] : []),
        ...(byType.length > 1 ? [tab('types', 'Campaign types', 'Type', byType, plain)] : []),
        tableTab()
      ] }
    });
    if ($('adsTable')) renderTable();
    syncLine();
  }
  // The dates and account are in the report itself once it is up to date.
  function syncLine() {
    const line = $('adsDateHint')?.parentElement;
    if (line) line.hidden = !!state.data && !state.stale;
  }
  function notice(kind = '', text = '') {
    const el = $('adsNotice');
    if (!el) return;
    el.innerHTML = kind === 'loading' ? `<div class="report-loading" role="status"><span aria-hidden="true"></span>${escape(text)}</div>`
      : kind === 'error' ? `<div class="rk"><div class="rk-empty"><b>${state.data ? 'The report could not be updated' : 'The report could not be loaded'}</b>${escape(text)}<button type="button" class="rk-link" data-ads-retry>Try again</button></div></div>` : '';
  }
  function renderTable() {
    if (!$('adsTable')) return;
    const rows = tableRows();
    const cols = columns().filter(column => state.visible.has(column.key));
    const pages = Math.max(1, Math.ceil(rows.length / state.pageSize));
    state.page = Math.min(state.page, pages - 1);
    const start = state.page * state.pageSize;
    const previous = new Map(state.data.previousRows.map(row => [row.key,row]));
    const currency = state.data.account.currencyCode;
    const header = cols.map(column => `<th scope="col" ${column.key === state.sort.key ? `aria-sort="${state.sort.direction === 1 ? 'ascending' : 'descending'}"` : ''}><button type="button" data-sort="${escape(column.key)}">${escape(column.label)}${column.key === state.sort.key ? (state.sort.direction === 1 ? ' ↑' : ' ↓') : ''}</button></th>`).join('');
    const body = rows.slice(start,start+state.pageSize).map(row => `<tr>${cols.map(column => { const value = rowValue(row,column); const old = previous.get(row.key); const prior = old && column.metric ? old.metrics[column.key] : null; return `<td class="${column.metric || ['number','moneyMicros'].includes(column.type) ? 'num' : ''}" title="${escape(String(value ?? ''))}">${escape(formatValue(column.type === 'country' ? countryName(value) : value,column.type,currency))}${state.data.previous && column.metric ? `<small class="ads-cell-change">${escape(changeLabel(value,prior ?? (old ? null : 0),column.type))}</small>` : ''}</td>`; }).join('')}</tr>`).join('');
    $('adsTable').innerHTML = `${cols.length ? `<div class="ads-table-scroll" tabindex="0" role="region" aria-label="${escape(getReport(state.data.preset).label)} table"><table><thead><tr>${header}</tr></thead><tbody>${body || `<tr><td colspan="${cols.length}">No rows match this selection.</td></tr>`}</tbody></table></div>` : '<p>Select at least one column.</p>'}<div class="ads-pagination"><span>${rows.length ? `${start+1}–${Math.min(start+state.pageSize,rows.length)}` : '0'} of ${rows.length.toLocaleString()} rows</span><div><button type="button" data-page="previous" ${state.page === 0 ? 'disabled' : ''}>Previous</button><span>${state.page+1} / ${pages}</span><button type="button" data-page="next" ${state.page+1 >= pages ? 'disabled' : ''}>Next</button></div></div>`;
  }
  function exportCsv(daily = false) {
    const data = state.data;
    if (!data) return;
    const definition = getReport(data.preset);
    const metadata = [ ['Report',definition.label],['Customer ID',data.account.customerId],['Account',data.account.descriptiveName],['Currency',data.account.currencyCode],['Timezone',data.account.timeZone],['Report dates',`${data.range.startDate} / ${data.range.endDate}`],['Comparison dates',data.previous ? `${data.previous.startDate} / ${data.previous.endDate}` : 'None'],['Filters',JSON.stringify(data.filters)],['Generated at',data.generatedAt],['Coverage','Complete returned report; Google privacy and report coverage limits may apply'],['Note',definition.note],['Comparison scope',data.filters.thresholds.length ? 'Current-period entities; thresholds are not reapplied to the comparison' : 'Same filters in each period; includes previous-only activity'],['Table search',daily ? '' : state.search],[] ];
    const metrics = metricKeys(definition);
    const cols = daily ? [{key:'date',label:'Date'}, ...metrics.filter(key => !key.includes('Share')).map(key => ({key,label:ADS_METRICS[key].label,metric:true}))] : columns();
    const headerLabel = column => `${column.label}${['money','moneyMicros'].includes(column.type) ? ` (${data.account.currencyCode})` : ['percent','share'].includes(column.type) ? ' (ratio)' : ''}`;
    const headers = [...cols.map(headerLabel), ...(data.previous ? (daily ? ['Comparison date'] : []).concat(cols.filter(column => column.metric).map(column => `Previous ${headerLabel(column)}`)) : [])];
    const oldRows = new Map(data.previousRows.map(row => [row.key,row]));
    const rows = daily ? data.series : tableRows();
    const lines = rows.map((row,index) => {
      const old = daily ? data.previousSeries[index] : oldRows.get(row.key);
      const values = cols.map(column => { const value = daily ? row[column.key] : rowValue(row,column); return column.type === 'moneyMicros' && value != null ? Number(value)/1e6 : column.type === 'country' ? countryName(value) : value; });
      if (data.previous) { if (daily) values.push(old?.date || ''); values.push(...cols.filter(column => column.metric).map(column => daily ? old?.[column.key] ?? '' : old?.metrics[column.key] ?? '')); }
      return values;
    });
    if (daily && data.previousSeries.length > data.series.length) {
      for (const old of data.previousSeries.slice(data.series.length)) lines.push([...cols.map(() => ''), old.date, ...cols.filter(column => column.metric).map(column => old[column.key] ?? '')]);
    }
    const csv = '\uFEFF' + [...metadata,headers,...lines].map(row => row.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = `google-ads-${data.account.customerId}-${data.preset}${daily ? '-daily' : ''}-${data.range.startDate}-${data.range.endDate}.csv`; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  }
  function reset() {
    state.loadingFor = '';
    state.optionsToken++; invalidate(); state.accounts = []; state.options = null; state.optionsFor = ''; state.data = null; state.stale = false; state.pendingFilters = null;
    void store?.clear(LAST_RUN);
    if ($('adsCustomer')) $('adsCustomer').innerHTML = option('','Load accessible accounts');
    if ($('adsResult')) $('adsResult').innerHTML = '';
    notice();
    updateRunButton();
    syncLine();
  }
  function mount() {
    const groups = [...new Set(Object.values(ADS_REPORTS).map(definition => definition.group))];
    $('adsPreset').innerHTML = groups.map(group => `<optgroup label="${escape(group)}">${Object.entries(ADS_REPORTS).filter(([,definition]) => definition.group === group).map(([id,definition]) => option(id,definition.label)).join('')}</optgroup>`).join('');
    $('adsPreset').value = 'account_overview';
    $('adsCustomer').addEventListener('change', () => void accountChanged());
    $('adsPreset').addEventListener('change', () => { invalidate(); updateReport(); });
    for (const id of ['adsRange','adsCompare','adsStart','adsEnd','adsCompareStart','adsCompareEnd']) $(id).addEventListener('change', () => { invalidate(); updateDates(); });
    $('adsFilters').addEventListener('input', () => { invalidate(); updateFilterCount(); });
    $('adsCampaign').addEventListener('change',() => { fillAdGroups(); updateFilterCount(); });
    document.querySelectorAll('#adsFilters select[multiple]').forEach(enhanceMultiSelect);
    $('adsAddThreshold').addEventListener('click',() => addThreshold());
    $('adsThresholds').addEventListener('click',event => { const button = event.target.closest('[data-remove-condition]'); if (button) { button.closest('.ads-threshold').remove(); invalidate(); updateFilterCount(); } });
    $('adsResetFilters').addEventListener('click', () => { document.querySelectorAll('#adsFilters input,#adsFilters select').forEach(el => { if (el.multiple) [...el.options].forEach(option => option.selected = false); else el.value = ''; }); $('adsThresholds').innerHTML = ''; fillAdGroups(); invalidate(); updateReport(); });
    $('adsResult').addEventListener('input', event => { if (event.target.id === 'adsTableSearch') { state.search = event.target.value; state.page = 0; renderTable(); } });
    $('adsResult').addEventListener('change', event => {
      if (event.target.id === 'adsPageSize') { state.pageSize = Number(event.target.value); state.page = 0; renderTable(); }
      if (event.target.id === 'adsHeatMetric') { state.heat = event.target.value; render(); $('adsHeatMetric')?.focus(); }
      if (event.target.dataset.column) { if (event.target.checked) state.visible.add(event.target.dataset.column); else state.visible.delete(event.target.dataset.column); const count = $('adsColumnCount'); if (count) count.textContent = `${state.visible.size}/${columns().length}`; renderTable(); }
    });
    $('adsResult').addEventListener('click',event => {
      const target = event.target.closest('button'); if (!target || !state.data) return;
      if (target.dataset.sort) { state.sort = {key:target.dataset.sort,direction:state.sort.key === target.dataset.sort ? -state.sort.direction : -1}; renderTable(); }
      if (target.dataset.page) { state.page += target.dataset.page === 'next' ? 1 : -1; renderTable(); }
      if (target.id === 'adsExport') exportCsv();
      if (target.id === 'adsExportDaily') exportCsv(true);
    });
    document.addEventListener('click', event => { const picker = document.querySelector('#adsResult .ads-columns[open]'); if (picker && !picker.contains(event.target)) picker.open = false; });
    document.addEventListener('keydown', event => { if (event.key !== 'Escape') return; const picker = document.querySelector('#adsResult .ads-columns[open]'); if (picker) { picker.open = false; picker.querySelector('summary')?.focus(); } });
    $('adsNotice')?.addEventListener('click', event => { if (event.target.closest('[data-ads-retry]')) void run(); });
    updateReport(); updateRunButton();
  }
  return { mount, setAccounts, accountChanged, run, reset };
}
