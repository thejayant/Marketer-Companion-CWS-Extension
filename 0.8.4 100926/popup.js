// popup.js — stable init + visual render; now mirrors signed-in email in sidebar credits.
import { createAdsUI } from './ads-ui.js';
import { createGbpUI } from './gbp-ui.js';
import { createReportKit, dateSpan, shortDate } from './report-kit.js';
import { createCallPlayer, playerIcon } from './call-player.js';
import { csvCell } from './ads-reporting.js';

const $ = id => document.getElementById(id);
const qsa = sel => Array.from(document.querySelectorAll(sel));
// safe binder
const on = (id, evt, fn) => {
  const el = $(id);
  if (el) el.addEventListener(evt, fn);
};


function surfaceError(e){
  console.error(e);
  clearResult(`❌ ${e?.message || e}`);
}
function safe(fn){ try { return fn(); } catch(e){ surfaceError(e); } }

/* ---------- shared single-calendar date ranges ---------- */
const DATE_RANGE_CONTROLS = new Map();
let OPEN_DATE_RANGE = null;
let OVERLAY_POSITION_FRAME = 0;

/* ==========================================================================
   VIEWPORT OVERLAY
   Popovers anchored to a control inside a scrolling panel get clipped by that
   panel. These lift the element to <body>, position it against the viewport,
   and put it back on close. Ported from the Codex build.
   ========================================================================== */
function overlayViewportBounds(){
  const edge = 12;
  const bounds = {
    top: edge,
    right: Math.max(edge, window.innerWidth - edge),
    bottom: Math.max(edge, window.innerHeight - edge),
    left: edge
  };
  const topbar = document.querySelector('.topbar');
  const topbarRect = topbar?.getBoundingClientRect();
  if (topbarRect && topbarRect.bottom > 0 && topbarRect.bottom < window.innerHeight){
    bounds.top = Math.max(bounds.top, topbarRect.bottom + 8);
  }
  const blockers = document.documentElement.dataset.mode === 'panel'
    ? [document.querySelector('.sidebar')]
    : [document.querySelector('.foot')];
  blockers.forEach(blocker => {
    if (!blocker || getComputedStyle(blocker).display === 'none') return;
    const rect = blocker.getBoundingClientRect();
    if (rect.top > bounds.top && rect.top < bounds.bottom){
      bounds.bottom = Math.min(bounds.bottom, rect.top - 8);
    }
  });
  return bounds;
}
function resetViewportOverlay(overlay){
  if (!overlay) return;
  overlay.classList.remove('viewport-overlay');
  overlay.removeAttribute('data-overlay-placement');
  ['top','right','bottom','left','width','maxHeight'].forEach(name => {
    overlay.style[name] = '';
  });
  const parent = overlay.__viewportOverlayParent;
  const next = overlay.__viewportOverlayNext;
  if (parent){
    if (next?.parentNode === parent) parent.insertBefore(overlay, next);
    else parent.appendChild(overlay);
  }
  delete overlay.__viewportOverlayParent;
  delete overlay.__viewportOverlayNext;
}
function mountViewportOverlay(overlay){
  if (!overlay || overlay.parentElement === document.body) return;
  overlay.__viewportOverlayParent = overlay.parentNode;
  overlay.__viewportOverlayNext = overlay.nextSibling;
  document.body.appendChild(overlay);
}
function positionViewportOverlay(anchor, overlay, {
  width=286,
  maxHeight=360,
  align='start'
} = {}){
  if (!anchor || !overlay || overlay.hidden || overlay.classList.contains('hidden')) return;
  const bounds = overlayViewportBounds();
  const anchorRect = anchor.getBoundingClientRect();
  const availableWidth = Math.max(0, bounds.right - bounds.left);
  const overlayWidth = Math.min(width, availableWidth);

  mountViewportOverlay(overlay);
  overlay.classList.add('viewport-overlay');
  overlay.style.width = `${overlayWidth}px`;
  // Natural height is measured unclamped, which momentarily lets the inner
  // scroll box grow to its full content. That stops it overflowing, and the
  // browser resets its scrollTop to 0 — so anything scrolled inside the overlay
  // is noted first and put back once the clamp is on again.
  const scrolled = Array.from(overlay.querySelectorAll('*'))
    .filter(el => el.scrollTop > 0)
    .map(el => [el, el.scrollTop]);
  overlay.style.maxHeight = 'none';
  overlay.style.top = '0px';
  overlay.style.left = '0px';

  const gap = 7;
  const naturalHeight = Math.min(Math.max(overlay.scrollHeight, overlay.offsetHeight), maxHeight);
  const roomBelow = Math.max(0, bounds.bottom - anchorRect.bottom - gap);
  const roomAbove = Math.max(0, anchorRect.top - bounds.top - gap);
  const placeAbove = naturalHeight > roomBelow && roomAbove > roomBelow;
  const availableHeight = Math.max(80, placeAbove ? roomAbove : roomBelow);
  const overlayHeight = Math.min(naturalHeight, availableHeight, maxHeight);
  let left = align === 'end' ? anchorRect.right - overlayWidth : anchorRect.left;
  left = Math.min(Math.max(left, bounds.left), bounds.right - overlayWidth);
  const top = placeAbove
    ? Math.max(bounds.top, anchorRect.top - gap - overlayHeight)
    : Math.min(anchorRect.bottom + gap, bounds.bottom - overlayHeight);

  overlay.style.left = `${Math.round(left)}px`;
  overlay.style.top = `${Math.round(top)}px`;
  overlay.style.maxHeight = `${Math.floor(overlayHeight)}px`;
  overlay.dataset.overlayPlacement = placeAbove ? 'top' : 'bottom';
  scrolled.forEach(([el, top]) => {
    el.scrollTop = Math.min(top, Math.max(0, el.scrollHeight - el.clientHeight));
  });
}
function positionOpenOverlays(){
  if (OPEN_DATE_RANGE && !OPEN_DATE_RANGE.popover.hidden){
    positionViewportOverlay(OPEN_DATE_RANGE.trigger, OPEN_DATE_RANGE.popover, {
      width: 286,
      maxHeight: 360,
      align: 'start'
    });
  }
  const gaMenu = $('gaKeyEventMenu');
  if (gaMenu && !gaMenu.classList.contains('hidden')){
    positionViewportOverlay($('gaKeyEventToggle'), gaMenu, {
      width: 280,
      maxHeight: 300,
      align: document.documentElement.dataset.mode === 'panel' ? 'start' : 'end'
    });
  }
}
function scheduleOverlayPosition(){
  if (OVERLAY_POSITION_FRAME) return;
  OVERLAY_POSITION_FRAME = requestAnimationFrame(() => {
    OVERLAY_POSITION_FRAME = 0;
    positionOpenOverlays();
  });
}
window.addEventListener('resize', scheduleOverlayPosition);
// Capture phase, so scrolling any panel behind the overlay keeps it on its
// anchor. Scrolling *inside* the overlay must not trigger that: repositioning
// re-measures the overlay unclamped, which drops the inner list back to the top
// on every wheel tick and makes it look like the list will not scroll at all.
document.addEventListener('scroll', (event) => {
  const target = event.target;
  if (target instanceof Element && target.closest('.viewport-overlay')) return;
  scheduleOverlayPosition();
}, true);

function dateRangeParse(value){
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
}
function dateRangeIso(date){
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
function dateRangeShift(date, days){
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  next.setDate(next.getDate() + days);
  return next;
}
function dateRangeMaxDate(state){
  const max = new Date();
  max.setHours(12, 0, 0, 0);
  max.setDate(max.getDate() - Math.max(0, Number(state.root.dataset.maxOffset || 0)));
  return max;
}
function dateRangeFormat(value){
  const date = dateRangeParse(value);
  return date ? new Intl.DateTimeFormat('en-GB', { day:'2-digit', month:'short', year:'numeric' }).format(date) : '';
}
function dateRangeLabel(state){
  const start = state.start.value;
  const end = state.end.value;
  if (!start) return 'Select date range';
  if (!end) return `${dateRangeFormat(start)} – Select end`;
  // When both ends fall in the same year, print the year once. "15 Jun – 04 Aug
  // 2026" fits the control; the doubled year did not, and truncated to "04 A…".
  const sameYear = String(start).slice(0, 4) === String(end).slice(0, 4);
  const startText = sameYear
    ? dateRangeFormat(start).replace(/\s+\d{4}$/, '')
    : dateRangeFormat(start);
  return `${startText} – ${dateRangeFormat(end)}`;
}
function dateRangeSync(state){
  if (!state) return;
  const value = state.root.querySelector('[data-date-range-value]');
  if (value) value.textContent = dateRangeLabel(state);
  state.trigger.title = dateRangeLabel(state);
}
function dateRangeClose(state, { restoreFocus=false } = {}){
  if (!state) return;
  state.popover.hidden = true;
  resetViewportOverlay(state.popover);
  state.trigger.setAttribute('aria-expanded', 'false');
  state.selecting = false;
  state.draftStart = '';
  state.hover = '';
  if (OPEN_DATE_RANGE === state) OPEN_DATE_RANGE = null;
  if (restoreFocus) state.trigger.focus();
}
function dateRangeRender(state){
  const first = new Date(state.view.getFullYear(), state.view.getMonth(), 1, 12);
  const offset = (first.getDay() + 6) % 7;
  const gridStart = dateRangeShift(first, -offset);
  const maxDate = dateRangeMaxDate(state);
  const maxIso = dateRangeIso(maxDate);
  const nextMonth = new Date(first.getFullYear(), first.getMonth() + 1, 1, 12);
  const maxMonth = new Date(maxDate.getFullYear(), maxDate.getMonth(), 1, 12);
  const rangeStart = state.selecting ? state.draftStart : state.start.value;
  const rangeEnd = state.selecting ? state.hover : state.end.value;
  const low = rangeStart && rangeEnd ? (rangeStart < rangeEnd ? rangeStart : rangeEnd) : '';
  const high = rangeStart && rangeEnd ? (rangeStart > rangeEnd ? rangeStart : rangeEnd) : '';
  const monthLabel = new Intl.DateTimeFormat('en-GB', { month:'long', year:'numeric' }).format(first);
  const weekdays = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  const days = Array.from({ length:42 }, (_, index) => {
    const date = dateRangeShift(gridStart, index);
    const iso = dateRangeIso(date);
    const outside = date.getMonth() !== first.getMonth();
    const disabled = iso > maxIso;
    const isStart = !!rangeStart && iso === rangeStart;
    const isEnd = !!rangeEnd && iso === rangeEnd;
    const inRange = !!low && iso >= low && iso <= high;
    const isToday = iso === dateRangeIso(new Date());
    const classes = [
      'date-range-day', outside ? 'is-outside' : '', disabled ? 'is-disabled' : '',
      inRange ? 'is-in-range' : '', isStart ? 'is-start' : '', isEnd ? 'is-end' : '',
      isToday ? 'is-today' : ''
    ].filter(Boolean).join(' ');
    const fullLabel = new Intl.DateTimeFormat('en-GB', { weekday:'long', day:'numeric', month:'long', year:'numeric' }).format(date);
    return `<button type="button" class="${classes}" data-range-day="${iso}" aria-label="${fullLabel}" ${disabled ? 'disabled' : ''}>${date.getDate()}</button>`;
  }).join('');

  state.popover.innerHTML = `
    <div class="date-range-calendar__head">
      <button type="button" class="date-range-nav" data-range-nav="prev" aria-label="Previous month">&#8249;</button>
      <strong>${monthLabel}</strong>
      <button type="button" class="date-range-nav" data-range-nav="next" aria-label="Next month" ${nextMonth > maxMonth ? 'disabled' : ''}>&#8250;</button>
    </div>
    <div class="date-range-weekdays" aria-hidden="true">${weekdays.map(day => `<span>${day}</span>`).join('')}</div>
    <div class="date-range-days" role="grid">${days}</div>
    <div class="date-range-calendar__foot">
      <span>${state.selecting ? 'Choose the end date' : (state.start.value && state.end.value ? dateRangeLabel(state) : 'Choose the start date')}</span>
    </div>`;
}
function dateRangeOpen(state){
  if (!state) return;
  if (OPEN_DATE_RANGE && OPEN_DATE_RANGE !== state) dateRangeClose(OPEN_DATE_RANGE);
  const initial = dateRangeParse(state.start.value) || dateRangeParse(state.end.value) || dateRangeMaxDate(state);
  state.view = new Date(initial.getFullYear(), initial.getMonth(), 1, 12);
  state.selecting = false;
  state.draftStart = '';
  state.hover = '';
  dateRangeRender(state);
  state.popover.hidden = false;
  state.trigger.setAttribute('aria-expanded', 'true');
  OPEN_DATE_RANGE = state;
  positionOpenOverlays();
  requestAnimationFrame(() => {
    const focusIso = state.start.value || dateRangeIso(dateRangeMaxDate(state));
    state.popover.querySelector(`[data-range-day="${focusIso}"]`)?.focus({ preventScroll:true });
    // Swapping the preset select for the custom control can move the scroll
    // container a frame later. Re-anchor once that layout has settled.
    positionOpenOverlays();
  });
}
function dateRangeOpenFor(startId){
  const state = DATE_RANGE_CONTROLS.get(startId);
  if (state) requestAnimationFrame(() => dateRangeOpen(state));
}
function syncDateRangeControl(startId){
  dateRangeSync(DATE_RANGE_CONTROLS.get(startId));
}
function setDateRangeMode(selectId, startId, custom, { open=false } = {}){
  const select = $(selectId);
  const state = DATE_RANGE_CONTROLS.get(startId);
  const root = state?.root || qsa('[data-date-range]').find(item => item.dataset.startId === startId);
  if (!select || !root) return;
  if (!custom && select.value !== 'custom') select.dataset.lastPreset = select.value;
  select.classList.toggle('date-range-preset-hidden', !!custom);
  root.classList.toggle('hidden', !custom);
  if (custom && open) dateRangeOpenFor(startId);
  if (!custom && state && !state.popover.hidden) dateRangeClose(state);
}
function dateRangeChoose(state, iso){
  if (!state.selecting){
    state.selecting = true;
    state.draftStart = iso;
    state.hover = iso;
    dateRangeRender(state);
    state.popover.querySelector(`[data-range-day="${iso}"]`)?.focus();
    return;
  }
  const start = iso < state.draftStart ? iso : state.draftStart;
  const end = iso < state.draftStart ? state.draftStart : iso;
  state.start.value = start;
  state.end.value = end;
  dateRangeSync(state);
  dateRangeClose(state, { restoreFocus:true });
  state.end.dispatchEvent(new Event('change', { bubbles:true }));
}
function mountDateRanges(){
  qsa('[data-date-range]').forEach(root => {
    const start = $(root.dataset.startId);
    const end = $(root.dataset.endId);
    const trigger = root.querySelector('[data-date-range-trigger]');
    const popover = root.querySelector('[data-date-range-popover]');
    if (!start || !end || !trigger || !popover || root.dataset.dateRangeMounted) return;
    root.dataset.dateRangeMounted = 'true';
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-label', 'Choose date range');
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-label', 'Choose a start and end date');
    const rangeSelect = $(root.dataset.rangeSelectId);
    const presets = root.querySelector('[data-date-range-presets]');
    const state = { root, start, end, trigger, popover, rangeSelect, view:new Date(), selecting:false, draftStart:'', hover:'' };
    DATE_RANGE_CONTROLS.set(start.id, state);
    if (rangeSelect){
      if (rangeSelect.value !== 'custom') rangeSelect.dataset.lastPreset = rangeSelect.value;
      rangeSelect.addEventListener('change', () => {
        if (rangeSelect.value !== 'custom') rangeSelect.dataset.lastPreset = rangeSelect.value;
      });
      setDateRangeMode(rangeSelect.id, start.id, rangeSelect.value === 'custom');
    }
    dateRangeSync(state);
    trigger.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      if (popover.hidden) dateRangeOpen(state);
      else dateRangeClose(state);
    });
    presets?.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      if (!rangeSelect) return;
      dateRangeClose(state);
      const fallback = rangeSelect.dataset.lastPreset
        || Array.from(rangeSelect.options || []).find(option => option.value === '28')?.value
        || Array.from(rangeSelect.options || []).find(option => option.value !== 'custom')?.value
        || '';
      rangeSelect.value = fallback;
      setDateRangeMode(rangeSelect.id, start.id, false);
      rangeSelect.dispatchEvent(new Event('change', { bubbles:true }));
      rangeSelect.focus();
    });
    popover.addEventListener('click', event => {
      // Rendering a new month/day grid detaches the clicked button before the
      // event reaches document. Keep calendar interactions inside this control
      // so the outside-click handler cannot mistake them for external clicks.
      event.stopPropagation();
      const nav = event.target.closest('[data-range-nav]')?.dataset.rangeNav;
      if (nav){
        state.view = new Date(state.view.getFullYear(), state.view.getMonth() + (nav === 'next' ? 1 : -1), 1, 12);
        dateRangeRender(state);
        state.popover.querySelector(`[data-range-nav="${nav}"]:not(:disabled)`)?.focus();
        return;
      }
      const iso = event.target.closest('[data-range-day]:not(:disabled)')?.dataset.rangeDay;
      if (iso) dateRangeChoose(state, iso);
    });
    popover.addEventListener('mouseover', event => {
      if (!state.selecting) return;
      const iso = event.target.closest('[data-range-day]:not(:disabled)')?.dataset.rangeDay;
      if (!iso || iso === state.hover) return;
      state.hover = iso;
      // Restyled in place: redrawing would replace the day being pressed, and
      // the browser drops a click whose button vanished halfway through.
      const [low, high] = [state.draftStart, iso].sort();
      popover.querySelectorAll('[data-range-day]').forEach(day => {
        const date = day.dataset.rangeDay;
        day.classList.toggle('is-in-range', date >= low && date <= high);
        day.classList.toggle('is-end', date === iso);
      });
    });
    popover.addEventListener('keydown', event => {
      if (event.key === 'Escape'){
        event.preventDefault();
        dateRangeClose(state, { restoreFocus:true });
        return;
      }
      const current = event.target.closest('[data-range-day]')?.dataset.rangeDay;
      const steps = { ArrowLeft:-1, ArrowRight:1, ArrowUp:-7, ArrowDown:7 };
      if (!current || steps[event.key] == null) return;
      event.preventDefault();
      const next = dateRangeShift(dateRangeParse(current), steps[event.key]);
      if (dateRangeIso(next) > dateRangeIso(dateRangeMaxDate(state))) return;
      if (next.getMonth() !== state.view.getMonth()){
        state.view = new Date(next.getFullYear(), next.getMonth(), 1, 12);
        dateRangeRender(state);
      }
      state.popover.querySelector(`[data-range-day="${dateRangeIso(next)}"]`)?.focus();
    });
  });
  document.addEventListener('click', event => {
    if (!OPEN_DATE_RANGE) return;
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    const clickedInside = path.includes(OPEN_DATE_RANGE.root)
      || OPEN_DATE_RANGE.root.contains(event.target);
    if (!clickedInside) dateRangeClose(OPEN_DATE_RANGE);
  });
}


const SIDEBAR_STATE_KEY = 'mc_sidebar_collapsed';
function isCompactPopup(){
  const root = document.documentElement;
  if (!root || root.dataset.mode !== 'popup') return false;
  const width = window.innerWidth || root.clientWidth || 0;
  const height = window.innerHeight || root.clientHeight || 0;
  return width <= 800 && height <= 600;
}
function shouldPersistSidebarState(){
  return !isCompactPopup();
}
function setSidebarCollapsed(collapsed, persist=true){
  const shell = document.querySelector('.shell');
  if(!shell) return;
  shell.classList.toggle('sidebar-collapsed', !!collapsed);
  $('collapseSidebar')?.setAttribute('aria-expanded', String(!collapsed));
  if(persist && chrome?.storage?.local){ chrome.storage.local.set({[SIDEBAR_STATE_KEY]: !!collapsed}); }
}
async function initSidebarUX(){
  if (isCompactPopup()) {
    setSidebarCollapsed(true, false);
  } else {
    try{
      const v = await chrome.storage.local.get(SIDEBAR_STATE_KEY);
      setSidebarCollapsed(!!v[SIDEBAR_STATE_KEY], false);
    }catch(e){ /* ignore */ }
  }
  on('collapseSidebar','click', ()=> {
    const shell = document.querySelector('.shell');
    setSidebarCollapsed(!shell?.classList.contains('sidebar-collapsed'), shouldPersistSidebarState());
  });
  on('sidebarFab','click', ()=>setSidebarCollapsed(false, shouldPersistSidebarState()));
  // In the popup the open menu lies over the report; a click beside it closes it.
  document.addEventListener('click', event => {
    if (!isCompactPopup() || event.target.closest?.('.sidebar')) return;
    if (!document.querySelector('.shell.sidebar-collapsed')) setSidebarCollapsed(true, false);
  });

  // In the side panel the navigation is a horizontal bar that is wider than the
  // panel, so the last entries sit off-screen. The bar already scrolls
  // sideways, but a mouse wheel only produces deltaY, so it felt stuck: turn a
  // vertical wheel into horizontal travel, and mark the bar while either end is
  // still off-screen so the stylesheet can fade that edge.
  const bar = document.querySelector('.sidebar');
  if (bar){
    const edges = () => {
      const more = bar.scrollWidth > bar.clientWidth + 2;
      bar.classList.toggle('has-more-start', more && bar.scrollLeft > 2);
      bar.classList.toggle('has-more-end', more && bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 2);
    };
    bar.addEventListener('wheel', event => {
      if (bar.scrollWidth <= bar.clientWidth + 2) return;
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      bar.scrollLeft += event.deltaY;
      edges();
      event.preventDefault();
    }, { passive:false });
    bar.addEventListener('scroll', edges, { passive:true });
    bar.addEventListener('keyup', edges, { passive:true });
    if (typeof ResizeObserver === 'function') new ResizeObserver(edges).observe(bar);
    edges();
  }
}

const state = {
  sites: [],
  perf: { range:'30', wholeProperty:false, cache:null },
  callrail: { inited:false, last:null },
  ui: {
    siteFilter:'',
    sitesCache:null,
    panelLoads: {
      onPage: false,
      structuredData: false
    }
  }
};

function formatRelativeTime(ts){
  const value = Number(ts || 0);
  if (!value) return '';
  const diff = Math.max(0, Date.now() - value);
  if (diff < 45000) return 'just now';
  const minutes = Math.round(diff / 60000);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}
function buildCacheText(cache, labels={}){
  if (!cache) return '';
  const when = formatRelativeTime(cache.fetchedAt);
  const suffix = when ? ` ${when}` : '';
  if (cache.stale) return `${labels.stale || 'Refresh failed. Showing cached data'}${suffix}.`;
  if (cache.source === 'cache') return `${labels.cached || 'Using cached data'}${suffix}.`;
  if (cache.source === 'mixed') return `${labels.mixed || 'Using a mix of fresh and cached data'}${suffix}.`;
  return `${labels.network || 'Updated'}${suffix}.`;
}
function setCacheNote(id, cache, labels={}){
  const el = $(id);
  if (!el) return;
  const text = buildCacheText(cache, labels);
  el.textContent = text;
  el.classList.toggle('hidden', !text);
  el.classList.toggle('is-stale', !!cache?.stale);
}
function combineCacheMeta(items){
  const list = (items || []).filter(Boolean);
  if (!list.length) return null;
  const source = list.every(item => item.source === 'network')
    ? 'network'
    : list.every(item => item.source === 'cache')
      ? 'cache'
      : 'mixed';
  const fetchedAt = list.reduce((max, item) => Math.max(max, Number(item?.fetchedAt || 0)), 0);
  return {
    source,
    fetchedAt,
    stale: list.some(item => item.stale)
  };
}

function kv(k,v){ return `<div class="row kv"><div class="k">${k}</div><div>${v}</div></div>`; }
function badge(s, cls=''){ return `<span class="badge ${cls}">${s}</span>`; }
function stateBadge(s){
  const t = String(s||'').toLowerCase();
  if(/(valid|passed|ok|good|on google|submitted|success|100|90|allowed)/.test(t)) return badge(s,'good');
  if(/(warning|partial|unknown|needs|medium)/.test(t)) return badge(s,'ok');
  if(/(error|fail|not on google|blocked|denied|slow|poor|noindex)/.test(t)) return badge(s,'bad');
  return badge(s);
}
function escapeHtml(s){
  return String(s).replace(/[&<>"']/g, m => (
    { '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m]
  ));
}
function formatDurationShort(seconds){
  const total = Math.max(0, Math.round(Number(seconds || 0)));
  if (!total) return '0s';
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours) return `${hours}h ${minutes}m`;
  if (minutes) return `${minutes}m ${secs}s`;
  return `${secs}s`;
}
function formatMetricValue(value, type='number', digits=0){
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return '0';
  if (type === 'percent') return `${(num * 100).toFixed(digits)}%`;
  if (type === 'decimal') return num.toFixed(digits);
  if (type === 'duration') return formatDurationShort(num);
  if (digits > 0) {
    return num.toLocaleString(undefined, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    });
  }
  return num.toLocaleString();
}
const MAIN_EMPTY_STATE = `
  <div class="empty-state">
    <span class="empty-state__icon">↗</span>
    <div>
      <strong>Pick a workflow and run a check.</strong>
      <p>Indexing, Tag Assistant, performance, and on-page audits render here after each action.</p>
    </div>
  </div>
`;
const PANEL_STATE = {
  navGbp: { showSCContext:false },
  navBlend: {
    showSCContext: false
  },
  navIndex: {
    showSCContext: true
  },
  navAnalytics: {
    showSCContext: false
  },
  navPerf: {
    showSCContext: true
  },
  navCallRail: {
    showSCContext: false
  },
  navGoogleAds: {
    showSCContext: false
  },
  navMerchant: {
    showSCContext: false
  },
  navOnPage: {
    showSCContext: false
  },
  navStructuredData: {
    showSCContext: false
  },
  navSettings: {
    showSCContext: false
  }
};
const RESULT_TARGETS = {
  navGbp: 'gbpResult',
  navBlend: 'blendResult',
  navIndex: 'indexResult',
  navPerf: 'perfResult',
  navOnPage: 'onPageResult',
  navStructuredData: 'structuredDataResult',
  navAnalytics: 'gaResult',
  navCallRail: 'crResult',
  navGoogleAds: 'adsResult',
  navMerchant: 'merchantResult'
};
function animateIn(el){
  if (!el) return;
  el.classList.remove('is-entering');
  void el.offsetWidth;
  el.classList.add('is-entering');
}
function inferStatusTone(msg=''){
  const text = String(msg).toLowerCase();
  if (/(❌|error|failed|denied|invalid|could not|not available)/.test(text)) return 'error';
  if (/(⚠️|warning|pick|select|enter|sign in|no data)/.test(text)) return 'warn';
  return 'info';
}
function statusCard(msg, { actionLabel='', actionType='', actionTarget='', forceTone='' } = {}){
  const tone = forceTone || inferStatusTone(msg);
  const icon = tone === 'error' ? '!' : tone === 'warn' ? '•' : 'i';
  const action = actionLabel && actionType && actionTarget
    ? `<button type="button" class="status-card__action" data-status-${actionType}="${escapeHtml(actionTarget)}">${escapeHtml(actionLabel)}</button>`
    : '';
  return `
    <div class="status-card ${tone}">
      <span class="status-card__icon">${icon}</span>
      <div>
        <strong>${tone === 'error' ? 'Something needs attention' : tone === 'warn' ? 'Action needed' : 'Status update'}</strong>
        <p>${escapeHtml(msg)}</p>
        ${action}
      </div>
    </div>
  `;
}
function apiErrorFromResponse(response, fallback='Request failed.'){
  const error = new Error(response?.error || fallback);
  error.code = response?.code || 'unknown';
  error.retryable = !!response?.retryable;
  error.retryAfterSeconds = Math.max(0, Number(response?.retryAfterSeconds || 0));
  error.detail = response?.detail || '';
  return error;
}
function normalizeApiError(error){
  if (error instanceof Error) return error;
  return apiErrorFromResponse(error, String(error || 'Request failed.'));
}
function statusCardForError(error, { retryTarget='' } = {}){
  const current = normalizeApiError(error);
  if (current.code === 'auth_required' || current.code === 'auth_expired'){
    return statusCard(current.message, { actionLabel:'Open Settings', actionType:'nav', actionTarget:'navSettings', forceTone:'error' });
  }
  if (current.retryable && retryTarget){
    return statusCard(current.message, { actionLabel:'Retry', actionType:'retry', actionTarget:retryTarget, forceTone:'error' });
  }
  return statusCard(current.message, { forceTone:'error' });
}
function renderApiError(targetId, error, retryTarget=''){
  renderHtml(targetId, statusCardForError(error, { retryTarget }));
}
/* ---------- report plumbing shared by every panel ---------- */
// Bumped whenever the account or client changes. A load that started before the
// bump belongs to someone else's data and must not reach the screen.
let REPORT_EPOCH = 0;

// Marks a panel's buttons as working without touching `disabled`, which
// setEnabled() owns.
function setReportBusy(ids, busy){
  ids.forEach(id => {
    const button = $(id);
    if (!button) return;
    if (busy) button.setAttribute('aria-busy', 'true');
    else button.removeAttribute('aria-busy');
  });
}
// One load at a time per panel. A second click on the same settings is ignored;
// a changed setting is remembered and loaded as soon as the current one ends,
// so what is on screen always matches the controls.
function latestOnly(signature, work){
  let running = null;
  let next = null;
  return async function run(options = {}){
    const wanted = signature();
    if (running !== null){
      next = wanted === running ? null : options;
      return;
    }
    running = wanted;
    try{ await work(options); }
    finally{ running = null; }
    if (next){
      const queued = next;
      next = null;
      await run(queued);
    }
  };
}
function controlSignature(ids, extra=''){
  return JSON.stringify([ids.map(id => {
    const el = $(id);
    return el ? (el.type === 'checkbox' ? el.checked : el.value) : null;
  }), extra]);
}
// Redraws a section without losing what the user is doing in it: the focused
// control, the caret, and how far each table is scrolled sideways.
function redraw(host, html){
  const active = document.activeElement;
  let selector = '';
  let caret = null;
  if (active && host.contains(active)){
    const own = active.id ? `#${CSS.escape(active.id)}`
      : Array.from(active.attributes).filter(a => a.name.startsWith('data-'))
          .map(a => `[${a.name}="${CSS.escape(a.value)}"]`).join('');
    const section = active.closest('[data-blend-section]')?.getAttribute('data-blend-section');
    if (own) selector = `${section && !active.id ? `[data-blend-section="${CSS.escape(section)}"] ` : ''}${own}`;
    if (active.matches('input[type="search"],input[type="text"]')) caret = [active.selectionStart, active.selectionEnd];
  }
  const scrolled = Array.from(host.querySelectorAll('.blend-table-shell')).map(el => el.scrollLeft);
  host.innerHTML = html;
  host.querySelectorAll('.blend-table-shell').forEach((el, index) => { if (scrolled[index]) el.scrollLeft = scrolled[index]; });
  if (!selector) return;
  const again = host.querySelector(selector);
  again?.focus({ preventScroll:true });
  if (again && caret) again.setSelectionRange(caret[0], caret[1]);
}
// A report built from many requests can lose a few. Say so, instead of letting
// a failed request read as "no data".
function reportNotice(results, retryTarget){
  const sent = results.filter(Boolean);
  const failed = sent.filter(result => !result.ok);
  if (!failed.length) return '';
  const reasons = Array.from(new Set(failed.map(result => result.error).filter(Boolean))).slice(0, 2).join(' ');
  return statusCard(`${failed.length} of ${sent.length} requests did not load, so some figures are missing. ${reasons}`,
    { actionLabel:'Retry', actionType:'retry', actionTarget:retryTarget, forceTone:'warn' });
}
function withTimeout(promise, ms, message){
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); })
  ]).finally(() => clearTimeout(timer));
}
// Short confirmations. They used to be written into whichever report was open,
// replacing it.
let TOAST_TIMER = 0;
function notify(message, { error=false } = {}){
  let toast = $('appToast');
  if (!toast){
    toast = document.createElement('div');
    toast.id = 'appToast';
    toast.className = 'app-toast';
    toast.setAttribute('role', 'status');
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.toggle('is-error', error);
  toast.classList.add('is-on');
  clearTimeout(TOAST_TIMER);
  TOAST_TIMER = setTimeout(() => toast.classList.remove('is-on'), error ? 8000 : 4000);
}
// Messages about the property list belong to the Search Console panels, and
// only while those have no report of their own.
function showSitesNotice(html){
  ['perfResult', 'indexResult'].forEach(id => {
    const el = $(id);
    if (!el || (id === 'perfResult' && PERF.data)) return;
    if (Array.from(el.children).every(child => child.classList.contains('status-card'))) el.innerHTML = html;
  });
}
function clearGoogleReports(){
  REPORT_EPOCH += 1;
  GA.reportToken = (GA.reportToken || 0) + 1;
  PERF.data = null;
  BLEND.data = null;
  gaResetExport();
  BLEND.raw = null;
  ['perfResult', 'indexResult', 'gaResult', 'merchantResult', 'blendResult'].forEach(id => { if ($(id)) $(id).innerHTML = ''; });
  clearReportHost(['perf'], 'perfSections');
  clearReportHost(['blend'], 'blendSections');
  clearReportHost(['ga', 'gaEvents'], 'gaReport');
  clearReportHost(Array.from($('merchantPreset')?.options || [], option => `merchant-${option.value}`), 'merchantReport');
  ['loadPerf', 'blendRun', 'gaLoad', 'merchantRun'].forEach(id => { delete SHOWN_SETTINGS[id]; });
  syncRunLabels();
  ['perfCacheStatus', 'blendCacheStatus', 'gaReportCacheStatus'].forEach(id => setCacheNote(id, null));
  void sessionClear(SESSION_KEYS.perf);
  void sessionClear(SESSION_KEYS.blend);
}
function clearCallrailReport(){
  REPORT_EPOCH += 1;
  CR.data = null;
  CR.calls = null;
  CR.callsLoading = false;
  CR.callsToken = (CR.callsToken || 0) + 1;
  CR.callDetails = {};
  CR.openCallId = '';
  CR_PLAYER?.stop();
  CR.lastRows = [];
  CR.filters.sources = null;
  CR.reportCache = null;
  CR.filters.outcome = '';
  CR.filters.callSearch = '';
  if ($('crResult')) $('crResult').innerHTML = '';
  clearReportHost(['cr'], 'crSections');
  delete SHOWN_SETTINGS.crLoad;
  syncRunLabels();
  setCacheNote('crReportCacheStatus', null);
  void sessionClear(SESSION_KEYS.cr);
}
function renderReportLoading(targetId, message){
  renderHtml(targetId, `<div class="report-loading" role="status"><span aria-hidden="true"></span>${escapeHtml(message)}</div>`);
}
function renderHtml(targetId, html){
  const resolvedId = targetId === 'result' ? (RESULT_TARGETS[document.querySelector('.nav button.active')?.id || 'navPerf'] || 'perfResult') : targetId;
  const el = $(resolvedId);
  if (!el) return;
  el.innerHTML = html;
  animateIn(el);
}
function setPropertyMatch(title, message){
  const el = $('propertyMatch');
  if (!el) return;
  el.innerHTML = `<strong>${escapeHtml(title)}</strong>${escapeHtml(message)}`;
}
function setPanelContext(navId){
  const copy = PANEL_STATE[navId] || PANEL_STATE.navPerf;
  const context = $('scContext');
  if (!context) return;
  context.classList.toggle('hidden', !copy.showSCContext);
  // Search Console and Indexing share one property and URL, so the same
  // controls move into whichever bar is open.
  if (copy.showSCContext) $(navMap[navId])?.querySelector('.ws-bar')?.prepend(context);
  syncPageField(navId);
}
function syncPageField(navId=document.querySelector('.nav button.active')?.id){
  $('inspectUrlPill')?.classList.toggle('hidden', navId === 'navPerf' && $('perfScope')?.value !== 'page');
}
function clearResult(msg, targetId){
  const resolvedId = targetId || RESULT_TARGETS[document.querySelector('.nav button.active')?.id || 'navPerf'] || 'perfResult';
  const el = $(resolvedId); if (!el) return;
  if (!msg) {
    el.innerHTML = '';
  } else {
    el.innerHTML = statusCard(msg);
  }
  animateIn(el);
}

/* ---------- shared report view ----------
   Every report is described as data and drawn by report-kit.js. The builders
   below only turn a tab's rows into that description. */
const KIT = createReportKit({ escape: escapeHtml, csvCell });
const REPORT_VIEW_KEY = 'mcReportViews';
let REPORT_VIEW_TIMER = 0;
KIT.onView(views => {
  clearTimeout(REPORT_VIEW_TIMER);
  REPORT_VIEW_TIMER = setTimeout(() => { void sessionSet(REPORT_VIEW_KEY, views); }, 250);
});
const SRC_COLOUR = { gsc:'#1fae5c', ga:'#7f77dd', cr:'#c9871f' };
const COMPACT = new Intl.NumberFormat(undefined, { notation:'compact', maximumFractionDigits:1 });
const compactAxis = value => Math.abs(value) >= 10000 ? COMPACT.format(value) : Number(value.toFixed(2)).toLocaleString();
const FMT = {
  count: value => Number(value || 0).toLocaleString(undefined, { maximumFractionDigits:0 }),
  credit: value => formatAttributedValue(Number(Number(value || 0).toFixed(2))),
  percent: digits => value => `${(Number(value || 0) * 100).toFixed(digits)}%`,
  decimal: digits => value => Number(value || 0).toFixed(digits),
  duration: value => formatDurationShort(value)
};
const DELTA = {
  points: { type:'points', digits:2 },
  pointsDown: { type:'points', digits:1, better:'down' },
  rank: { type:'absolute', digits:1, better:'down' }
};
const COLUMN = {
  clicks: { key:'clicks', label:'Clicks', format:FMT.count },
  impressions: { key:'impressions', label:'Impressions', format:FMT.count },
  ctr: { key:'ctr', label:'CTR', format:FMT.percent(2), sum:false, delta:DELTA.points },
  position: { key:'position', label:'Position', format:FMT.decimal(1), sum:false, bar:false, delta:DELTA.rank },
  sessions: { key:'sessions', label:'Sessions', format:FMT.count },
  keyEvents: { key:'keyEvents', label:'Key events', format:FMT.credit },
  cvr: { key:'cvr', label:'Conv. rate', format:FMT.percent(2), sum:false, delta:DELTA.points },
  calls: { key:'total_calls', label:'Calls', format:FMT.count },
  answered: { key:'answered_calls', label:'Answered', format:FMT.count },
  missedRate: { key:'missedRate', label:'Missed', format:FMT.percent(0), sum:false, delta:DELTA.pointsDown },
  firstTime: { key:'first_time_callers', label:'First-time', format:FMT.count },
  duration: { key:'average_duration', label:'Avg length', format:FMT.duration, sum:false, delta:{ better:'none' } }
};
// Joins a period with the one before it. A row missing from a complete list
// really was zero; one missing from a list cut at `cap` is unknown, and is left
// without a comparison rather than shown as new.
function pairRows(rows, prevRows, { cap=Infinity, compare=true, values, label=row => row.key || '(not set)', extra=() => ({}) }){
  const before = new Map((prevRows || []).map(row => [row.key, row]));
  const usable = compare && before.size > 0;
  const blank = {};
  const make = (row, prev, gone) => Object.assign({
    key: row.key, label: label(row), gone,
    values: values(row),
    prev: usable && (prev || (prevRows.length < cap)) ? values(prev || blank) : null
  }, extra(row));
  const out = rows.map(row => { const prev = before.get(row.key); before.delete(row.key); return make(row, prev, false); });
  if (usable && rows.length < cap){
    before.forEach(prev => out.push(Object.assign(make(prev, prev, true), { values: values(blank) })));
  }
  return out;
}
// The rows that moved a figure most, offered as shortcuts above the report.
function topMoves(tab, rows, column, limit=3){
  return rows.filter(row => row.prev)
    .map(row => ({ row, size: Number(row.values[column.key] || 0) - Number(row.prev[column.key] || 0) }))
    .filter(item => Math.abs(item.size) >= 1)
    .sort((a, b) => Math.abs(b.size) - Math.abs(a.size)).slice(0, limit)
    .map(({ row, size }) => {
      const tone = column.delta?.better === 'down' ? (size < 0 ? 'good' : 'bad') : (size > 0 ? 'good' : 'bad');
      return { label: row.label, tab, row: row.key, gone: row.gone,
        delta: { text: `${column.format(Math.abs(size))} ${column.label.toLowerCase()}`, direction: size > 0 ? 1 : -1, tone } };
    });
}
// Daily values lined up with the dates on the axis. A missing day is zero for a
// count, and a gap for a rate or a rank.
function alignDaily(map, axis, { gap=false } = {}){
  return axis.map(date => {
    const value = map?.get?.(date);
    return value === undefined || value === null || (gap && !Number(value)) ? (gap ? null : 0) : Number(value);
  });
}
function changePhrase(name, current, previous, { plural=true } = {}){
  const now = Number(current || 0), before = Number(previous || 0);
  if (!before) return now ? `${name} ${plural ? 'are' : 'is'} new this period` : '';
  const percent = (now - before) / before * 100;
  if (Math.abs(percent) < 2) return `${name} held steady`;
  return `${name} ${percent > 0 ? 'rose' : 'fell'} ${Math.abs(percent).toFixed(0)}%`;
}
const toneOf = (current, previous) => {
  const before = Number(previous || 0);
  if (!before) return 'neutral';
  const percent = (Number(current || 0) - before) / before * 100;
  return Math.abs(percent) < 2 ? 'neutral' : percent > 0 ? 'good' : 'bad';
};
const periodText = (range, prev) => `${dateSpan(range)}${prev?.start ? `, compared with ${dateSpan(prev)}` : ''}`;
function optionTags(options, current){
  return options.map(([value, label]) => `<option value="${escapeHtml(value)}" ${value === current ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');
}
// What the reader last had open in each report, restored before any report is.
const REPORT_VIEWS_READY = sessionGet(REPORT_VIEW_KEY).then(views => KIT.hydrate(views)).catch(() => {});
// Run reads "Update" while the settings differ from the report on screen.
const SHOWN_SETTINGS = {};
const RUN_SETTINGS = {
  loadPerf: () => controlSignature(['sites','perfScope','perfRange','dateStart','dateEnd','perfCompare'], $('perfScope')?.value === 'page' ? $('inspectUrl')?.value : ''),
  gaLoad: () => controlSignature(['gaProps','gaRange','gaStart','gaEnd','gaCompare', ...(GA.mode === 'keyEvents' ? ['gaKeyBreakdown'] : ['gaDim','gaMetric'])],
    [GA.mode, GA.mode === 'keyEvents' ? gaGetSelectedKeyEvents() : '']),
  crLoad: () => controlSignature(['crAccount','crCompany','crRange','crStart','crEnd','crCompare','crDevice','crLeadStatus','crFirstTime','crMinDur','crMaxDur']),
  blendRun: () => controlSignature(['sites','gaProps','crAccount','crCompany','blendRange','blendStart','blendEnd','blendCompare'], GA.keyEventSelections[gaCurrentPropertyId()] || []),
  merchantRun: () => controlSignature(['merchantAccount','merchantPreset','merchantMethod','merchantRange','merchantStart','merchantEnd','merchantCountry','merchantCategory'])
};
function syncRunLabels(){
  Object.entries(RUN_SETTINGS).forEach(([id, signature]) => {
    const button = $(id);
    if (!button) return;
    const stale = SHOWN_SETTINGS[id] !== undefined && SHOWN_SETTINGS[id] !== signature();
    const label = stale ? 'Update' : 'Run';
    if (button.textContent !== label) button.textContent = label;
    button.title = stale ? 'The settings changed since this report was loaded' : '';
  });
}
function markSettingsShown(buttonId, signature){
  SHOWN_SETTINGS[buttonId] = signature;
  syncRunLabels();
}
// Popovers in a control bar: one open at a time, closed by Escape or a click
// elsewhere. composedPath() is used because a click inside may redraw the very
// element that was clicked.
function mountControlBars(){
  const open = () => qsa('.ws-pop[open]');
  document.addEventListener('click', event => {
    const path = event.composedPath();
    open().forEach(pop => { if (!path.includes(pop)) pop.open = false; });
    setTimeout(syncRunLabels, 0);
  });
  document.addEventListener('change', () => setTimeout(syncRunLabels, 0));
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    open().forEach(pop => { pop.open = false; pop.querySelector('summary')?.focus(); });
  });
}
function clearReportHost(ids, host){
  ids.forEach(id => KIT.forget(id));
  if ($(host)) $(host).innerHTML = '';
}

/* ---------- URL & property helpers ---------- */
function normalizeUrl(raw){
  if (!raw) return null;
  let u = String(raw).trim();
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try {
    const p = new URL(u);
    if (!/^https?:$/.test(p.protocol)) return null;
    p.hash=''; p.username=''; p.password='';
    const host = p.hostname;
    if (host === 'localhost' || host.endsWith('.local') ||
        /^127\./.test(host) || /^10\./.test(host) ||
        /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return null;
    return p.toString();
  } catch { return null; }
}
function propertyCoversUrl(siteUrl, url){
  try{
    if(siteUrl.startsWith('sc-domain:')){
      const domain = siteUrl.split(':')[1];
      const u = new URL(url);
      return u.hostname === domain || u.hostname.endsWith('.'+domain);
    }
    return url.startsWith(siteUrl);
  }catch{ return false; }
}
function setSites(sites){
  state.sites = sites || [];
  const sel = $('sites'); if(!sel) return;
  sel.innerHTML = '';
  for(const s of state.sites){
    const opt = document.createElement('option');
    opt.value = s.siteUrl;
    opt.textContent = s.siteUrl + (s.permissionLevel ? `  (${s.permissionLevel})` : '');
    sel.appendChild(opt);
  }
  syncSitePickerLabel();
  renderSitePicker();
  autoSelectPropertyForUrl();
  renderSettingsSummary();
}
function syncSitePickerLabel(){
  const label = $('sitePickerLabel');
  const sel = $('sites');
  if (!label || !sel) return;
  const chosen = sel.selectedOptions?.[0]?.textContent || '';
  label.textContent = sel.options.length ? (chosen.trim().replace(/^sc-domain:/, '').replace(/\s*\(site\w+\)\s*$/, '') || 'Select property') : 'No properties';
  label.title = chosen.trim();
}
function renderSitePicker(filterText=''){
  const list = $('sitePickerList');
  const sel = $('sites');
  if (!list || !sel) return;
  const current = sel.value || '';
  const needle = String(filterText || state.ui.siteFilter || '').trim().toLowerCase();
  const items = state.sites.filter(site => {
    if (!needle) return true;
    const hay = `${site.siteUrl} ${site.permissionLevel || ''}`.toLowerCase();
    return hay.includes(needle);
  });
  if (!items.length){
    list.innerHTML = `<div class="picker-empty">No matches.</div>`;
    return;
  }
  list.innerHTML = items.map(site => {
    const active = site.siteUrl === current ? ' active' : '';
    return `
      <button class="picker-option${active}" type="button" data-site-value="${escapeHtml(site.siteUrl)}">
        <span>${escapeHtml(site.siteUrl)}</span>
        <small>${escapeHtml(site.permissionLevel || 'Unknown')}</small>
      </button>
    `;
  }).join('');
  qsa('.picker-option').forEach(btn => {
    btn.addEventListener('click', ()=>{
      const value = btn.dataset.siteValue || '';
      setSelectedSite(value, 'manual');
      closeSitePicker();
    });
  });
}
function openSitePicker(){
  $('sitePickerMenu')?.classList.remove('hidden');
  $('sitePickerToggle')?.setAttribute('aria-expanded', 'true');
  const search = $('sitePickerSearch');
  if (search){
    search.value = state.ui.siteFilter || '';
    search.focus();
    search.select();
  }
}
function closeSitePicker(){
  $('sitePickerMenu')?.classList.add('hidden');
  $('sitePickerToggle')?.setAttribute('aria-expanded', 'false');
}
function setSelectedSite(siteUrl, mode='manual'){
  const sel = $('sites');
  if (!sel || !siteUrl) return;
  sel.value = siteUrl;
  syncSitePickerLabel();
  renderSitePicker(state.ui.siteFilter || '');
  updatePropertyMeta(mode, mode === 'auto' ? siteUrl : '');
  setEnabled();
  if (mode === 'manual'){
    sessionSelectionRecord('sites', siteUrl);
    perfFlagOtherProperty();
    blendRenderSelectors();
  }
}
function getPermissionFor(siteUrl){
  const entry = (state.sites || []).find(s => s.siteUrl === siteUrl);
  return entry?.permissionLevel || '';
}
function isOwner(siteUrl){ return /owner/i.test(getPermissionFor(siteUrl)); }
function updatePropertyMeta(mode='auto', matchedSite=''){
  const current = matchedSite || $('sites')?.value || '';
  const permission = getPermissionFor(current) || '—';
  const badge = $('propertyPermission');
  if (badge) badge.textContent = `Permission: ${permission}`;

  const url = normalizeUrl($('inspectUrl')?.value || '');
  if (!url){
    setPropertyMatch('Match', 'Enter a URL.');
  } else if (matchedSite){
    setPropertyMatch('Matched', matchedSite);
  } else if (mode === 'auto'){
    setPropertyMatch('No match', 'Pick a property.');
  } else if (mode === 'manual' && current){
    setPropertyMatch('Manual', current);
  } else {
    setPropertyMatch('No match', 'Pick a property.');
  }
}
function autoSelectPropertyForUrl(){
  const sel = $('sites');
  if (!sel) return;
  const url = normalizeUrl($('inspectUrl')?.value || '');
  let matched = '';
  if (url){
    matched = chooseBestProperty(state.sites, url) || '';
    if (matched) setSelectedSite(matched, 'auto');
  }
  if (!matched) {
    syncSitePickerLabel();
    renderSitePicker(state.ui.siteFilter || '');
    updatePropertyMeta('auto', '');
  }
  setEnabled();
}
function setEnabled(){
  const sitesSel = $('sites'); const urlInp = $('inspectUrl');
  if (!sitesSel || !urlInp) return;
  const siteUrl = sitesSel.value || '';
  const url = normalizeUrl(urlInp.value || '');
  const covers = siteUrl && url && propertyCoversUrl(siteUrl, url);
  const owner = isOwner(siteUrl);
  const setDis = (id, on) => { const el = $(id); if (el) el.disabled = on; };
  setDis('inspect', !covers);
  const perfPageOnly = $('perfScope')?.value === 'page';
  setDis('loadPerf', !(siteUrl && (perfPageOnly ? covers : true)));
  setDis('runOnPage', false);
  const indexingAllowed = covers && owner;
  setDis('notifyUpdate', !indexingAllowed);
  setDis('notifyRemove', !indexingAllowed);
  setDis('checkStatus', !indexingAllowed);
}

async function loadSites({ forceRefresh=false } = {}){
  const response = await send({ type:'listSites', forceRefresh: !!forceRefresh });
  if (!response.ok) throw apiErrorFromResponse(response, 'Failed to load properties');
  state.ui.sitesCache = response.cache || null;
  setSites(response.data || []);
  setCacheNote('sitesCacheStatus', state.ui.sitesCache, {
    network: 'Properties refreshed',
    cached: 'Cached properties',
    mixed: 'Mixed property cache',
    stale: 'Stale property cache'
  });
  return response.data || [];
}
const GA_STORAGE_KEYS = {
  selections: 'gaKeyEventSelections',
  mode: 'gaAnalyticsMode',
  breakdown: 'gaKeyEventBreakdown'
};
const GA_OVERVIEW_METRICS = ['sessions', 'keyEvents', 'activeUsers', 'screenPageViews', 'eventCount'];
const GA_KEY_EVENT_METRICS = ['keyEvents', 'eventCount', 'activeUsers', 'sessions'];
// Key events are split by channel the way GA4's own Advertising -> Key events ->
// Key event performance report does it: by Primary channel group, on an
// attribution basis. That report spreads credit for a key event across the whole
// conversion path using the property's reporting attribution model, so it
// disagrees with Reports -> Acquisition, which is session-scoped and gives the
// whole key event to the last non-direct click inside the session. The
// Advertising figures are the ones people quote as conversions, so they are what
// this panel has to reproduce.
const GA_ATTRIBUTION_CHANNEL_DIM = 'primaryChannelGroup';
const GA_SESSION_CHANNEL_DIM = 'sessionDefaultChannelGroup';
const GA_ATTRIBUTION_DIMS = new Set([GA_ATTRIBUTION_CHANNEL_DIM, 'defaultChannelGroup']);
// Attribution-scoped dimensions only join metrics that carry conversion credit.
// Sessions, users and raw event counts are stored on a different basis, and GA4
// rejects the whole request rather than returning a partial one, so they are
// dropped from anything that breaks down by an attributed channel.
const GA_ATTRIBUTION_METRICS = new Set([
  'keyEvents',
  'totalRevenue',
  'advertiserAdCost',
  'advertiserAdClicks',
  'advertiserAdImpressions'
]);
const GA_DEFAULT_BREAKDOWN = GA_ATTRIBUTION_CHANNEL_DIM;
function gaIsAttributionDim(name){ return GA_ATTRIBUTION_DIMS.has(name); }
function gaUsesAttribution(dimensions){ return (dimensions || []).some(gaIsAttributionDim); }
function gaCompatibleMetrics(dimensions, metrics){
  if (!gaUsesAttribution(dimensions)) return metrics;
  const kept = (metrics || []).filter(name => GA_ATTRIBUTION_METRICS.has(name));
  return kept.length ? kept : ['keyEvents'];
}
// Under a data-driven model a key event is credited fractionally, which is why
// GA4 prints these to two decimals. Whole numbers stay whole so a last-click
// property does not suddenly grow ".00" everywhere.
function formatAttributedValue(value){
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return '0';
  return Number.isInteger(num) ? num.toLocaleString() : formatMetricValue(num, 'number', 2);
}
// Friendly names, matching what GA4 itself calls these fields. The picker shows
// these instead of the raw API ids, and the report reuses them in its headings.
const GA_DIM_LABELS = {
  date: "Date",
  // Traffic — attribution (what Advertising → Key event performance reports on)
  primaryChannelGroup: "Primary channel group",
  defaultChannelGroup: "Default channel group",
  // Traffic — session (last touch)
  sessionDefaultChannelGroup: "Session default channel group",
  sessionSource: "Session source",
  sessionMedium: "Session medium",
  sessionSourceMedium: "Session source / medium",
  sessionCampaignName: "Session campaign",
  sessionSourcePlatform: "Session source platform",
  // Pages
  pagePathPlusQueryString: "Page path and query string",
  pagePath: "Page path",
  pageTitle: "Page title",
  landingPagePlusQueryString: "Landing page and query string",
  hostName: "Hostname",
  fullPageUrl: "Full page URL",
  // Events
  eventName: "Event name",
  isKeyEvent: "Is key event",
  linkUrl: "Link URL",
  linkDomain: "Link domain",
  fileExtension: "File extension",
  searchTerm: "Search term",
  // Geography
  country: "Country",
  region: "Region",
  city: "City",
  continent: "Continent",
  language: "Language",
  // Technology
  deviceCategory: "Device category",
  browser: "Browser",
  operatingSystem: "Operating system",
  operatingSystemWithVersion: "Operating system with version",
  platform: "Platform",
  screenResolution: "Screen resolution"
};
const GA_METRIC_LABELS = {
  activeUsers: "Active users",
  // Sessions
  sessions: "Sessions",
  engagedSessions: "Engaged sessions",
  engagementRate: "Engagement rate",
  bounceRate: "Bounce rate",
  sessionsPerUser: "Sessions per user",
  averageSessionDuration: "Average session duration",
  userEngagementDuration: "User engagement duration",
  // Pages
  screenPageViews: "Views",
  screenPageViewsPerSession: "Views per session",
  screenPageViewsPerUser: "Views per user",
  // Events
  eventCount: "Event count",
  eventCountPerUser: "Event count per user",
  eventValue: "Event value",
  eventsPerSession: "Events per session",
  // Key events
  keyEvents: "Key events",
  sessionKeyEventRate: "Session key event rate",
  userKeyEventRate: "User key event rate"
};
// Rates arrive as 0-1 floats and durations as seconds. Rendering either as a
// plain count prints "0.6432" where the answer is "64.3%".
const GA_METRIC_FORMATS = {
  engagementRate: { type: 'percent', digits: 1 },
  bounceRate: { type: 'percent', digits: 1 },
  sessionKeyEventRate: { type: 'percent', digits: 2 },
  userKeyEventRate: { type: 'percent', digits: 2 },
  averageSessionDuration: { type: 'duration' },
  userEngagementDuration: { type: 'duration' },
  sessionsPerUser: { type: 'decimal', digits: 2 },
  screenPageViewsPerSession: { type: 'decimal', digits: 2 },
  screenPageViewsPerUser: { type: 'decimal', digits: 2 },
  eventCountPerUser: { type: 'decimal', digits: 2 },
  eventsPerSession: { type: 'decimal', digits: 2 }
};
function gaFormatMetric(name, value){
  const fmt = GA_METRIC_FORMATS[name];
  return fmt ? formatMetricValue(value, fmt.type, fmt.digits || 0) : formatMetricValue(value);
}
function gaSelectedMetric(){
  const value = $('gaMetric')?.value;
  return GA_METRIC_LABELS[value] ? value : 'sessions';
}
// The overview always needs its own KPI metrics; the chosen one rides along so
// the breakdown can be ranked and displayed by it.
function gaOverviewMetricList(){
  return [...new Set([...GA_OVERVIEW_METRICS, gaSelectedMetric()])];
}
const GA = {
  props: null,
  keyEventsByProperty: {},
  keyEventSelections: {},
  keyEventNotices: {},
  keyEventCacheByProperty: {},
  mode: 'overview',
  breakdown: GA_DEFAULT_BREAKDOWN,
  lastExport: null,
  propFilter: '',
  keyEventFilter: '',
  loadingPropertyId: '',
  propCacheMeta: null,
  reportCacheMeta: null,
  generalNotice: ''
};

async function gaGetStored(){
  return await new Promise(resolve => chrome.storage.local.get([
    GA_STORAGE_KEYS.selections,
    GA_STORAGE_KEYS.mode,
    GA_STORAGE_KEYS.breakdown
  ], resolve));
}
async function gaSetStored(obj){
  return await new Promise(resolve => chrome.storage.local.set(obj, resolve));
}
async function gaHydrateState(){
  const stored = await gaGetStored().catch(() => ({}));
  GA.keyEventSelections = stored?.[GA_STORAGE_KEYS.selections] && typeof stored[GA_STORAGE_KEYS.selections] === 'object'
    ? stored[GA_STORAGE_KEYS.selections]
    : {};
  GA.mode = stored?.[GA_STORAGE_KEYS.mode] === 'keyEvents' ? 'keyEvents' : 'overview';
  // The key-event breakdown used to be session-scoped with nothing else on
  // offer, so a stored session channel group is the old default rather than a
  // deliberate choice. Move it onto the attributed dimension the Advertising
  // report uses; anything else the user picked is left alone.
  const storedBreakdown = stored?.[GA_STORAGE_KEYS.breakdown];
  GA.breakdown = (!storedBreakdown || storedBreakdown === GA_SESSION_CHANNEL_DIM)
    ? GA_DEFAULT_BREAKDOWN
    : storedBreakdown;
  if (storedBreakdown && storedBreakdown !== GA.breakdown){
    void gaSetStored({ [GA_STORAGE_KEYS.breakdown]: GA.breakdown });
  }
  const breakdown = $('gaKeyBreakdown');
  if (breakdown) breakdown.value = GA.breakdown;
  gaSyncModeUi();
  gaResetExport();
}
function gaCurrentPropertyId(){
  return $('gaProps')?.value || '';
}
function isoDaysAgo(n){
  // The local calendar date. toISOString() is UTC, which is a different day for
  // part of the day everywhere but Greenwich.
  const d = new Date();
  d.setDate(d.getDate() - n);
  return blendISO(d);
}
function ensureLaggedEnd(endIso){
  const t = todayISO();
  return endIso > t ? t : endIso;
}
function gaResolveDateRange(){
  let start, end;
  const rng = $('gaRange')?.value || '28';
  if (rng === 'custom'){
    start = $('gaStart')?.value || '';
    end = $('gaEnd')?.value || todayISO();
    if (!start) throw new Error('Pick a start date.');
    if (start > end) throw new Error('Start must be before end.');
  } else {
    const days = Number(rng);
    end = todayISO();
    // GA4 date ranges are inclusive, so "Last N days" starts N-1 days ago.
    start = isoDaysAgo(Math.max(0, days - 1));
  }
  return { start, end: ensureLaggedEnd(end) };
}
function gaPreviousRange(start, end){ return blendPrevRange({ start, end }); }
function gaHasRows(report){
  return !!(report && Array.isArray(report.rows) && report.rows.length);
}
function gaMetricLabel(name){
  return GA_METRIC_LABELS[name] || name;
}
function gaSyncPropPickerLabel(){
  const label = $('gaPropLabel');
  const sel = $('gaProps');
  if (!label || !sel) return;
  label.textContent = sel.options.length ? (sel.selectedOptions?.[0]?.textContent || 'Select GA4 property') : 'No GA4 properties';
}
function gaRenderPropPicker(filterText=''){
  const list = $('gaPropList');
  const sel = $('gaProps');
  if (!list || !sel) return;
  if (!(GA.props || []).length){
    list.innerHTML = `<div class="picker-empty">No GA4 properties.</div>`;
    return;
  }
  const current = sel.value || '';
  const needle = String(filterText || GA.propFilter || '').trim().toLowerCase();
  const items = (GA.props || []).filter(prop => {
    if (!needle) return true;
    const hay = `${prop.account} ${prop.displayName} ${prop.id}`.toLowerCase();
    return hay.includes(needle);
  });
  if (!items.length){
    list.innerHTML = `<div class="picker-empty">No matches.</div>`;
    return;
  }
  list.innerHTML = items.map(prop => {
    const active = prop.id === current ? ' active' : '';
    return `
      <button class="picker-option ga-prop-option${active}" type="button" data-ga-prop-value="${escapeHtml(prop.id)}">
        <span>${escapeHtml(`${prop.account} • ${prop.displayName}`)}</span>
        <small>p:${escapeHtml(prop.id)}</small>
      </button>
    `;
  }).join('');
  qsa('#gaPropList [data-ga-prop-value]').forEach(btn => {
    btn.addEventListener('click', async ()=>{
      await gaSetSelectedProperty(btn.dataset.gaPropValue || '');
      gaClosePropPicker();
    });
  });
}
function gaOpenPropPicker(){
  $('gaPropMenu')?.classList.remove('hidden');
  $('gaPropToggle')?.setAttribute('aria-expanded', 'true');
  const search = $('gaPropSearch');
  if (search){
    search.value = GA.propFilter || '';
    search.focus();
    search.select();
  }
}
function gaClosePropPicker(){
  $('gaPropMenu')?.classList.add('hidden');
  $('gaPropToggle')?.setAttribute('aria-expanded', 'false');
}
async function gaSetSelectedProperty(propertyId){
  const sel = $('gaProps');
  if (!sel || !propertyId) return;
  sel.value = propertyId;
  if (typeof sessionSelectionRecord === 'function') sessionSelectionRecord('gaProps', propertyId);
  gaSyncPropPickerLabel();
  gaRenderPropPicker(GA.propFilter || '');
  await gaHandlePropertyChange();
}

function gaSetPropertyNotice(propertyId, msg=''){
  if (!propertyId) return;
  if (msg) GA.keyEventNotices[propertyId] = msg;
  else delete GA.keyEventNotices[propertyId];
}
function gaSetGeneralNotice(msg=''){
  GA.generalNotice = msg || '';
}
function gaGetPropertyNotice(propertyId=gaCurrentPropertyId()){
  return propertyId ? (GA.keyEventNotices[propertyId] || '') : (GA.generalNotice || '');
}
function gaGetCurrentKeyEvents(propertyId=gaCurrentPropertyId()){
  return GA.keyEventsByProperty[propertyId] || [];
}
function gaGetSelectedKeyEvents(propertyId=gaCurrentPropertyId()){
  const raw = Array.isArray(GA.keyEventSelections[propertyId]) ? GA.keyEventSelections[propertyId] : [];
  const available = new Set(gaGetCurrentKeyEvents(propertyId).map(item => item.eventName));
  return raw.filter(name => available.has(name));
}
function gaCurrentSelectionLabel(propertyId=gaCurrentPropertyId()){
  if (!propertyId) return 'Pick a GA4 property';
  if (GA.loadingPropertyId === propertyId) return 'Loading…';
  const selected = gaGetSelectedKeyEvents(propertyId);
  if (!selected.length){
    return gaGetCurrentKeyEvents(propertyId).length ? 'Select events' : 'No events';
  }
  if (selected.length === 1) return selected[0];
  return `${selected.length} events selected`;
}
function gaRenderKeyEventNotice(){
  const el = $('gaKeyEventNotice');
  if (!el) return;
  const msg = gaGetPropertyNotice();
  el.textContent = msg;
  el.classList.toggle('hidden', !msg);
}
function gaRenderPropertyCacheNote(){
  setCacheNote('gaPropCacheStatus', GA.propCacheMeta, {
    network: 'Properties refreshed',
    cached: 'Cached properties',
    mixed: 'Mixed property cache',
    stale: 'Stale property cache'
  });
}
function gaRenderKeyEventCacheNote(){
  setCacheNote('gaKeyEventCacheStatus', GA.keyEventCacheByProperty[gaCurrentPropertyId()] || null, {
    network: 'Events refreshed',
    cached: 'Cached events',
    mixed: 'Mixed event cache',
    stale: 'Stale event cache'
  });
}
function gaRenderReportCacheNote(){
  setCacheNote('gaReportCacheStatus', GA.reportCacheMeta, {
    network: 'Report refreshed',
    cached: 'Cached report',
    mixed: 'Mixed report cache',
    stale: 'Stale report cache'
  });
}
function gaRenderKeyEventLabel(){
  const label = $('gaKeyEventLabel');
  if (label) label.textContent = gaCurrentSelectionLabel();
}
function gaRenderKeyEventPicker(){
  const list = $('gaKeyEventList');
  const actions = $('gaKeyEventActions');
  if (!list) return;
  // Ticking an event re-renders the whole list, which resets the scroll box to
  // the top. With fourteen events that reads as the list jumping away from the
  // one just clicked, so the offset is carried across the re-render.
  const scrollTop = list.scrollTop;
  const restoreScroll = () => {
    if (!scrollTop) return;
    list.scrollTop = Math.min(scrollTop, Math.max(0, list.scrollHeight - list.clientHeight));
  };
  const propertyId = gaCurrentPropertyId();
  const available = gaGetCurrentKeyEvents(propertyId);
  const selected = new Set(gaGetSelectedKeyEvents(propertyId));
  const needle = String(GA.keyEventFilter || '').trim().toLowerCase();
  const hideActions = () => {
    if (!actions) return;
    actions.innerHTML = '';
    actions.classList.add('hidden');
  };

  if (!propertyId){
    hideActions();
    list.innerHTML = `<div class="picker-empty">Pick a GA4 property.</div>`;
    return;
  }
  if (GA.loadingPropertyId === propertyId){
    hideActions();
    list.innerHTML = `<div class="picker-empty">Loading events…</div>`;
    return;
  }
  if (!available.length){
    hideActions();
    list.innerHTML = `<div class="picker-empty">No key events.</div>`;
    return;
  }

  const items = available.filter(item => item.eventName.toLowerCase().includes(needle));
  if (!items.length){
    hideActions();
    list.innerHTML = `<div class="picker-empty">No matches.</div>`;
    scheduleOverlayPosition();
    return;
  }

  const visibleNames = items.map(item => item.eventName);
  const selectedVisibleCount = visibleNames.filter(name => selected.has(name)).length;
  const allVisibleSelected = visibleNames.length > 0 && selectedVisibleCount === visibleNames.length;
  const someVisibleSelected = selectedVisibleCount > 0 && !allVisibleSelected;

  if (actions){
    actions.classList.remove('hidden');
    actions.innerHTML = `
      <label class="ga-picker-bulk">
        <input type="checkbox" data-ga-select-all${allVisibleSelected ? ' checked' : ''}>
        <span>Select all</span>
      </label>
      <button type="button" class="ga-picker-clear" data-ga-clear-events${selected.size ? '' : ' disabled'}>Clear</button>
    `;
  }

  list.innerHTML = items.map(item => {
    const active = selected.has(item.eventName) ? ' active' : '';
    return `
      <label class="picker-option ga-picker-option${active}">
        <input type="checkbox" data-ga-event="${escapeHtml(item.eventName)}"${selected.has(item.eventName) ? ' checked' : ''}>
        <span class="ga-picker-name">${escapeHtml(item.eventName)}</span>
      </label>
    `;
  }).join('');
  restoreScroll();
  // The menu is a fixed-position overlay sized to its content, so filtering the
  // list changes how tall it should be. Re-fit it against the viewport.
  scheduleOverlayPosition();

  const selectAll = actions?.querySelector('[data-ga-select-all]');
  if (selectAll){
    selectAll.indeterminate = someVisibleSelected;
    selectAll.addEventListener('change', async ()=>{
      const current = new Set(gaGetSelectedKeyEvents());
      if (selectAll.checked) visibleNames.forEach(name => current.add(name));
      else visibleNames.forEach(name => current.delete(name));
      await gaSetSelectedKeyEvents(Array.from(current));
    });
  }

  actions?.querySelector('[data-ga-clear-events]')?.addEventListener('click', async ()=>{
    await gaSetSelectedKeyEvents([]);
  });

  qsa('#gaKeyEventList input[data-ga-event]').forEach(input => {
    input.addEventListener('change', async ()=>{
      const name = input.dataset.gaEvent || '';
      if (!name) return;
      const current = new Set(gaGetSelectedKeyEvents());
      if (current.has(name)) current.delete(name);
      else current.add(name);
      await gaSetSelectedKeyEvents(Array.from(current));
    });
  });
}
function gaResetExport(){
  GA.lastExport = null;
  GA.reportCacheMeta = null;
  const btn = $('gaExport');
  if (btn) btn.disabled = true;
  gaRenderReportCacheNote();
}
function gaSetExport(filename, csv){
  GA.lastExport = filename && csv ? { filename, csv } : null;
  const btn = $('gaExport');
  if (btn) btn.disabled = !GA.lastExport;
}
function gaSyncGaActions(){
  const load = $('gaLoad');
  const prop = gaCurrentPropertyId();
  if (load){
    const hasKeySelection = gaGetSelectedKeyEvents().length > 0;
    const hasKeyEvents = gaGetCurrentKeyEvents().length > 0;
    load.disabled = !prop || (GA.mode === 'keyEvents' && (!hasKeySelection || !hasKeyEvents || GA.loadingPropertyId === prop));
  }
  const refresh = $('gaRefreshData');
  if (refresh) refresh.disabled = !prop;
  const exportBtn = $('gaExport');
  if (exportBtn) exportBtn.disabled = !GA.lastExport;
}
function gaRenderKeyEventState(){
  gaRenderKeyEventLabel();
  gaRenderKeyEventPicker();
  gaRenderKeyEventNotice();
  gaRenderPropertyCacheNote();
  gaRenderKeyEventCacheNote();
  gaSyncGaActions();
}
function gaOpenKeyEventPicker(){
  if (!gaCurrentPropertyId()) return;
  $('gaKeyEventMenu')?.classList.remove('hidden');
  $('gaKeyEventToggle')?.setAttribute('aria-expanded', 'true');
  positionOpenOverlays();
  const search = $('gaKeyEventSearch');
  if (search){
    search.value = GA.keyEventFilter || '';
    search.focus();
    search.select();
  }
}
function gaCloseKeyEventPicker(){
  const menu = $('gaKeyEventMenu');
  menu?.classList.add('hidden');
  resetViewportOverlay(menu);
  $('gaKeyEventToggle')?.setAttribute('aria-expanded', 'false');
}
function gaSyncModeUi(){
  const isKeyEvents = GA.mode === 'keyEvents';
  qsa('.ga-mode-overview').forEach(el => el.classList.toggle('hidden', isKeyEvents));
  qsa('.ga-mode-keyevents').forEach(el => el.classList.toggle('hidden', !isKeyEvents));
  $('gaModeOverview')?.classList.toggle('active', !isKeyEvents);
  $('gaModeKeyEvents')?.classList.toggle('active', isKeyEvents);
  $('gaModeOverview')?.setAttribute('aria-pressed', String(!isKeyEvents));
  $('gaModeKeyEvents')?.setAttribute('aria-pressed', String(isKeyEvents));
  const breakdown = $('gaKeyBreakdown');
  if (breakdown) breakdown.value = GA.breakdown;
  if (!isKeyEvents) gaCloseKeyEventPicker();
  gaRenderKeyEventState();
}
function gaSetMode(mode){
  GA.mode = mode === 'keyEvents' ? 'keyEvents' : 'overview';
  void gaSetStored({ [GA_STORAGE_KEYS.mode]: GA.mode });
  gaSyncModeUi();
  if (GA.mode === 'keyEvents'){
    const propertyId = gaCurrentPropertyId();
    if (propertyId && !GA.keyEventsByProperty[propertyId]){
      gaLoadKeyEvents(propertyId).catch(e => renderApiError('gaResult', e, 'gaRefreshData'));
    }
  }
}
async function gaSetSelectedKeyEvents(names){
  const propertyId = gaCurrentPropertyId();
  if (!propertyId) return [];
  const order = new Map(gaGetCurrentKeyEvents(propertyId).map((item, index) => [item.eventName, index]));
  const next = Array.from(new Set((names || []).filter(name => order.has(name))))
    .sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  GA.keyEventSelections[propertyId] = next;
  await gaSetStored({ [GA_STORAGE_KEYS.selections]: GA.keyEventSelections });
  gaRenderKeyEventState();
  return next;
}
async function gaLoadKeyEvents(propertyId, { force=false } = {}){
  if (!propertyId){
    gaRenderKeyEventState();
    return [];
  }
  if (!force && GA.keyEventsByProperty[propertyId]){
    gaRenderKeyEventCacheNote();
    gaRenderKeyEventState();
    return GA.keyEventsByProperty[propertyId];
  }

  GA.loadingPropertyId = propertyId;
  gaRenderKeyEventState();
  try{
    const r = await send({ type:'gaListKeyEvents', propertyId, forceRefresh: !!force });
    if (!r.ok) throw apiErrorFromResponse(r, 'Failed to load key events');

    const items = (r.data || [])
      .map(item => ({
        eventName: item.eventName || '',
        custom: !!item.custom,
        countingMethod: item.countingMethod || '',
        createTime: item.createTime || ''
      }))
      .filter(item => item.eventName)
      .sort((a, b) => a.eventName.localeCompare(b.eventName));

    GA.keyEventsByProperty[propertyId] = items;
    GA.keyEventCacheByProperty[propertyId] = r.cache || null;
    const raw = Array.isArray(GA.keyEventSelections[propertyId]) ? GA.keyEventSelections[propertyId] : [];
    const available = new Set(items.map(item => item.eventName));
    const next = raw.filter(name => available.has(name));
    const removed = raw.length - next.length;
    GA.keyEventSelections[propertyId] = next;

    if (removed > 0){
      await gaSetStored({ [GA_STORAGE_KEYS.selections]: GA.keyEventSelections });
      gaSetPropertyNotice(propertyId, `Removed ${removed} unavailable saved event${removed === 1 ? '' : 's'}.`);
    } else if (!items.length){
      gaSetPropertyNotice(propertyId, 'No key events found.');
    } else {
      gaSetPropertyNotice(propertyId, '');
      gaSetGeneralNotice('');
    }

    return items;
  } catch (e){
    delete GA.keyEventsByProperty[propertyId];
    delete GA.keyEventCacheByProperty[propertyId];
    gaSetPropertyNotice(propertyId, `Load failed: ${e?.message || e}`);
    throw e;
  } finally {
    if (GA.loadingPropertyId === propertyId) GA.loadingPropertyId = '';
    gaRenderKeyEventState();
  }
}
async function gaHandlePropertyChange({ forceReload=false } = {}){
  const propertyId = gaCurrentPropertyId();
  GA.keyEventFilter = '';
  gaSyncPropPickerLabel();
  gaRenderPropPicker(GA.propFilter || '');
  gaCloseKeyEventPicker();
  gaResetExport();
  if (!propertyId){
    gaRenderKeyEventState();
    return;
  }
  gaSetGeneralNotice('');
  try{
    await gaLoadKeyEvents(propertyId, { force: forceReload });
  } catch (e){
    if (GA.mode === 'keyEvents') renderApiError('gaResult', e, 'gaRefreshData');
  }
}
async function loadGaPropsOnce({ forceRefresh=false } = {}){
  const sel = $('gaProps');
  if (!sel) return;
  if (GA.props && sel.options.length && !forceRefresh){
    gaSyncPropPickerLabel();
    gaRenderPropPicker(GA.propFilter || '');
    gaRenderPropertyCacheNote();
    return;
  }

  const currentValue = sel.value || '';
  const r = await send({ type:"gaListProperties", forceRefresh: !!forceRefresh });
  if (!r.ok) throw apiErrorFromResponse(r, "Failed to list GA properties");
  GA.propCacheMeta = r.cache || null;
  GA.props = r.data || [];
  renderSettingsSummary();
  sel.innerHTML = "";

  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = GA.props.length ? 'Select GA4 property' : 'No GA4 properties';
  sel.appendChild(placeholder);

  GA.props.forEach(p => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = `${p.account} • ${p.displayName} (p:${p.id})`;
    sel.appendChild(opt);
  });

  const hasCurrent = !!currentValue && Array.from(sel.options).some(opt => opt.value === currentValue);
  sel.value = hasCurrent ? currentValue : '';
  if (currentValue && !hasCurrent){
    gaSetGeneralNotice('Saved GA4 property is unavailable.');
  } else if (!sel.value && !GA.props.length){
    gaSetGeneralNotice('No GA4 properties found.');
  } else if (sel.value){
    gaSetGeneralNotice('');
  }
  gaSyncPropPickerLabel();
  gaRenderPropPicker();
  gaRenderPropertyCacheNote();
  await gaHandlePropertyChange({ forceReload: !!sel.value && !!forceRefresh });
}
async function gaFetchReport(payload){
  const r = await send(Object.assign({ type:'gaReport' }, payload));
  if (!r.ok) throw apiErrorFromResponse(r, 'GA4 error');
  return { data: r.data, cache: r.cache || null };
}
// GA4 refuses dimension/metric mixes it does not store together, and which
// attributed combinations a property will serve depends on how that property is
// configured. Rather than leave the panel empty, drop back to the session-scoped
// breakdown and let the caller say which basis is on screen.
function gaIsCompatibilityError(err){
  return /incompat|not compatible|cannot be (used|queried)|INVALID_ARGUMENT|invalid argument/i
    .test(String(err?.message || err || ''));
}
async function gaFetchAttributedReport(payload, fallbackPayload){
  try{
    const result = await gaFetchReport(payload);
    return Object.assign({}, result, { attributed: true, attributionError: null });
  }catch(err){
    if (!fallbackPayload || !gaIsCompatibilityError(err)) throw err;
    const result = await gaFetchReport(fallbackPayload);
    return Object.assign({}, result, {
      attributed: false,
      attributionError: String(err?.message || err)
    });
  }
}
async function gaFetchKeyEventBundle({ propertyId, startDate, endDate, eventNames, breakdown, forceRefresh=false }){
  const base = {
    propertyId,
    startDate,
    endDate,
    metrics: GA_KEY_EVENT_METRICS,
    inListFilter: {
      fieldName: 'eventName',
      values: eventNames
    }
  };
  const breakdownDims = [breakdown];
  const breakdownPayload = Object.assign({}, base, {
    dimensions: breakdownDims,
    metrics: gaCompatibleMetrics(breakdownDims, GA_KEY_EVENT_METRICS),
    rowLimit: 50,
    orderByMetric: 'keyEvents',
    forceRefresh
  });
  const [eventTotals, trend, breakdownData] = await Promise.all([
    gaFetchReport(Object.assign({}, base, {
      dimensions: ['eventName'],
      rowLimit: Math.max(eventNames.length, 25),
      orderByMetric: 'keyEvents',
      forceRefresh
    })),
    gaFetchReport(Object.assign({}, base, { dimensions: ['date'], forceRefresh })),
    gaFetchAttributedReport(breakdownPayload, gaUsesAttribution(breakdownDims)
      ? Object.assign({}, breakdownPayload, {
          dimensions: [GA_SESSION_CHANNEL_DIM],
          metrics: GA_KEY_EVENT_METRICS
        })
      : null)
  ]);
  return {
    eventTotals: eventTotals.data,
    trend: trend.data,
    breakdown: breakdownData.data,
    // What the breakdown actually came back on, which is not the requested
    // dimension when the attributed request had to fall back.
    breakdownDim: breakdownData.attributed === false ? GA_SESSION_CHANNEL_DIM : breakdown,
    attributed: breakdownData.attributed !== false,
    attributionError: breakdownData.attributionError || null,
    cache: combineCacheMeta([eventTotals.cache, trend.cache, breakdownData.cache])
  };
}

async function gaLoadActiveReport({ forceRefresh=false } = {}){
  const prop = gaCurrentPropertyId();
  if (!prop) return clearResult("Pick a GA4 property.", 'gaResult');
  // The newest request wins: a slower, older reply is dropped.
  const token = GA.reportToken = (GA.reportToken || 0) + 1;
  const superseded = () => token !== GA.reportToken;
  const buttons = ['gaLoad', 'gaRefreshData'];

  let range;
  try{
    range = gaResolveDateRange();
  }catch(e){
    return clearResult(e?.message || String(e), 'gaResult');
  }

  gaResetExport();
  const settings = RUN_SETTINGS.gaLoad();
  if (GA.mode === 'keyEvents'){
    const eventNames = gaGetSelectedKeyEvents(prop);
    if (!eventNames.length) return clearResult('Pick at least one event.', 'gaResult');

    setReportBusy(buttons, true);
    renderReportLoading('gaResult', forceRefresh ? 'Refreshing key events…' : 'Loading key events…');
    try{
      const breakdown = $('gaKeyBreakdown')?.value || GA.breakdown;
      GA.breakdown = breakdown;
      void gaSetStored({ [GA_STORAGE_KEYS.breakdown]: GA.breakdown });
      const prevRange = $('gaCompare')?.checked ? gaPreviousRange(range.start, range.end) : null;
      const [currData, prevData] = await Promise.all([
        gaFetchKeyEventBundle({
          propertyId: prop,
          startDate: range.start,
          endDate: range.end,
          eventNames,
          breakdown,
          forceRefresh
        }),
        prevRange && gaFetchKeyEventBundle({
          propertyId: prop,
          startDate: prevRange.start,
          endDate: prevRange.end,
          eventNames,
          breakdown,
          forceRefresh
        })
      ]);
      if (superseded()) return;

      GA.reportCacheMeta = combineCacheMeta([currData.cache, prevData?.cache]);
      renderGaKeyEventsReport(currData, {
        start: range.start,
        end: range.end,
        breakdown,
        prop,
        eventNames
      }, prevData);
      markSettingsShown('gaLoad', settings);
      gaRenderReportCacheNote();
    }catch(e){
      if (!superseded()) renderApiError('gaResult', e, 'gaRefreshData');
    }finally{
      if (!superseded()) setReportBusy(buttons, false);
    }
    return;
  }

  const dim = $('gaDim')?.value || 'date';
  setReportBusy(buttons, true);
  renderReportLoading('gaResult', forceRefresh ? 'Refreshing Analytics report…' : 'Loading Analytics report…');
  try{
    const overviewBase = {
      propertyId: prop,
      metrics: gaOverviewMetricList(),
      forceRefresh
    };
    const wantsCompare = !!$('gaCompare')?.checked;
    const prevRange = gaPreviousRange(range.start, range.end);
    const dimIsDate = dim === 'date';
    const focusMetric = gaSelectedMetric();

    const requests = [
      gaFetchReport(Object.assign({}, overviewBase, {
        startDate: range.start,
        endDate: range.end,
        dimensions: ['date'],
        rowLimit: 1000
      }))
    ];
    requests.push(dimIsDate ? null : gaFetchReport(Object.assign({}, overviewBase, {
      startDate: range.start,
      endDate: range.end,
      dimensions: [dim],
      rowLimit: 200,
      orderByMetric: focusMetric
    })));
    requests.push(wantsCompare ? gaFetchReport(Object.assign({}, overviewBase, {
      startDate: prevRange.start,
      endDate: prevRange.end,
      dimensions: ['date'],
      rowLimit: 1000
    })) : null);
    requests.push((wantsCompare && !dimIsDate) ? gaFetchReport(Object.assign({}, overviewBase, {
      startDate: prevRange.start,
      endDate: prevRange.end,
      dimensions: [dim],
      rowLimit: 200,
      orderByMetric: focusMetric
    })) : null);
    // The channel-group card is always shown, so it needs its own request
    // whenever the chosen dimension is something else.
    const channelDim = 'sessionDefaultChannelGroup';
    const dimIsChannel = dim === channelDim;
    requests.push(dimIsChannel ? null : gaFetchReport(Object.assign({}, overviewBase, {
      startDate: range.start, endDate: range.end,
      dimensions: [channelDim], rowLimit: 50, orderByMetric: 'sessions'
    })));
    requests.push((wantsCompare && !dimIsChannel) ? gaFetchReport(Object.assign({}, overviewBase, {
      startDate: prevRange.start, endDate: prevRange.end,
      dimensions: [channelDim], rowLimit: 50, orderByMetric: 'sessions'
    })) : null);

    const settled = await Promise.all(requests.map(request => request || Promise.resolve(null)));
    if (superseded()) return;
    const [trendResult, breakdownResult, prevTrendResult, prevBreakdownResult, channelResult, prevChannelResult] = settled;

    const currBundle = {
      trend: trendResult?.data || null,
      breakdown: (dimIsDate ? trendResult?.data : breakdownResult?.data) || null,
      channels: (dimIsChannel ? breakdownResult?.data : channelResult?.data) || null
    };
    const prevBundle = wantsCompare ? {
      trend: prevTrendResult?.data || null,
      breakdown: (dimIsDate ? prevTrendResult?.data : prevBreakdownResult?.data) || null,
      channels: (dimIsChannel ? prevBreakdownResult?.data : prevChannelResult?.data) || null
    } : null;

    GA.reportCacheMeta = combineCacheMeta(settled.filter(Boolean).map(item => item.cache));
    renderGaReport(currBundle, { start: range.start, end: range.end, dim, prop, metric: focusMetric }, prevBundle);
    markSettingsShown('gaLoad', settings);
    gaRenderReportCacheNote();
  }catch(e){
    if (!superseded()) renderApiError('gaResult', e, 'gaRefreshData');
  }finally{
    if (!superseded()) setReportBusy(buttons, false);
  }
}

on('gaModeOverview', 'click', ()=> gaSetMode('overview'));
on('gaModeKeyEvents', 'click', ()=> gaSetMode('keyEvents'));
on('gaProps', 'change', ()=>{ gaHandlePropertyChange().catch(e => renderApiError('gaResult', e, 'gaRefreshData')); });
on('gaPropToggle', 'click', (e)=>{
  e.preventDefault();
  $('gaPropMenu')?.classList.contains('hidden') ? gaOpenPropPicker() : gaClosePropPicker();
});
on('gaPropSearch', 'input', (e)=>{
  GA.propFilter = e.target?.value || '';
  gaRenderPropPicker(GA.propFilter);
});
on('gaPropSearch', 'keydown', (e)=>{
  if (e.key === 'Escape') gaClosePropPicker();
});
on('gaKeyBreakdown', 'change', ()=>{
  GA.breakdown = $('gaKeyBreakdown')?.value || GA_DEFAULT_BREAKDOWN;
  void gaSetStored({ [GA_STORAGE_KEYS.breakdown]: GA.breakdown });
});
on('gaKeyEventToggle', 'click', (e)=>{
  e.preventDefault();
  $('gaKeyEventMenu')?.classList.contains('hidden') ? gaOpenKeyEventPicker() : gaCloseKeyEventPicker();
});
on('gaKeyEventSearch', 'input', (e)=>{
  GA.keyEventFilter = e.target?.value || '';
  gaRenderKeyEventPicker();
});
on('gaKeyEventSearch', 'keydown', (e)=>{
  if (e.key === 'Escape') gaCloseKeyEventPicker();
});
document.addEventListener('click', (e)=>{
  const gaPropShell = e.target?.closest?.('.ga-prop-shell');
  if (!gaPropShell) gaClosePropPicker();
  const shell = e.target?.closest?.('.ga-picker-shell');
  if (!shell) gaCloseKeyEventPicker();
});
async function gaOpenPanel(){
  // Matching the open tab is a convenience for a panel nobody has set up yet. It
  // must not replace a chosen property, or a report that is already on screen.
  const untouched = () => !gaCurrentPropertyId() && !$('gaReport')?.firstElementChild && !$('gaResult')?.querySelector('.report-loading');
  try{
    await loadGaPropsOnce();
  }catch(e){
    if (untouched()) renderApiError('gaResult', e, 'gaRefreshProps');
    return;
  }
  if (gaCurrentPropertyId()){
    await gaLoadKeyEvents(gaCurrentPropertyId()).catch(()=>{});
    return;
  }
  const r = await send({ type: "gaDetectFromTab" });
  if (!r.ok || !untouched()) return;
  const match = r.data?.propertyId;
  if (match && Array.from($('gaProps')?.options || []).some(o => o.value === match)){
    await gaSetSelectedProperty(match);
    notify(`Matched this tab to ${r.data.propertyName}.`);
  }else if (r.data?.foundGIds?.length){
    clearResult(`This page uses ${r.data.foundGIds.join(', ')}, which is not in your GA4 properties. Pick a property.`, 'gaResult');
  }
}
$('gaRange').addEventListener('change', ()=>{
  const custom = $('gaRange').value === 'custom';
  setDateRangeMode('gaRange', 'gaStart', custom, { open:custom });
});
$('gaLoad').addEventListener('click', ()=>{ gaLoadActiveReport({ forceRefresh:false }); });
on('gaRefreshProps', 'click', async ()=>{
  const btn = $('gaRefreshProps');
  if (btn?.disabled) return;
  if (btn){
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
  }
  try{
    await loadGaPropsOnce({ forceRefresh:true });
  }catch(e){
    renderApiError('gaResult', e, 'gaRefreshData');
  }finally{
    if (btn){
      btn.disabled = false;
      btn.removeAttribute('aria-busy');
    }
  }
});
on('gaRefreshData', 'click', ()=>{ gaLoadActiveReport({ forceRefresh:true }); });
$('gaExport').addEventListener('click', ()=>{
  if (!GA.lastExport) return clearResult('Load data first.', 'gaResult');
  const blob = new Blob([GA.lastExport.csv], { type:'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = GA.lastExport.filename;
  a.click();
  URL.revokeObjectURL(url);
});

// Renderers
function gaRowKey(row){
  return (row?.dimensionValues || []).map(value => value.value || '').join(' · ');
}
function gaReportRows(report, metricNames){
  if (!gaHasRows(report)) return [];
  const index = Object.fromEntries((report.metricHeaders || []).map((header, i) => [header.name, i]));
  return report.rows.map(row => {
    const entry = { key: gaRowKey(row) };
    metricNames.forEach(name => {
      entry[name] = Number(row.metricValues?.[index[name]]?.value || 0);
    });
    return entry;
  });
}
function gaConversionRate(sums){
  const sessions = Number(sums?.sessions || 0);
  if (!sessions) return 0;
  return Number(sums?.keyEvents || 0) / sessions;
}
function gaOverviewVerdict(sums, prevSums, movers){
  if (!prevSums || !Number(prevSums.sessions)){
    return { text:'Turn on Compare to see what changed.', tone:'neutral' };
  }
  const cvr = gaConversionRate(sums);
  const prevCvr = gaConversionRate(prevSums);
  const cvrPoints = (cvr - prevCvr) * 100;
  const sessionPct = ((Number(sums.sessions || 0) - Number(prevSums.sessions || 0)) / Number(prevSums.sessions || 1)) * 100;
  if (Math.abs(cvrPoints) >= 0.2){
    const direction = cvrPoints > 0 ? 'up' : 'down';
    const sessionNote = Math.abs(sessionPct) < 5
      ? 'on flat sessions'
      : `with sessions ${sessionPct > 0 ? 'up' : 'down'} ${Math.abs(sessionPct).toFixed(0)}%`;
    return {
      text: `Conversion rate ${direction} ${Math.abs(cvrPoints).toFixed(1)}pt ${sessionNote}.`,
      tone: cvrPoints > 0 ? 'good' : 'bad'
    };
  }
  if (Math.abs(sessionPct) < 5){
    return { text:`Sessions and conversion rate both held steady.`, tone:'neutral' };
  }
  const top = movers && movers.length ? `. ${movers[0].label} moved most, ${movers[0].delta}` : '';
  return {
    text: `Sessions ${sessionPct > 0 ? 'rose' : 'fell'} ${Math.abs(sessionPct).toFixed(0)}% with conversion rate unchanged${top}.`,
    tone: sessionPct > 0 ? 'good' : 'bad'
  };
}
function gaTabRows(report, prevReport, metrics, compare, options={}){
  const values = row => {
    const out = {};
    metrics.forEach(name => { out[name] = Number(row[name] || 0); });
    out.cvr = out.sessions ? out.keyEvents / out.sessions : null;
    return out;
  };
  return pairRows(gaReportRows(report, metrics), gaReportRows(prevReport, metrics), Object.assign({ cap:200, compare, values }, options));
}
function gaMetricColumn(name){
  if (COLUMN[name]) return COLUMN[name];
  const type = GA_METRIC_FORMATS[name]?.type;
  return { key:name, label:gaMetricLabel(name), format:value => gaFormatMetric(name, value),
    // People, rates and averages do not add up across rows.
    sum: !type && !/Users?$/.test(name),
    delta: type === 'percent' ? Object.assign({}, DELTA.points, name === 'bounceRate' ? { better:'down' } : {}) : undefined };
}
function gaDailySeries(trend, prevTrend, range, prevRange, names){
  const axis = blendDateAxis(range);
  const prevAxis = prevRange ? blendDateAxis(prevRange) : [];
  const read = (report, name) => {
    const map = new Map();
    gaReportRows(report, [name]).forEach(row => map.set(blendGaDate(row.key), row[name]));
    return map;
  };
  const line = name => ({ now: alignDaily(read(trend, name), axis),
    prev: gaHasRows(prevTrend) && prevRange ? alignDaily(read(prevTrend, name), axis.map((_, i) => prevAxis[i])) : null });
  const lines = Object.fromEntries(names.map(name => [name, line(name)]));
  const series = {};
  names.forEach(name => {
    series[name] = { label:gaMetricLabel(name), colour:SRC_COLOUR.ga, values:lines[name].now, prev:lines[name].prev,
      format: name === 'keyEvents' ? FMT.credit : FMT.count, axisFormat:compactAxis };
  });
  if (lines.sessions && lines.keyEvents){
    const rate = (events, sessions) => events && sessions ? events.map((value, i) => sessions[i] ? value / sessions[i] : null) : null;
    series.cvr = { label:'Conversion rate', colour:SRC_COLOUR.ga, values:rate(lines.keyEvents.now, lines.sessions.now),
      prev:rate(lines.keyEvents.prev, lines.sessions.prev), weight:lines.sessions.now, prevWeight:lines.sessions.prev,
      format:FMT.percent(2), axisFormat:FMT.percent(1), delta:DELTA.points };
  }
  return { axis, series };
}
function gaTiles(keys, sums, prevSums, series){
  const read = (source, key) => !source ? null : key === 'cvr' ? gaConversionRate(source) : Number(source[key] || 0);
  return keys.map(key => {
    const format = key === 'cvr' ? FMT.percent(2) : key === 'keyEvents' ? FMT.credit : FMT.count;
    const now = read(sums, key), before = read(prevSums, key);
    return { key, label: key === 'cvr' ? 'Conversion rate' : gaMetricLabel(key), value:format(now), colour:SRC_COLOUR.ga,
      delta: before === null ? null : KIT.change(now, before, key === 'cvr' ? DELTA.points : undefined),
      was: before === null ? '' : format(before), spark: series[key]?.values };
  });
}
function gaPropertyName(id){
  const item = (GA.props || []).find(prop => String(prop.id) === String(id));
  return item?.displayName || `Property ${id}`;
}
function gaNoData(message){
  gaResetExport();
  $('gaReport').innerHTML = '';
  renderHtml('gaResult', statusCard(message, { forceTone:'info' }));
}
function renderGaReport(currBundle, meta, prevBundle){
  const trend = currBundle?.trend, breakdown = currBundle?.breakdown;
  const summary = gaHasRows(trend) ? trend : breakdown;
  const range = { start:meta.start, end:meta.end };
  if (!gaHasRows(summary)) return gaNoData(`No visits were recorded for ${dateSpan(range)}. The property may have had no traffic, or the range may be too recent.`);

  const prevSummary = gaHasRows(prevBundle?.trend) ? prevBundle.trend : prevBundle?.breakdown;
  const sums = gaSummarizeReport(summary);
  const prevSums = gaHasRows(prevSummary) ? gaSummarizeReport(prevSummary) : null;
  const prevRange = prevSums ? gaPreviousRange(meta.start, meta.end) : null;
  const { axis, series } = gaDailySeries(trend, prevBundle?.trend, range, prevRange, ['sessions', 'keyEvents', 'screenPageViews']);
  const focus = GA_METRIC_LABELS[meta.metric] ? meta.metric : 'sessions';
  const base = ['sessions', 'keyEvents'];
  const focusOnly = !base.includes(focus);
  const columns = [...(focusOnly ? [gaMetricColumn(focus)] : []), COLUMN.sessions, COLUMN.keyEvents, COLUMN.cvr];
  const metrics = [...new Set([...base, focus])];

  const channelRows = gaTabRows(currBundle?.channels, prevBundle?.channels, metrics, !!prevSums);
  const channelTab = { key:'channel', label:'Channels', heading:'Channel', noun:'channels', primary:'sessions', count:gaReportRows(currBundle?.channels, base).length, colour:SRC_COLOUR.ga, columns, rows:channelRows };
  const tabs = [channelTab];
  if (meta.dim !== 'sessionDefaultChannelGroup' && gaHasRows(breakdown)){
    const isDate = meta.dim === 'date';
    const name = GA_DIM_LABELS[meta.dim] || meta.dim;
    const isUrl = meta.dim === 'fullPageUrl';
    const tab = {
      key:'chosen', label:name, heading:name, noun:'rows', primary: focus, colour:SRC_COLOUR.ga, columns,
      count: breakdown.rows.length,
      // Days are compared by position in the chart, not by matching dates.
      rows: gaTabRows(breakdown, isDate ? null : prevBundle?.breakdown, metrics, !!prevSums, {
        label: row => isDate ? blendGaDate(row.key) : row.key || '(not set)',
        extra: row => isDate ? { sub: shortDate(blendGaDate(row.key), { weekday:true }) } : isUrl ? { link: /^https?:/.test(row.key) ? row.key : `https://${row.key}` } : {}
      }),
      note: breakdown.rows.length >= 200 ? `Showing the top 200 by ${gaMetricLabel(focus).toLowerCase()}.` : ''
    };
    // The dimension someone picked is the one they want to read first.
    if (isDate) tabs.push(tab); else tabs.unshift(tab);
  }
  const moving = tabs[0];
  const verdict = gaOverviewVerdict(sums, prevSums, topMoves(moving.key, moving.rows, COLUMN.sessions, 1).map(item => ({ label:item.label, delta:`${item.delta.direction > 0 ? 'up' : 'down'} ${item.delta.text}` })));
  const text = prevSums?.sessions ? verdict.text : `${FMT.count(sums.sessions)} sessions led to ${FMT.credit(sums.keyEvents)} key events.`;
  renderHtml('gaResult', '');
  KIT.render($('gaReport'), {
    id:'ga', file:`ga4-${meta.start}-${meta.end}`,
    context: `${gaPropertyName(meta.prop)} · ${periodText(range, prevRange)}`,
    insight: { text, tone:verdict.tone },
    highlights: topMoves(moving.key, moving.rows, COLUMN.sessions),
    tiles: gaTiles(['sessions', 'keyEvents', 'cvr', 'screenPageViews'], sums, prevSums, series),
    chart: { axis, series }, explorer: { tabs }
  });
  gaSetExport(`ga4-${meta.dim}-${meta.start}-${meta.end}.csv`, gaToCSV(breakdown || trend));
}
function gaKeyEventsVerdict(items, sums, prevSums){
  const withPrev = items.filter(item => Number(item.prevValue) > 0);
  if (!withPrev.length){
    return { text:'Turn on Compare to see which events moved.', tone:'neutral' };
  }
  const scored = withPrev
    .map(item => ({
      label: item.label,
      pct: ((Number(item.value) - Number(item.prevValue)) / Number(item.prevValue)) * 100
    }))
    .sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
  const worst = scored.filter(item => item.pct < 0).sort((a, b) => a.pct - b.pct)[0];
  const best = scored.filter(item => item.pct > 0).sort((a, b) => b.pct - a.pct)[0];

  if (worst && worst.pct <= -35){
    const growth = best && best.pct >= 10 ? `${best.label} grew ${best.pct.toFixed(0)}%, but ` : '';
    return {
      text: `${growth}${worst.label} fell ${Math.abs(worst.pct).toFixed(0)}%. Check that its tracking still works.`,
      tone: 'warn'
    };
  }
  const total = Number(sums?.keyEvents || 0);
  const prevTotal = Number(prevSums?.keyEvents || 0);
  if (!prevTotal) return { text:`${formatMetricValue(total)} key events recorded.`, tone:'neutral' };
  const pct = ((total - prevTotal) / prevTotal) * 100;
  if (Math.abs(pct) < 5){
    return { text:'Key events held steady across every selected event.', tone:'neutral' };
  }
  const driver = pct > 0 ? best : worst;
  const detail = driver ? `, led by ${driver.label} (${driver.pct > 0 ? 'up' : 'down'} ${Math.abs(driver.pct).toFixed(0)}%)` : '';
  return {
    text: `Key events ${pct > 0 ? 'rose' : 'fell'} ${Math.abs(pct).toFixed(0)}%${detail}.`,
    tone: pct > 0 ? 'good' : 'bad'
  };
}
function renderGaKeyEventsReport(currBundle, meta, prevBundle){
  const summary = gaPickSummaryReport(currBundle);
  const range = { start:meta.start, end:meta.end };
  if (!summary) return gaNoData(`None of the selected events fired between ${dateSpan(range)}.`);

  const prevSummary = gaPickSummaryReport(prevBundle);
  const sums = gaSummarizeReport(summary);
  const prevSums = prevSummary ? gaSummarizeReport(prevSummary) : null;
  const prevRange = prevSums ? gaPreviousRange(meta.start, meta.end) : null;
  const { axis, series } = gaDailySeries(currBundle.trend, prevBundle?.trend, range, prevRange, ['keyEvents', 'sessions']);

  // The breakdown can come back on a different dimension than the one asked for
  // when GA4 refused the attributed combination, so label what actually arrived.
  const dim = currBundle.breakdownDim || meta.breakdown;
  const dimLabel = GA_DIM_LABELS[dim] || dim;
  const attributed = gaIsAttributionDim(dim);
  const sameDim = prevBundle && (prevBundle.breakdownDim || meta.breakdown) === dim;
  const eventRows = pairRows(gaReportRows(currBundle.eventTotals, ['keyEvents', 'eventCount']), gaReportRows(prevBundle?.eventTotals, ['keyEvents', 'eventCount']),
    { compare: !!prevSums, values: row => ({ keyEvents:Number(row.keyEvents || 0), eventCount:Number(row.eventCount || 0) }) });
  const splitRows = pairRows(gaReportRows(currBundle.breakdown, ['keyEvents']), sameDim ? gaReportRows(prevBundle.breakdown, ['keyEvents']) : [],
    { cap:50, compare: !!prevSums, values: row => ({ keyEvents:Number(row.keyEvents || 0) }) });
  const total = splitRows.reduce((sum, row) => sum + row.values.keyEvents, 0);
  splitRows.forEach(row => { row.values.share = total ? row.values.keyEvents / total : null; });
  const share = { key:'share', label:'Share', format:FMT.percent(0), sum:false };

  const verdict = gaKeyEventsVerdict(eventRows.map(row => ({ label:row.label, value:row.values.keyEvents, prevValue:row.prev?.keyEvents || 0 })), sums, prevSums);
  renderHtml('gaResult', '');
  KIT.render($('gaReport'), {
    id:'gaEvents', file:`ga4-key-events-${meta.start}-${meta.end}`,
    context: `${gaPropertyName(meta.prop)} · ${meta.eventNames.length === 1 ? meta.eventNames[0] : `${meta.eventNames.length} events`} · ${periodText(range, prevRange)}`,
    insight: { text: prevSums ? verdict.text : `${FMT.credit(sums.keyEvents)} key events were recorded.`, tone:verdict.tone },
    highlights: topMoves('events', eventRows, COLUMN.keyEvents),
    tiles: gaTiles(['keyEvents', 'cvr', 'sessions'], sums, prevSums, series),
    chart: { axis, series },
    explorer: { tabs: [
      { key:'events', label:'Events', heading:'Event', noun:'events', primary:'keyEvents', count:eventRows.filter(row => !row.gone).length, colour:SRC_COLOUR.ga,
        columns:[COLUMN.keyEvents, { key:'eventCount', label:'Event count', format:FMT.count }], rows:eventRows },
      { key:'split', label:dimLabel, heading:dimLabel, noun:'rows', primary:'keyEvents', count:splitRows.filter(row => !row.gone).length, colour:SRC_COLOUR.ga,
        columns:[COLUMN.keyEvents, share], rows:splitRows,
        note: currBundle.attributionError
          ? 'GA4 would not serve the attributed split for this property, so these channels are session-scoped and will not match Advertising → Key event performance.'
          : attributed ? 'Credited the same way as Advertising → Key event performance in GA4.' : '' }
    ] }
  });
  gaSetExport(`ga4-key-events-${dim}-${meta.start}-${meta.end}.csv`, gaToCSV(currBundle.breakdown));
}
function gaSummarizeReport(report){
  const sums = {};
  for (const row of (report?.rows || [])){
    row.metricValues?.forEach((mv, index) => {
      const key = report.metricHeaders?.[index]?.name;
      if (!key) return;
      sums[key] = (sums[key] || 0) + Number(mv.value || 0);
    });
  }
  return sums;
}
function gaPickSummaryReport(bundle){
  if (gaHasRows(bundle?.eventTotals)) return bundle.eventTotals;
  if (gaHasRows(bundle?.trend)) return bundle.trend;
  if (gaHasRows(bundle?.breakdown)) return bundle.breakdown;
  return null;
}
function gaPctDelta(curr, prev){
  if (prev == null || prev === 0) return { text:"—", cls:"" };
  const d = ((curr - prev) / prev) * 100;
  return { text: (d > 0 ? "+" : "") + d.toFixed(1) + "%", cls: d >= 0 ? "up" : "down" };
}
function gaToCSV(data){
  const dimH = (data?.dimensionHeaders || []).map(h => h.name);
  const metH = (data?.metricHeaders || []).map(h => h.name);
  const head = dimH.concat(metH);
  const lines = [ head.join(",") ];
  for (const r of (data?.rows || [])){
    const dims = (r.dimensionValues || []).map(v => `"${String(v.value || "").replace(/"/g,'""')}"`);
    const mets = (r.metricValues || []).map(v => String(v.value || "0"));
    lines.push(dims.concat(mets).join(","));
  }
  return lines.join("\n");
}


// Ends GA4

// ===== CallRail =====
function crIso(d){
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function isoAddDays(iso, delta){
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + delta);
  return crIso(d);
}
function monthStartISO(d=new Date()){
  const x = new Date(d);
  x.setDate(1);
  return crIso(x);
}
function monthEndISO(d=new Date()){
  const x = new Date(d);
  // last day of month
  x.setMonth(x.getMonth()+1);
  x.setDate(0);
  return crIso(x);
}

function setServiceActive(id, connected){
  const el = $(id);
  if (!el) return;
  el.textContent = connected ? 'Connected' : 'Not connected';
  el.classList.toggle('is-on', !!connected);
  el.classList.remove('is-bad');
}
function setCallrailSettingsConnected(connected){
  $('settingsCallrailCard')?.classList.toggle('is-connected', !!connected);
  renderCallrailSetting();
}
// The key field shows only when there is something to type: no key yet, a key
// that failed, or a key being replaced.
function renderCallrailSetting(){
  const card = $('settingsCallrailCard');
  if (!card || !CR.inited) return;
  const connected = card.classList.contains('is-connected');
  const busy = !connected && !!(CR.connecting || CR.savingKey);
  const failed = CR.hasKey && !connected && !busy;
  if (!connected) CR.replacingKey = false;
  setServiceActive('callrailActiveStatus', connected);
  const pill = $('callrailActiveStatus');
  if (busy) pill.textContent = 'Connecting…';
  if (failed){ pill.textContent = 'Not working'; pill.classList.add('is-bad'); }
  const count = CR.accounts?.length || 0;
  const note = $('crStatus');
  note.textContent = CR.keyNotice || (connected ? `${count} account${count === 1 ? '' : 's'} available.`
    : busy ? 'Checking the key with CallRail.'
    : failed ? (CR.statusText || 'CallRail did not accept the key.')
    : 'Adds calls, sources and recordings to your reports.');
  note.classList.toggle('is-bad', !!CR.keyNotice || failed);
  $('crKeyForm').hidden = (connected && !CR.replacingKey) || (busy && !CR.savingKey);
  $('crKeyCancel').hidden = !CR.replacingKey;
  $('crSaveKey').disabled = !!CR.savingKey;
  $('crSaveKey').textContent = CR.savingKey ? 'Connecting…' : 'Connect';
  $('settingsRefreshCallrail').hidden = !CR.hasKey || busy || CR.replacingKey;
  $('settingsRefreshCallrail').textContent = failed ? 'Try again' : 'Reload accounts';
  $('crReplaceKey').hidden = !connected || CR.replacingKey;
  $('crDisconnect').hidden = !CR.hasKey || busy || CR.replacingKey;
  renderSettingsSummary();
}
// What the Google account opens. A count shows once that list has been loaded.
function renderSettingsSummary(){
  const summary = $('settingsSummary');
  if (!summary) return;
  const google = !!$('settingsGoogleCard')?.classList.contains('is-connected');
  const callrail = !!$('settingsCallrailCard')?.classList.contains('is-connected');
  summary.textContent = google && callrail ? 'Google and CallRail are connected'
    : google ? 'Google is connected' : callrail ? 'CallRail is connected' : 'Connect an account to load reports';
  const host = $('settingsServices');
  host.hidden = !google;
  if (!google) return;
  const services = [
    ['navPerf', 'Search Console', state.sites?.length],
    ['navAnalytics', 'Analytics', GA.props?.length],
    ['navGoogleAds', 'Google Ads'],
    ['navGbp', 'Business Profile'],
    ['navMerchant', 'Merchant Center']
  ];
  host.innerHTML = '<span>Used for</span>' + services.map(([nav, name, count]) =>
    `<button type="button" class="st-chip" data-open-tab="${nav}" title="Open ${name}">${name}${count ? ` <b>${count}</b>` : ''}</button>`).join('');
}
async function crGetStored(){
  const preferenceKeys = [
    'callrailAccountNumericId','callrailCompanyId',
    'callrailRange','callrailStart','callrailEnd','callrailGroupBy',
    'callrailDevice','callrailLeadStatus','callrailFirstTime','callrailMinDur','callrailMaxDur'
  ];
  const [localValues, sessionValues] = await Promise.all([
    chrome.storage.local.get([...preferenceKeys, 'callrailApiKey']),
    chrome.storage.session.get('callrailApiKey')
  ]);

  let callrailApiKey = sessionValues.callrailApiKey || '';
  if (!callrailApiKey && localValues.callrailApiKey){
    // Migrate the credential from older versions without interrupting this session.
    callrailApiKey = localValues.callrailApiKey;
    await chrome.storage.session.set({ callrailApiKey });
  }
  if (localValues.callrailApiKey) await chrome.storage.local.remove('callrailApiKey');
  delete localValues.callrailApiKey;
  return { ...localValues, callrailApiKey };
}
async function crSetStored(obj){
  const values = { ...(obj || {}) };
  if (Object.prototype.hasOwnProperty.call(values, 'callrailApiKey')){
    const callrailApiKey = values.callrailApiKey;
    delete values.callrailApiKey;
    await chrome.storage.local.remove('callrailApiKey');
    if (callrailApiKey) await chrome.storage.session.set({ callrailApiKey });
    else await chrome.storage.session.remove('callrailApiKey');
  }
  if (Object.keys(values).length) await chrome.storage.local.set(values);
}

function crFillSelect(selId, items, {placeholder="Select…", valueKey="value", labelKey="label", allowEmpty=false, emptyLabel="All"}={}){
  const sel = $(selId); if(!sel) return;
  sel.innerHTML = '';
  if (allowEmpty){
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = emptyLabel;
    sel.appendChild(opt);
  }
  if (!items?.length){
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = placeholder;
    sel.appendChild(opt);
    return;
  }
  for (const it of items){
    const opt = document.createElement('option');
    opt.value = it[valueKey];
    opt.textContent = it[labelKey];
    sel.appendChild(opt);
  }
}

function crRowsToCSV(rows, meta){
  const head = ['Source','Total Calls','Answered Calls','Missed Calls','Voicemails','Returning Callers','First-Time Callers','Average Duration'];
  const lines = [head.join(',')];
  for (const r of (rows||[])){
    const line = [
      r.key,
      r.total_calls,
      r.answered_calls,
      r.missed_calls,
      r.voicemails,
      r.returning_callers,
      r.first_time_callers,
      r.formatted_average_duration
    ].map(v => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g,'""')}"` : s;
    }).join(',');
    lines.push(line);
  }
  const prefix = meta ? `# ${meta.companyName||''} | ${meta.start}..${meta.end} | group_by=${meta.groupBy}\n` : '';
  return prefix + lines.join('\n');
}

async function crFetchSummary(payload){
  const response = await send(Object.assign({ type:'callrailCallSummary' }, payload));
  if (!response.ok) throw apiErrorFromResponse(response, 'CallRail error');
  return {
    data: response.data || {},
    cache: response.cache || null
  };
}
function crSummarizeRows(rows){
  const summary = (rows || []).reduce((acc, row) => {
    const totalCalls = Number(row.total_calls || 0);
    const avgDuration = Number(row.average_duration || 0);
    acc.total_calls += totalCalls;
    acc.answered_calls += Number(row.answered_calls || 0);
    acc.missed_calls += Number(row.missed_calls || 0);
    acc.voicemails += Number(row.voicemails || 0);
    acc.returning_callers += Number(row.returning_callers || 0);
    acc.first_time_callers += Number(row.first_time_callers || 0);
    acc.duration_weighted += avgDuration * totalCalls;
    return acc;
  }, {
    total_calls: 0,
    answered_calls: 0,
    missed_calls: 0,
    voicemails: 0,
    returning_callers: 0,
    first_time_callers: 0,
    duration_weighted: 0
  });
  summary.average_duration = summary.total_calls ? (summary.duration_weighted / summary.total_calls) : 0;
  summary.formatted_average_duration = formatDurationShort(summary.average_duration);
  return summary;
}
function crRate(part, total){
  const denominator = Number(total || 0);
  if (!denominator) return 0;
  return Number(part || 0) / denominator;
}
async function crLoadAccounts({ forceRefresh=false } = {}){
  crSetStatus('Connecting to CallRail…');
  const r = await send({ type: 'callrailListAccounts', forceRefresh: !!forceRefresh });
  if (!r.ok) throw apiErrorFromResponse(r, 'CallRail error');
  CR.accountCache = r.cache || null;
  CR.accounts = (r.data?.accounts || []).map(a => ({
    id: a.id,
    numeric_id: a.numeric_id,
    name: a.name
  }));

  // prefer numeric_id for subsequent endpoints
  const items = CR.accounts.map(a => ({ value: String(a.numeric_id || a.id || ''), label: `${a.name} • ${a.numeric_id || a.id}` }));
  crFillSelect('crAccount', items, {placeholder:'Select account', valueKey:'value', labelKey:'label'});
  const stored = await crGetStored();
  const sel = $('crAccount');
  if (sel){
    const preferred = stored.callrailAccountNumericId;
    if (preferred && Array.from(sel.options).some(o=>o.value===String(preferred))) sel.value = String(preferred);
    else if (sel.options.length) sel.selectedIndex = 0;
  }
  await crSetStored({ callrailAccountNumericId: $('crAccount')?.value || '' });
  await crLoadCompanies({ forceRefresh });
  crRenderListCacheNote();
  setCallrailSettingsConnected(true);
  crSetStatus('Connected');
}

async function crLoadCompanies({ forceRefresh=false } = {}){
  const accountId = $('crAccount')?.value;
  if (!accountId) return;
  const r = await send({ type:'callrailListCompanies', accountId, forceRefresh: !!forceRefresh });
  if ($('crAccount')?.value !== accountId) return; // another account was picked meanwhile
  if (!r.ok) throw apiErrorFromResponse(r, 'Failed to list companies');
  CR.companyCache = r.cache || null;
  CR.companies = (r.data?.companies || []).map(c => ({ id:c.id, name:c.name }));
  const items = CR.companies.map(c => ({ value: c.id, label: c.name }));
  crFillSelect('crCompany', items, {placeholder:'All companies', valueKey:'value', labelKey:'label', allowEmpty:true, emptyLabel:'All companies'});
  const stored = await crGetStored();
  const sel = $('crCompany');
  if (sel && stored.callrailCompanyId && Array.from(sel.options).some(o=>o.value===stored.callrailCompanyId)){
    sel.value = stored.callrailCompanyId;
  }
  crRenderListCacheNote();
}

// Several panels need CallRail set up, often at the same moment, so they all wait
// on the same set-up. A failed connection is tried again on the next visit.
async function crEnsureInit(){
  await (CR.initPromise ||= crInit());
  if (CR.hasKey && !CR.accounts?.length) await crConnect();
}
function crConnect(){
  if (CR.connecting) return CR.connecting;
  CR.connecting = crLoadAccounts()
    .then(() => { try{ crRenderConnection(); }catch(_){} })
    .catch(e => {
      setCallrailSettingsConnected(false);
      crSetStatus(e.message || String(e));
      if (!CR.data) renderApiError('crResult', e, 'crRefreshLists');
    })
    .finally(() => { CR.connecting = null; renderCallrailSetting(); });
  renderCallrailSetting();
  return CR.connecting;
}
async function crInit(){
  CR.inited = true;

  // restore saved values
  const stored = await crGetStored();
  const hasKey = CR.hasKey = !!stored.callrailApiKey;
  setCallrailSettingsConnected(false);

  // Restore ranges/filters
  const rangeSelect = $('crRange');
  if (stored.callrailRange && rangeSelect
      && Array.from(rangeSelect.options || []).some(o => o.value === stored.callrailRange)){
    rangeSelect.value = stored.callrailRange;
  }
  if (stored.callrailGroupBy && CR_GROUPS.some(g => g.key === stored.callrailGroupBy)){
    CR.filters.group = stored.callrailGroupBy;
  }
  if (stored.callrailDevice) $('crDevice').value = stored.callrailDevice;
  if (stored.callrailLeadStatus != null) $('crLeadStatus').value = stored.callrailLeadStatus;
  if (stored.callrailFirstTime != null) $('crFirstTime').value = stored.callrailFirstTime;
  if (stored.callrailMinDur != null) $('crMinDur').value = stored.callrailMinDur;
  if (stored.callrailMaxDur != null) $('crMaxDur').value = stored.callrailMaxDur;

  const range = $('crRange')?.value || '28';
  const isCustomRange = range === 'custom';
  if (stored.callrailStart) $('crStart').value = stored.callrailStart;
  if (stored.callrailEnd) $('crEnd').value = stored.callrailEnd;
  syncDateRangeControl('crStart');
  setDateRangeMode('crRange', 'crStart', isCustomRange);

  // wire events
  // Range, account and company changes are wired in mountCallRail(); wiring
  // them twice fired two reports per change.
  on('crRefreshLists','click', async ()=>{
    try{
      await crLoadAccounts({ forceRefresh:true });
    }catch(e){ setCallrailSettingsConnected(false); crSetStatus(e.message || String(e), true); }
  });
  on('settingsRefreshCallrail','click', async ()=>{
    setReportBusy(['settingsRefreshCallrail'], true);
    try{
      await crLoadAccounts({ forceRefresh:true });
      notify('CallRail accounts reloaded.');
    }catch(e){ setCallrailSettingsConnected(false); crSetStatus(e.message || String(e), true); }
    finally{ setReportBusy(['settingsRefreshCallrail'], false); }
  });
  const setKeyNotice = text => { CR.keyNotice = text; renderCallrailSetting(); };
  on('crApiKey','input', () => { if (CR.keyNotice) setKeyNotice(''); });
  on('crReplaceKey','click', () => { CR.replacingKey = true; renderCallrailSetting(); $('crApiKey').focus(); });
  on('crKeyCancel','click', () => { CR.replacingKey = false; $('crApiKey').value = ''; setKeyNotice(''); $('crReplaceKey').focus(); });

  on('crKeyForm','submit', async event => {
    event.preventDefault();
    if (CR.savingKey) return;
    const val = $('crApiKey').value.trim();
    if (!val){
      setKeyNotice('Paste a key first.');
      $('crApiKey').focus();
      return;
    }
    CR.savingKey = true;
    CR.keyNotice = '';
    try{
      await crSetStored({ callrailApiKey: val });
      CR.hasKey = true;
      CR.accounts = null;
      clearCallrailReport();
      setCallrailSettingsConnected(false);
      await send({ type:'callrailInvalidateCache' }).catch(()=>null);
      CR.accountCache = null;
      CR.companyCache = null;
      CR.reportCache = null;
      crRenderListCacheNote();
      crRenderReportCacheNote();
      await crLoadAccounts({ forceRefresh:true });
      // Kept in the field after a failure, so it can be corrected.
      $('crApiKey').value = '';
      notify('CallRail connected.');
    }catch(e){ crSetStatus(e.message || String(e), true); }
    finally{ CR.savingKey = false; renderCallrailSetting(); }
  });
  on('crDisconnect','click', async ()=>{
    await crSetStored({ callrailApiKey:'', callrailAccountNumericId:'', callrailCompanyId:'' });
    CR.hasKey = false;
    CR.accounts = null;
    clearCallrailReport();
    await send({ type:'callrailInvalidateCache' }).catch(()=>null);
    CR.accountCache = null;
    CR.companyCache = null;
    CR.reportCache = null;
    $('crApiKey').value = '';
    $('crAccount').innerHTML = '<option value="">Select account</option>';
    $('crCompany').innerHTML = '<option value="">All companies</option>';
    $('crResult').innerHTML = '';
    CR.keyNotice = '';
    setCallrailSettingsConnected(false);
    crRenderListCacheNote();
    crRenderReportCacheNote();
    crSetStatus('Disconnected.');
  });

  // Run and refresh are wired once, in mountCallRail().
  on('crExport','click', ()=>{
    if (!CR.lastRows?.length) return;
    const csv = crRowsToCSV(CR.lastRows, CR.lastMeta);
    const blob = new Blob([csv], {type:'text/csv'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `callrail-${(CR.lastMeta?.groupBy||'source')}-${(CR.lastMeta?.start||'')}-${(CR.lastMeta?.end||'')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // With a key stored, crEnsureInit() connects next.
  if (!hasKey){
    setCallrailSettingsConnected(false);
    crSetStatus('Add an API key in Settings.');
    crFillSelect('crAccount', [], {placeholder:'Add API key'});
    crFillSelect('crCompany', [], {placeholder:'All companies', allowEmpty:true, emptyLabel:'All companies'});
    crRenderListCacheNote();
    crRenderReportCacheNote();
  }
}


// Ends CallRail


/* ---------- Active tab helpers ---------- */
async function getActiveTab(){ const [tab] = await chrome.tabs.query({ active:true, currentWindow:true }); return tab; }
async function getActiveTabUrl(){
  try{ const tab = await getActiveTab(); const url = tab?.url || ''; return /^https?:/i.test(url) ? url : ''; }
  catch{ return ''; }
}
async function collectActivePageDiagnostics(options = {}){
  const mode = options.mode || 'onpage';
  const includeFetch = !!options.includeFetch;
  const includeTags = mode === 'tags' || !!options.includeTags;
  const frameLabel = window.top === window ? 'top frame' : `iframe: ${location.href}`;
  const uniq = (values) => Array.from(new Set((values || []).filter(Boolean)));
  const meta = (selector, attr='content') => (document.querySelector(selector)?.getAttribute(attr) || '').trim();
  const abs = (value) => { try { return new URL(value, location.href).href; } catch { return ''; } };
  const collectMatches = (sources, pattern) => {
    const out = new Set();
    (sources || []).forEach(source => {
      const text = String(source || '');
      if (!text) return;
      const regex = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
      let match;
      while ((match = regex.exec(text)) !== null) out.add((match[1] || match[0] || '').trim());
    });
    return Array.from(out).filter(Boolean);
  };

  const scriptEls = Array.from(document.scripts || []);
  const scriptUrls = uniq(scriptEls.map(script => script.src || script.getAttribute('src') || '').map(url => url.trim()).filter(Boolean));
  const inlineScripts = scriptEls.map(script => script.textContent || '').filter(Boolean);
  const noscripts = Array.from(document.querySelectorAll('noscript')).map(node => node.textContent || '').filter(Boolean);
  const iframeSources = uniq(Array.from(document.querySelectorAll('iframe[src]')).map(frame => frame.getAttribute('src') || '').map(abs).filter(Boolean));
  const resourceUrls = (() => {
    try { return uniq((performance.getEntriesByType?.('resource') || []).map(entry => entry.name).filter(Boolean)); }
    catch { return []; }
  })();
  const textSources = [...inlineScripts, ...noscripts];
  const urlSources = [...scriptUrls, ...resourceUrls, ...iframeSources];
  const allSources = [...textSources, ...urlSources];

  const diagnostics = {
    url: location.href,
    origin: location.origin,
    hostname: location.hostname,
    protocol: location.protocol,
    frame: frameLabel,
    title: (document.title || '').trim(),
    metaDesc: meta('meta[name="description"]') || meta('meta[name="Description"]'),
    robotsMeta: (meta('meta[name="robots"]') || meta('meta[name="ROBOTS"]')).toLowerCase(),
    canonical: abs(document.querySelector('link[rel="canonical"]')?.getAttribute('href') || ''),
    canonicalCrossDomain: false,
    language: document.documentElement?.lang || '',
    charset: meta('meta[charset]', 'charset') || document.characterSet || '',
    viewport: meta('meta[name="viewport"]'),
    doctype: document.doctype ? `<!DOCTYPE ${document.doctype.name}>` : '',
    h1Texts: [],
    h1Count: 0,
    headingCounts: {},
    headingSequence: [],
    headingSkips: 0,
    wordCount: 0,
    internalLinks: 0,
    externalLinks: 0,
    nofollowLinks: 0,
    weakAnchorCount: 0,
    emptyAnchorCount: 0,
    weakAnchorSamples: [],
    imgCount: 0,
    imgMissingAlt: 0,
    iframeCount: document.querySelectorAll('iframe').length,
    ldTypes: [],
    openGraph: {
      title: meta('meta[property="og:title"]'),
      description: meta('meta[property="og:description"]'),
      image: meta('meta[property="og:image"]'),
      type: meta('meta[property="og:type"]'),
      url: meta('meta[property="og:url"]')
    },
    twitterCard: {
      card: meta('meta[name="twitter:card"]'),
      title: meta('meta[name="twitter:title"]'),
      description: meta('meta[name="twitter:description"]'),
      image: meta('meta[name="twitter:image"]')
    },
    robotsTxt: { checked: false, ok: false, status: 0, url: '', error: '' },
    sitemap: { found: false, entries: [], probeUrl: '' },
    tags: []
  };

  try {
    if (diagnostics.canonical) {
      const canonicalHost = new URL(diagnostics.canonical).hostname.replace(/^www\./, '');
      const pageHost = location.hostname.replace(/^www\./, '');
      diagnostics.canonicalCrossDomain = !!canonicalHost && canonicalHost !== pageHost;
    }
  } catch {}

  const headingNodes = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6')).map(node => ({
    level: Number(node.tagName.slice(1)),
    text: (node.textContent || '').replace(/\s+/g, ' ').trim()
  })).filter(node => node.text);
  diagnostics.h1Texts = headingNodes.filter(node => node.level === 1).map(node => node.text);
  diagnostics.h1Count = diagnostics.h1Texts.length;
  ['H1','H2','H3','H4','H5','H6'].forEach(level => { diagnostics.headingCounts[level] = 0; });
  headingNodes.forEach(node => {
    diagnostics.headingCounts[`H${node.level}`] = (diagnostics.headingCounts[`H${node.level}`] || 0) + 1;
    diagnostics.headingSequence.push(`H${node.level}: ${node.text}`);
  });
  for (let index = 1; index < headingNodes.length; index += 1) {
    if ((headingNodes[index].level - headingNodes[index - 1].level) > 1) diagnostics.headingSkips += 1;
  }

  const bodyText = (document.body?.innerText || '').replace(/\s+/g, ' ').trim();
  diagnostics.wordCount = bodyText ? bodyText.split(/\s+/).filter(word => /\w/.test(word)).length : 0;

  const weakPatterns = [/^click here$/i, /^read more$/i, /^learn more$/i, /^more$/i, /^here$/i, /^link$/i, /^view more$/i];
  Array.from(document.querySelectorAll('a[href]')).forEach(anchor => {
    const href = abs(anchor.getAttribute('href') || '');
    if (!href) return;
    let anchorHost = '';
    try { anchorHost = new URL(href).hostname.replace(/^www\./, ''); } catch {}
    const pageHost = location.hostname.replace(/^www\./, '');
    if (anchorHost === pageHost) diagnostics.internalLinks += 1;
    else diagnostics.externalLinks += 1;
    if ((anchor.getAttribute('rel') || '').toLowerCase().includes('nofollow')) diagnostics.nofollowLinks += 1;
    const anchorText = ((anchor.textContent || '').replace(/\s+/g, ' ').trim() || anchor.getAttribute('aria-label') || '').trim();
    if (!anchorText) diagnostics.emptyAnchorCount += 1;
    else if (weakPatterns.some(pattern => pattern.test(anchorText))) {
      diagnostics.weakAnchorCount += 1;
      if (diagnostics.weakAnchorSamples.length < 6) diagnostics.weakAnchorSamples.push(anchorText);
    }
  });

  const images = Array.from(document.querySelectorAll('img'));
  diagnostics.imgCount = images.length;
  diagnostics.imgMissingAlt = images.filter(image => !image.hasAttribute('alt') || String(image.getAttribute('alt')).trim() === '').length;

  Array.from(document.querySelectorAll('script[type="application/ld+json"]')).forEach(script => {
    try {
      const walk = (value) => {
        if (!value) return;
        if (Array.isArray(value)) return value.forEach(walk);
        if (typeof value !== 'object') return;
        if (Array.isArray(value['@graph'])) value['@graph'].forEach(walk);
        const types = value['@type'];
        if (typeof types === 'string') diagnostics.ldTypes.push(types);
        if (Array.isArray(types)) types.forEach(type => diagnostics.ldTypes.push(type));
      };
      walk(JSON.parse(script.textContent || 'null'));
    } catch {}
  });
  diagnostics.ldTypes = uniq(diagnostics.ldTypes);

  if (includeFetch) {
    const robotsUrl = `${location.origin.replace(/\/$/, '')}/robots.txt`;
    diagnostics.robotsTxt.url = robotsUrl;
    diagnostics.robotsTxt.checked = true;
    try {
      const response = await fetch(robotsUrl, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(6000) });
      diagnostics.robotsTxt.ok = response.ok;
      diagnostics.robotsTxt.status = response.status;
      const text = response.ok ? await response.text() : '';
      const sitemapEntries = text
        .split(/\r?\n/)
        .map(line => line.match(/^\s*sitemap:\s*(.+)$/i)?.[1]?.trim() || '')
        .filter(Boolean);
      diagnostics.sitemap.entries = uniq([...diagnostics.sitemap.entries, ...sitemapEntries]);
      diagnostics.sitemap.found = diagnostics.sitemap.entries.length > 0;
    } catch (error) {
      diagnostics.robotsTxt.error = String(error?.message || error);
    }
    diagnostics.sitemap.probeUrl = `${location.origin.replace(/\/$/, '')}/sitemap.xml`;
    if (!diagnostics.sitemap.found) {
      try {
        let response = await fetch(diagnostics.sitemap.probeUrl, { method: 'HEAD', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(6000) });
        if (!response.ok || response.status === 405) response = await fetch(diagnostics.sitemap.probeUrl, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(6000) });
        if (response.ok) {
          diagnostics.sitemap.found = true;
          diagnostics.sitemap.entries = uniq([...diagnostics.sitemap.entries, diagnostics.sitemap.probeUrl]);
        }
      } catch {}
    }
  }

  if (includeTags) {
    const tagHits = [];
    const addHit = (vendor, { ids = [], evidence = [], confidence = 'medium', notes = [] } = {}) => {
      const cleanIds = uniq(ids.map(id => String(id).trim()).filter(Boolean));
      const cleanEvidence = uniq(evidence.map(item => String(item).trim()).filter(Boolean));
      const cleanNotes = uniq(notes.map(item => String(item).trim()).filter(Boolean));
      if (!cleanIds.length && !cleanEvidence.length) return;
      tagHits.push({ vendor, status: 'detected', ids: cleanIds, evidence: cleanEvidence, frame: frameLabel, confidence, notes: cleanNotes });
    };
    const hasUrl = (pattern) => urlSources.some(source => pattern.test(String(source)));
    const hasText = (pattern) => textSources.some(source => pattern.test(String(source)));
    const dataLayerDump = (() => { try { return JSON.stringify(window.dataLayer || []); } catch { return ''; } })();
    const gtmKeys = (() => { try { return Object.keys(window.google_tag_manager || {}); } catch { return []; } })();

    const gtmIds = uniq([
      ...collectMatches(allSources, /(GTM-[A-Z0-9]{4,})/i),
      ...gtmKeys.filter(key => /^GTM-[A-Z0-9]{4,}$/i.test(key))
    ]);
    const googleIds = uniq([
      ...collectMatches(allSources, /((?:G|AW|DC)-[A-Z0-9-]{4,})/i),
      ...collectMatches([dataLayerDump], /((?:G|AW|DC)-[A-Z0-9-]{4,})/i)
    ]);
    const metaIds = uniq([
      ...collectMatches(textSources, /fbq\s*\(\s*['"]init['"]\s*,\s*['"](\d{5,})['"]/i),
      ...collectMatches(allSources, /facebook\.com\/tr\?id=(\d{5,})/i)
    ]);
    const uetIds = uniq(collectMatches(allSources, /(?:\bti\s*[:=]\s*['"]?|\btagid['"]?\s*:\s*['"]?)(\d{5,})/i));
    const clarityIds = uniq(collectMatches(allSources, /clarity\.ms\/tag\/([a-z0-9]+)/i));
    const hotjarIds = uniq([
      ...collectMatches(allSources, /hotjar-(\d+)\.js/i),
      ...collectMatches(allSources, /\bhjid\s*[:=]\s*(\d+)/i)
    ]);
    const redditIds = uniq(collectMatches(allSources, /rdt\s*\(\s*['"]init['"]\s*,\s*['"]([a-zA-Z0-9_:-]+)['"]/i));
    const quoraIds = uniq(collectMatches(allSources, /qp\s*\(\s*['"]init['"]\s*,\s*['"]([a-zA-Z0-9_-]+)['"]/i));
    const linkedinIds = uniq(collectMatches(allSources, /_linkedin_partner_id\s*=\s*['"](\d+)['"]/i));
    const pinterestIds = uniq(collectMatches(allSources, /pintrk\s*\(\s*['"]load['"]\s*,\s*['"]([a-zA-Z0-9]+)['"]/i));
    const tiktokIds = uniq(collectMatches(allSources, /ttq\.load\(\s*['"]([a-zA-Z0-9]+)['"]/i));
    const twitterIds = uniq(collectMatches(allSources, /twq\s*\(\s*['"]config['"]\s*,\s*['"]([a-zA-Z0-9]+)['"]/i));
    const snapIds = uniq(collectMatches(allSources, /snaptr\s*\(\s*['"]init['"]\s*,\s*['"]([a-zA-Z0-9-]+)['"]/i));

    if (gtmIds.length || hasUrl(/googletagmanager\.com\/gtm\.js/i) || hasUrl(/googletagmanager\.com\/ns\.html/i)) {
      addHit('Google Tag Manager', { ids: gtmIds, evidence: ['script src', hasUrl(/googletagmanager\.com\/ns\.html/i) ? 'iframe' : ''].filter(Boolean), confidence: gtmIds.length ? 'high' : 'medium' });
    }
    if (googleIds.length || hasUrl(/googletagmanager\.com\/gtag\/js/i) || typeof window.gtag === 'function') {
      addHit('Google tag / gtag.js', {
        ids: googleIds,
        evidence: ['script src', typeof window.gtag === 'function' ? 'global object' : '', googleIds.length ? 'dataLayer' : ''].filter(Boolean),
        confidence: googleIds.length ? 'high' : 'medium'
      });
    }
    if (googleIds.some(id => /^G-/i.test(id))) addHit('GA4', { ids: googleIds.filter(id => /^G-/i.test(id)), evidence: ['script src', dataLayerDump ? 'dataLayer' : ''].filter(Boolean), confidence: 'high' });
    if (googleIds.some(id => /^AW-/i.test(id))) addHit('Google Ads', { ids: googleIds.filter(id => /^AW-/i.test(id)), evidence: ['script src', dataLayerDump ? 'dataLayer' : ''].filter(Boolean), confidence: 'high' });
    if (googleIds.some(id => /^DC-/i.test(id))) addHit('DoubleClick', { ids: googleIds.filter(id => /^DC-/i.test(id)), evidence: ['script src', dataLayerDump ? 'dataLayer' : ''].filter(Boolean), confidence: 'high' });
    if (metaIds.length || hasUrl(/connect\.facebook\.net\/.*fbevents\.js/i) || typeof window.fbq === 'function') {
      addHit('Meta Pixel', { ids: metaIds, evidence: ['script src', typeof window.fbq === 'function' ? 'global object' : '', hasText(/fbq\s*\(/i) ? 'inline init' : ''].filter(Boolean), confidence: metaIds.length ? 'high' : 'medium' });
    }
    if (uetIds.length || hasUrl(/bat\.bing\.com\/bat\.js/i) || typeof window.uetq !== 'undefined') {
      addHit('Microsoft Ads / UET', { ids: uetIds, evidence: ['script src', typeof window.uetq !== 'undefined' ? 'global object' : '', hasText(/UET\s*\(/i) ? 'inline init' : ''].filter(Boolean), confidence: uetIds.length ? 'high' : 'medium' });
    }
    if (clarityIds.length || hasUrl(/clarity\.ms\/tag\//i) || typeof window.clarity === 'function') {
      addHit('Microsoft Clarity', { ids: clarityIds, evidence: ['script src', typeof window.clarity === 'function' ? 'global object' : ''].filter(Boolean), confidence: clarityIds.length ? 'high' : 'medium' });
    }
    if (hotjarIds.length || hasUrl(/hotjar/i) || typeof window.hj === 'function') {
      addHit('Hotjar', { ids: hotjarIds, evidence: ['script src', typeof window.hj === 'function' ? 'global object' : '', hasText(/hjid/i) ? 'inline init' : ''].filter(Boolean), confidence: hotjarIds.length ? 'high' : 'medium' });
    }
    if (redditIds.length || hasUrl(/redditstatic\.com\/ads\/pixel/i) || typeof window.rdt === 'function') {
      addHit('Reddit Pixel', { ids: redditIds, evidence: ['script src', typeof window.rdt === 'function' ? 'global object' : '', hasText(/rdt\s*\(/i) ? 'inline init' : ''].filter(Boolean), confidence: redditIds.length ? 'high' : 'medium' });
    }
    if (quoraIds.length || hasUrl(/quora\.com\/qevents/i) || typeof window.qp === 'function') {
      addHit('Quora Pixel', { ids: quoraIds, evidence: ['script src', typeof window.qp === 'function' ? 'global object' : '', hasText(/qp\s*\(/i) ? 'inline init' : ''].filter(Boolean), confidence: quoraIds.length ? 'high' : 'medium' });
    }
    if (linkedinIds.length || hasUrl(/licdn\.com\/li\.lms-analytics\/insight/i)) {
      addHit('LinkedIn Insight', { ids: linkedinIds, evidence: ['script src', hasText(/linkedin_partner_id/i) ? 'inline init' : ''].filter(Boolean), confidence: linkedinIds.length ? 'high' : 'medium' });
    }
    if (pinterestIds.length || hasUrl(/s\.pinimg\.com\/ct\/core\.js/i) || typeof window.pintrk === 'function') {
      addHit('Pinterest', { ids: pinterestIds, evidence: ['script src', typeof window.pintrk === 'function' ? 'global object' : '', hasText(/pintrk\s*\(/i) ? 'inline init' : ''].filter(Boolean), confidence: pinterestIds.length ? 'high' : 'medium' });
    }
    if (tiktokIds.length || hasUrl(/analytics\.tiktok\.com/i) || typeof window.ttq === 'object') {
      addHit('TikTok', { ids: tiktokIds, evidence: ['script src', typeof window.ttq === 'object' ? 'global object' : '', hasText(/ttq\./i) ? 'inline init' : ''].filter(Boolean), confidence: tiktokIds.length ? 'high' : 'medium' });
    }
    if (twitterIds.length || hasUrl(/static\.ads-twitter\.com\/uwt\.js/i) || typeof window.twq === 'function') {
      addHit('X / Twitter', { ids: twitterIds, evidence: ['script src', typeof window.twq === 'function' ? 'global object' : '', hasText(/twq\s*\(/i) ? 'inline init' : ''].filter(Boolean), confidence: twitterIds.length ? 'high' : 'medium' });
    }
    if (snapIds.length || hasUrl(/sc-static\.net\/scevent\.min\.js/i) || typeof window.snaptr === 'function') {
      addHit('Snap', { ids: snapIds, evidence: ['script src', typeof window.snaptr === 'function' ? 'global object' : '', hasText(/snaptr\s*\(/i) ? 'inline init' : ''].filter(Boolean), confidence: snapIds.length ? 'high' : 'medium' });
    }

    const otherVendors = [];
    if (hasUrl(/segment\.com|cdn\.segment\.com/i)) otherVendors.push('Segment');
    if (hasUrl(/js\.agent\.rudderstack\.com|cdn\.rudderlabs\.com/i)) otherVendors.push('RudderStack');
    if (hasUrl(/taboola\.com/i)) otherVendors.push('Taboola');
    if (hasUrl(/outbrain\.com/i)) otherVendors.push('Outbrain');
    if (hasUrl(/adroll\.com/i)) otherVendors.push('AdRoll');
    if (hasUrl(/criteo\.com/i)) otherVendors.push('Criteo');
    if (otherVendors.length) {
      addHit('Other marketing tags', {
        ids: otherVendors,
        evidence: ['script src'],
        confidence: 'low',
        notes: ['Matched additional marketing or analytics vendor domains.']
      });
    }

    diagnostics.tags = tagHits;
  }

  return diagnostics;
}
async function runActivePageDiagnostics(options = {}, execOptions = {}){
  const tab = await getActiveTab();
  if (!tab || !/^https?:/i.test(tab.url || '')) throw new Error('Open a public page.');
  const params = {
    target: execOptions.allFrames ? { tabId: tab.id, allFrames: true } : { tabId: tab.id },
    func: collectActivePageDiagnostics,
    args: [options]
  };
  if (execOptions.world === 'MAIN') params.world = 'MAIN';
  const results = await chrome.scripting.executeScript(params);
  return { tab, results };
}
async function collectIndexingSupplement(inspectedUrl){
  const safe = normalizeUrl(inspectedUrl || '');
  const active = normalizeUrl(await getActiveTabUrl().catch(() => ''));
  if (!safe || !active || safe !== active) return null;
  const { results } = await runActivePageDiagnostics({ mode: 'supplement' });
  return results?.[0]?.result || null;
}
function setPanelLoadState(key, loading){
  if (!state?.ui?.panelLoads) return;
  state.ui.panelLoads[key] = !!loading;
  const buttonId = key === 'onPage' ? 'runOnPage' : key === 'structuredData' ? 'runStructuredData' : '';
  const button = buttonId ? $(buttonId) : null;
  if (button) button.disabled = !!loading;
}
const SCAN_TIMEOUT_TEXT = 'Could not scan the page because it did not finish loading. Wait for it, or reload it, then run the scan again.';
const SCAN_BLOCKED_TEXT = 'Could not read this page. Chrome blocks extensions on some pages, such as its own settings and the Web Store. Open a public page, then scan again.';
async function runOnPageAudit({ reason='button' } = {}){
  if (state.ui.panelLoads.onPage) return false;
  setPanelLoadState('onPage', true);
  renderReportLoading('onPageResult', 'Scanning the active page…');
  try{
    const { results } = await withTimeout(runActivePageDiagnostics({ mode: 'onpage', includeFetch: true }), 25000, SCAN_TIMEOUT_TEXT);
    const page = results?.[0]?.result;
    if (!page) throw new Error(SCAN_BLOCKED_TEXT);
    renderOnPage(page);
    return true;
  }catch(err){
    clearResult('❌ ' + (err?.message || err), 'onPageResult');
    return false;
  }finally{
    setPanelLoadState('onPage', false);
  }
}
async function runStructuredDataScan({ reason='button' } = {}){
  if (state.ui.panelLoads.structuredData) return false;
  setPanelLoadState('structuredData', true);
  const tab = await getActiveTab().catch(() => null);
  if (!tab || !/^https?:/i.test(tab.url || '')) {
    setPanelLoadState('structuredData', false);
    clearResult('Open a public page.', 'structuredDataResult');
    return false;
  }
  renderReportLoading('structuredDataResult', 'Scanning page structured data…');
  try{
    const results = await withTimeout(chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractStructuredDataFromPage
    }), 25000, SCAN_TIMEOUT_TEXT);
    if (!results?.[0]?.result) throw new Error(SCAN_BLOCKED_TEXT);
    renderStructuredData(results[0].result);
    return true;
  }catch(err){
    clearResult('❌ ' + (err?.message || err), 'structuredDataResult');
    return false;
  }finally{
    setPanelLoadState('structuredData', false);
  }
}
function chooseBestProperty(sites, pageUrl){
  if(!Array.isArray(sites) || !pageUrl) return null;
  let best = null, bestScore = -1, bestLen = -1;
  let host = ''; try { host = new URL(pageUrl).hostname || ''; } catch{}
  for(const s of sites){
    const site = s.siteUrl; let covers = false, score = 0, len = site.length;
    if(site.startsWith('sc-domain:')){
      const domain = site.split(':')[1];
      if(host === domain || (host && host.endsWith('.'+domain))){ covers = true; score = 1; len = domain.length; }
    } else if(pageUrl.startsWith(site)){ covers = true; score = 2; len = site.length; }
    if(covers){ if(score > bestScore || (score === bestScore && len > bestLen)){ best = site; bestScore = score; bestLen = len; } }
  }
  return best;
}

/* ---------- Renderers ---------- */
function ms(v){ return typeof v==='number' ? `${(v/1000).toFixed(2)}s` : (v||'—'); }
function toTitleCase(value=''){
  return String(value || '')
    .toLowerCase()
    .replace(/\b\w/g, letter => letter.toUpperCase());
}
function humanizeInspectionValue(value){
  if (value == null || value === '') return '—';
  const key = String(value);
  const map = {
    PASS: 'Valid',
    FAIL: 'Issue detected',
    NEUTRAL: 'Excluded',
    PARTIAL: 'Partial',
    VERDICT_UNSPECIFIED: 'Unknown',
    ALLOWED: 'Allowed',
    DISALLOWED: 'Blocked',
    ROBOTS_TXT_STATE_UNSPECIFIED: 'Unknown',
    INDEXING_ALLOWED: 'Allowed',
    BLOCKED_BY_META_TAG: 'Blocked by meta noindex',
    BLOCKED_BY_HTTP_HEADER: 'Blocked by X-Robots-Tag',
    INDEXING_STATE_UNSPECIFIED: 'Unknown',
    SUCCESSFUL: 'Successful',
    SOFT_404: 'Soft 404',
    BLOCKED_ROBOTS_TXT: 'Blocked by robots.txt',
    NOT_FOUND: 'Not found (404)',
    ACCESS_DENIED: 'Unauthorized (401)',
    SERVER_ERROR: 'Server error (5xx)',
    REDIRECT_ERROR: 'Redirect error',
    ACCESS_FORBIDDEN: 'Forbidden (403)',
    BLOCKED_4XX: 'Blocked by 4xx',
    INTERNAL_CRAWL_ERROR: 'Internal crawl error',
    INVALID_URL: 'Invalid URL',
    PAGE_FETCH_STATE_UNSPECIFIED: 'Unknown',
    MOBILE: 'Googlebot smartphone',
    DESKTOP: 'Googlebot desktop',
    CRAWLING_USER_AGENT_UNSPECIFIED: 'Unknown crawler',
    WARNING: 'Warning',
    ERROR: 'Error'
  };
  if (map[key]) return map[key];
  return toTitleCase(key.replace(/_/g, ' '));
}
function inspectionBadge(value){
  return stateBadge(humanizeInspectionValue(value));
}
function renderMaybeLink(value, label=''){
  if (!value) return '—';
  try{
    const url = new URL(String(value));
    const text = label || url.href;
    return `<a href="${escapeHtml(url.href)}" target="_blank" rel="noopener">${escapeHtml(text)}</a>`;
  }catch{
    return escapeHtml(String(value));
  }
}
function renderValueList(items, emptyLabel='Nothing detected'){
  if (!Array.isArray(items) || !items.length) return `<p class="inspection-empty">${escapeHtml(emptyLabel)}</p>`;
  return `
    <ul class="inspection-list">
      ${items.map(item => `<li>${renderMaybeLink(item)}</li>`).join('')}
    </ul>
  `;
}
function renderIssueList(issues, emptyLabel='No issues detected'){
  if (!Array.isArray(issues) || !issues.length) return `<p class="inspection-empty">${escapeHtml(emptyLabel)}</p>`;
  return `
    <div class="inspection-issues">
      ${issues.map(issue => `
        <div class="inspection-subcard">
          <div class="inspection-subcard__head">
            <strong>${escapeHtml(issue.issueType ? humanizeInspectionValue(issue.issueType) : (issue.name || 'Issue'))}</strong>
            ${issue.severity ? inspectionBadge(issue.severity) : ''}
          </div>
          <p>${escapeHtml(issue.message || issue.issueMessage || 'This item needs review.')}</p>
        </div>
      `).join('')}
    </div>
  `;
}
function renderRichResultGroups(detectedItems){
  if (!Array.isArray(detectedItems) || !detectedItems.length) {
    return `<p class="inspection-empty">No rich result items detected.</p>`;
  }
  return detectedItems.map(group => {
    const items = Array.isArray(group?.items) ? group.items : [];
    return `
      <div class="inspection-subcard">
        <div class="inspection-subcard__head">
          <strong>${escapeHtml(group.richResultType || 'Rich result')}</strong>
          <span class="badge">${items.length} item${items.length === 1 ? '' : 's'}</span>
        </div>
        ${items.length ? `
          <div class="inspection-issues">
            ${items.map(item => `
              <div class="inspection-subcard inspection-subcard--nested">
                <div class="inspection-subcard__head">
                  <strong>${escapeHtml(item.name || 'Unnamed item')}</strong>
                  <span class="badge">${Array.isArray(item.issues) ? item.issues.length : 0} issue${(item.issues || []).length === 1 ? '' : 's'}</span>
                </div>
                ${renderIssueList(item.issues || [], 'This item has no rich result issues.')}
              </div>
            `).join('')}
          </div>
        ` : `<p class="inspection-empty">No individual items were listed for this rich result type.</p>`}
      </div>
    `;
  }).join('');
}
function auditStatusLabel(status){
  const map = { pass: 'Pass', warning: 'Warning', error: 'Error', info: 'Info' };
  return map[status] || 'Info';
}
function createAuditCheck(section, key, status, label, summary, value='', tips=[], details=''){
  return { section, key, status, label, summary, value, tips, details };
}
function summarizeAuditChecks(checks){
  return checks.reduce((acc, check) => {
    acc[check.status] = (acc[check.status] || 0) + 1;
    return acc;
  }, { pass: 0, warning: 0, error: 0, info: 0 });
}
function uiNode(tag, className='', text=''){
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = String(text);
  return node;
}
/* ---------- indexing ---------- */
const TONE_MARK = { good:'✓', warn:'!', bad:'×', idle:'–' };
function inspectionTone(value){
  const key = String(value || '').toUpperCase();
  if (!key || /UNSPECIFIED/.test(key)) return 'idle';
  if (/^(PASS|SUCCESSFUL|ALLOWED|INDEXING_ALLOWED)$/.test(key)) return 'good';
  if (/^(NEUTRAL|PARTIAL|WARNING)$/.test(key)) return 'warn';
  return 'bad';
}
function renderIndexing(data){
  const inspection = data?.inspectionResult || data;
  if (!inspection) return clearResult('No data returned.', 'indexResult');
  const idx = inspection.indexStatusResult || {};
  const rich = inspection.richResultsResult || {};
  const mobile = inspection.mobileUsabilityResult || null;
  const live = data?.livePage || null;
  const sitemaps = Array.isArray(idx.sitemap) ? idx.sitemap : [];
  const referring = Array.isArray(idx.referringUrls) ? idx.referringUrls : [];
  const groups = Array.isArray(rich.detectedItems) ? rich.detectedItems : [];
  const items = groups.reduce((sum, group) => sum + (group?.items || []).length, 0);
  const human = value => humanizeInspectionValue(value || 'UNSPECIFIED').replace(/^Unspecified$/i, 'Unknown');
  const verdict = inspectionTone(idx.verdict);
  const fetched = inspectionTone(idx.pageFetchState);
  const crawled = idx.lastCrawlTime ? 'good' : 'idle';
  const allowed = [idx.robotsTxtState, idx.indexingState].map(inspectionTone);
  const allow = allowed.includes('bad') ? 'bad' : allowed.includes('good') ? 'good' : 'idle';
  const canonicalDiffers = !!(idx.userCanonical && idx.googleCanonical && idx.userCanonical !== idx.googleCanonical);
  const headline = verdict === 'good' ? 'This page is on Google.'
    : verdict === 'warn' ? 'This page is not indexed.' : verdict === 'bad' ? 'This page has a problem that keeps it off Google.' : 'Google returned no verdict for this page.';
  const step = (tone, title, detail) => `<li class="is-${tone}"><i aria-hidden="true">${TONE_MARK[tone]}</i><b>${escapeHtml(title)}</b><span>${escapeHtml(detail)}</span></li>`;
  const found = sitemaps.length + referring.length;
  const fact = (label, html) => `<div><dt>${escapeHtml(label)}</dt><dd>${html}</dd></div>`;
  const fold = (title, badgeText, body, open=false) => `<details class="rk-card rk-fold" ${open ? 'open' : ''}><summary><h4>${escapeHtml(title)}</h4><span>${escapeHtml(badgeText)}</span></summary><div>${body}</div></details>`;
  renderHtml('indexResult', `<div class="rk">
    <div class="rk-head">
      <p class="rk-insight is-${verdict === 'warn' ? 'neutral' : verdict}">${escapeHtml(headline)}</p>
      <p class="rk-context">${escapeHtml(idx.coverageState || 'Coverage state not returned')}${inspection.inspectionResultLink ? ` · <a class="rk-link" href="${escapeHtml(inspection.inspectionResultLink)}" target="_blank" rel="noopener">Open in Search Console ↗</a>` : ''}</p>
    </div>
    <ol class="rk-steps" aria-label="From discovery to search results">
      ${step(found ? 'good' : 'idle', 'Found', found ? `${sitemaps.length} sitemap${sitemaps.length === 1 ? '' : 's'}, ${referring.length} linking page${referring.length === 1 ? '' : 's'}` : 'No known source')}
      ${step(allow, 'Allowed', allow === 'bad' ? (inspectionTone(idx.robotsTxtState) === 'bad' ? 'Blocked by robots.txt' : human(idx.indexingState)) : allow === 'good' ? 'Crawling and indexing' : 'Unknown')}
      ${step(fetched === 'idle' ? crawled : fetched, 'Crawled', idx.lastCrawlTime ? new Date(idx.lastCrawlTime).toLocaleDateString(undefined, { day:'numeric', month:'short', year:'numeric' }) : human(idx.pageFetchState))}
      ${step(verdict, 'Indexed', verdict === 'good' ? 'Yes' : verdict === 'idle' ? 'Unknown' : 'No')}
      ${step(items ? inspectionTone(rich.verdict) : 'idle', 'Rich results', items ? `${items} item${items === 1 ? '' : 's'}` : 'None found')}
    </ol>
    <section class="rk-card">
      <div class="rk-card__head"><h4>Which URL Google shows</h4></div>
      ${canonicalDiffers ? '<p class="rk-callout is-warn">Google chose a different canonical URL from the one this page declares.</p>' : ''}
      <dl class="rk-facts">
        ${fact('Declared by the page', idx.userCanonical ? renderMaybeLink(idx.userCanonical) : 'None')}
        ${fact('Chosen by Google', idx.googleCanonical ? renderMaybeLink(idx.googleCanonical) : 'Not returned')}
        ${fact('Crawled as', escapeHtml(human(idx.crawledAs)))}
        ${fact('Page fetch', escapeHtml(human(idx.pageFetchState)))}
      </dl>
    </section>
    ${fold('How Google found it', `${found} source${found === 1 ? '' : 's'}`, `<h5>Sitemaps</h5>${renderValueList(sitemaps, 'No sitemaps found.')}<h5>Linking pages</h5>${renderValueList(referring, 'No linking pages returned.')}`)}
    ${groups.length ? fold('Rich results', human(rich.verdict), renderRichResultGroups(groups), inspectionTone(rich.verdict) === 'bad') : ''}
    ${mobile ? fold('Mobile usability', human(mobile.verdict), renderIssueList(Array.isArray(mobile.issues) ? mobile.issues : [], 'No mobile issues were returned.')) : ''}
    ${live ? fold('The live page now', live.protocol === 'https:' ? 'HTTPS' : 'Not HTTPS', `<dl class="rk-facts">
      ${fact('Meta robots', escapeHtml(live.robotsMeta || 'None'))}
      ${fact('Canonical tag', live.canonical ? renderMaybeLink(live.canonical) : 'None')}
      ${fact('Canonical on another domain', live.canonicalCrossDomain ? 'Yes' : 'No')}
      ${fact('Language', escapeHtml(live.language || 'Missing'))}</dl>`, /noindex/i.test(live.robotsMeta || '')) : ''}
  </div>`);
}


function gscHasRows(report){
  return !!(report && Array.isArray(report.rows) && report.rows.length);
}
function gscSummaryRow(report){
  return (gscHasRows(report) ? report.rows[0] : null) || { clicks:0, impressions:0, ctr:0, position:0 };
}
function gscBreakdownLabel(dimension){
  return dimension === 'page' ? 'Page' : 'Query';
}
function buildOnPageChecks(d){
  const checks = [];
  const add = (section, key, status, label, summary, value='', tips=[], details='') => {
    checks.push(createAuditCheck(section, key, status, label, summary, value, tips, details));
  };

  const title = (d.title || '').trim();
  const titleLength = title.length;
  if (!titleLength) add('URL & snippet', 'title', 'error', 'Title tag', 'The page is missing a title tag.', '', ['Add a unique title tag that targets the primary topic of the page.']);
  else if (titleLength < 15 || titleLength > 65) add('URL & snippet', 'title', 'warning', 'Title tag', `Title length is ${titleLength} characters.`, title, ['Keep titles descriptive and usually within 15-65 characters to avoid truncation or weak relevance.']);
  else add('URL & snippet', 'title', 'pass', 'Title tag', `Title length looks healthy at ${titleLength} characters.`, title);

  const metaDesc = (d.metaDesc || '').trim();
  const metaLength = metaDesc.length;
  if (!metaLength) add('URL & snippet', 'meta-description', 'error', 'Meta description', 'No meta description was found.', '', ['Add a compelling meta description so search snippets have stronger copy to pull from.']);
  else if (metaLength < 70 || metaLength > 160) add('URL & snippet', 'meta-description', 'warning', 'Meta description', `Meta description length is ${metaLength} characters.`, metaDesc, ['Aim for concise descriptions that usually land between 70 and 160 characters.']);
  else add('URL & snippet', 'meta-description', 'pass', 'Meta description', `Meta description length looks solid at ${metaLength} characters.`, metaDesc);

  const urlLength = String(d.url || '').length;
  add('URL & snippet', 'url-length', urlLength > 115 ? 'warning' : 'pass', 'URL length', `The inspected URL is ${urlLength} characters long.`, d.url || '', urlLength > 115 ? ['Shorter URLs are often easier to crawl, share, and read in SERPs.'] : []);

  add('Indexability', 'protocol', d.protocol === 'https:' ? 'pass' : 'error', 'HTTPS', d.protocol === 'https:' ? 'The page is served over HTTPS.' : 'The page is not served over HTTPS.', (d.protocol || '').replace(':', '').toUpperCase(), d.protocol === 'https:' ? [] : ['Serve the page over HTTPS so users and crawlers receive the secure canonical version.']);

  if (d.robotsTxt?.checked) {
    add(
      'Indexability',
      'robots-txt',
      d.robotsTxt.ok ? 'pass' : 'warning',
      'Robots.txt',
      d.robotsTxt.ok ? 'Robots.txt responded successfully.' : 'Robots.txt could not be confirmed from the active page context.',
      d.robotsTxt.url || '',
      d.robotsTxt.ok ? [] : ['Verify that robots.txt is reachable and not blocked by security tooling.'],
      d.robotsTxt.ok ? [`HTTP ${d.robotsTxt.status || 200}`] : [d.robotsTxt.error || `HTTP ${d.robotsTxt.status || 'unknown'}`]
    );
  }

  add(
    'Indexability',
    'sitemap',
    d.sitemap?.found ? 'pass' : 'warning',
    'XML sitemap',
    d.sitemap?.found ? 'At least one sitemap URL was discovered for this origin.' : 'No sitemap reference was confirmed from robots.txt or /sitemap.xml.',
    (d.sitemap?.entries || []).join(', '),
    d.sitemap?.found ? [] : ['Reference your XML sitemap in robots.txt and make sure /sitemap.xml or the preferred sitemap index is reachable.'],
    d.sitemap?.entries?.length ? d.sitemap.entries : (d.sitemap?.probeUrl ? [d.sitemap.probeUrl] : [])
  );

  const robotsMeta = String(d.robotsMeta || '').trim().toLowerCase();
  if (!robotsMeta) add('Canonicals & robots', 'robots-meta', 'pass', 'Robots meta', 'No blocking robots meta tag was found.', 'None');
  else if (robotsMeta.includes('noindex')) add('Canonicals & robots', 'robots-meta', 'error', 'Robots meta', 'A noindex directive is present in the robots meta tag.', robotsMeta, ['Remove the noindex directive if this page should be indexable.']);
  else add('Canonicals & robots', 'robots-meta', 'pass', 'Robots meta', 'Robots meta exists and does not contain noindex.', robotsMeta);

  if (!d.canonical) add('Canonicals & robots', 'canonical', 'warning', 'Canonical tag', 'No canonical tag was found on the page.', '', ['Add a self-referencing canonical when the URL should rank on its own.']);
  else if (d.canonicalCrossDomain) add('Canonicals & robots', 'canonical', 'warning', 'Canonical tag', 'The canonical points to a different hostname.', d.canonical, ['Confirm this cross-domain canonical is intentional and not consolidating the page away accidentally.']);
  else add('Canonicals & robots', 'canonical', 'pass', 'Canonical tag', 'A canonical tag was found on the same hostname.', d.canonical);

  const h1Count = Number(d.h1Count || 0);
  if (h1Count === 1) add('Headings & content', 'h1-count', 'pass', 'H1 usage', 'Exactly one H1 was found.', `${h1Count}`, [], d.h1Texts?.slice(0, 3) || []);
  else if (h1Count === 0) add('Headings & content', 'h1-count', 'error', 'H1 usage', 'No H1 heading was found.', '0', ['Add one clear H1 that matches the page topic.']);
  else add('Headings & content', 'h1-count', 'warning', 'H1 usage', `${h1Count} H1 headings were found.`, `${h1Count}`, ['Use one primary H1 unless the page has a deliberate component-driven structure.'], d.h1Texts?.slice(0, 4) || []);

  const headingCounts = d.headingCounts || {};
  const headingSummary = ['H1','H2','H3','H4','H5','H6'].map(level => `${level}: ${headingCounts[level] || 0}`).join(', ');
  add(
    'Headings & content',
    'heading-structure',
    Number(d.headingSkips || 0) > 0 ? 'warning' : 'pass',
    'Heading structure',
    Number(d.headingSkips || 0) > 0 ? 'Heading levels appear to skip in one or more places.' : 'Heading levels are sequential based on the visible outline.',
    headingSummary,
    Number(d.headingSkips || 0) > 0 ? ['Keep heading levels nested logically so screen readers and crawlers see a clean outline.'] : [],
    Array.isArray(d.headingSequence) ? d.headingSequence.slice(0, 8) : []
  );

  if (Number(d.wordCount || 0) < 150) add('Headings & content', 'word-count', Number(d.wordCount || 0) < 60 ? 'error' : 'warning', 'Content depth', `Approximate body copy count is ${Number(d.wordCount || 0).toLocaleString()} words.`, `${Number(d.wordCount || 0).toLocaleString()} words`, ['Thin pages often need more unique supporting copy unless the page purpose is intentionally minimal.']);
  else add('Headings & content', 'word-count', 'pass', 'Content depth', `Approximate body copy count is ${Number(d.wordCount || 0).toLocaleString()} words.`, `${Number(d.wordCount || 0).toLocaleString()} words`);

  const altMissing = Number(d.imgMissingAlt || 0);
  const imgCount = Number(d.imgCount || 0);
  if (!imgCount) add('Images', 'image-count', 'info', 'Images', 'No images were detected on the page.', '0 images');
  else {
    const missingRatio = imgCount ? altMissing / imgCount : 0;
    const status = altMissing === 0 ? 'pass' : missingRatio > 0.2 ? 'error' : 'warning';
    add('Images', 'alt-text', status, 'Image alt coverage', `${altMissing} of ${imgCount} images are missing alt text.`, `${imgCount - altMissing}/${imgCount} with alt`, altMissing ? ['Add concise descriptive alt text for informative images and empty alt text for decorative images.'] : []);
  }

  add('Links', 'link-balance', Number(d.internalLinks || 0) > 0 ? 'pass' : 'warning', 'Internal links', `Found ${Number(d.internalLinks || 0).toLocaleString()} internal links and ${Number(d.externalLinks || 0).toLocaleString()} external links.`, `${Number(d.internalLinks || 0)} internal / ${Number(d.externalLinks || 0)} external`, Number(d.internalLinks || 0) > 0 ? [] : ['Add relevant internal links so crawlers and users can move through related content.']);
  add('Links', 'nofollow-links', 'info', 'Nofollow links', `Found ${Number(d.nofollowLinks || 0).toLocaleString()} nofollow links on the page.`, `${Number(d.nofollowLinks || 0)}`);
  if (Number(d.weakAnchorCount || 0) > 0 || Number(d.emptyAnchorCount || 0) > 0) {
    add('Links', 'anchor-quality', 'warning', 'Anchor text quality', 'Some anchors are empty or use generic text.', `${Number(d.weakAnchorCount || 0)} generic / ${Number(d.emptyAnchorCount || 0)} empty`, ['Replace weak anchors like "click here" or empty links with descriptive anchor text.'], (d.weakAnchorSamples || []).slice(0, 4));
  } else {
    add('Links', 'anchor-quality', 'pass', 'Anchor text quality', 'No empty or weak anchor text samples were detected.', 'Looks healthy');
  }

  add('Structured data & social meta', 'structured-data', (d.ldTypes || []).length ? 'pass' : 'info', 'Structured data', (d.ldTypes || []).length ? 'Structured data types were detected in JSON-LD.' : 'No JSON-LD structured data types were detected.', (d.ldTypes || []).join(', ') || 'None');
  add('Structured data & social meta', 'open-graph', d.openGraph?.title && d.openGraph?.description && d.openGraph?.image ? 'pass' : 'warning', 'Open Graph', d.openGraph?.title && d.openGraph?.description && d.openGraph?.image ? 'Core Open Graph tags are present.' : 'Open Graph coverage is incomplete.', [d.openGraph?.type || '', d.openGraph?.title || '', d.openGraph?.image || ''].filter(Boolean).join(' | '), d.openGraph?.title && d.openGraph?.description && d.openGraph?.image ? [] : ['Add og:title, og:description, and og:image so link previews stay consistent.']);
  add('Structured data & social meta', 'twitter-card', d.twitterCard?.card ? 'pass' : 'warning', 'Twitter card', d.twitterCard?.card ? 'A Twitter card declaration was found.' : 'No Twitter card declaration was found.', d.twitterCard?.card || 'None', d.twitterCard?.card ? [] : ['Add twitter:card and supporting tags if social previews on X/Twitter matter for this page.']);

  add('Mobile & compliance', 'viewport', d.viewport ? 'pass' : 'error', 'Viewport meta', d.viewport ? 'Viewport meta tag is present.' : 'Viewport meta tag is missing.', d.viewport || 'Missing', d.viewport ? [] : ['Add a responsive viewport meta tag so mobile browsers render the page correctly.']);
  add('Mobile & compliance', 'language', d.language ? 'pass' : 'warning', 'Language declaration', d.language ? 'The html lang attribute is present.' : 'No html lang attribute was found.', d.language || 'Missing', d.language ? [] : ['Add a lang attribute on the html element to help search engines and assistive tech.']);
  add('Mobile & compliance', 'charset', d.charset ? 'pass' : 'warning', 'Charset', d.charset ? 'A character encoding declaration was found.' : 'No character encoding declaration was found.', d.charset || 'Missing', d.charset ? [] : ['Declare a charset such as UTF-8 to avoid rendering ambiguity.']);
  add('Mobile & compliance', 'doctype', d.doctype && /html/i.test(d.doctype) ? 'pass' : 'warning', 'Doctype', d.doctype ? 'A doctype declaration is present.' : 'No doctype declaration was found.', d.doctype || 'Missing');
  add('Mobile & compliance', 'iframes', Number(d.iframeCount || 0) > 3 ? 'warning' : 'info', 'Iframes', `Found ${Number(d.iframeCount || 0).toLocaleString()} iframe${Number(d.iframeCount || 0) === 1 ? '' : 's'} on the page.`, `${Number(d.iframeCount || 0)}`, Number(d.iframeCount || 0) > 3 ? ['Review iframes carefully because heavy embed usage can affect rendering, crawl clarity, and performance.'] : []);

  return checks;
}
const ONPAGE = { checks:[], show:'' };
const AUDIT_PARTS = [
  { key:'error', label:'Errors', colour:'#dc3c3d', mark:'×' },
  { key:'warning', label:'Warnings', colour:'#fbb315', ink:'#2b1d00', mark:'!' },
  { key:'info', label:'Notes', colour:'#7d8f85', mark:'i' },
  { key:'pass', label:'Passed', colour:'#1fae5c', mark:'✓' }
];
function renderOnPage(d){
  ONPAGE.checks = buildOnPageChecks(d);
  ONPAGE.show = '';
  ONPAGE.url = d.url || '';
  const host = $('onPageResult');
  if (!host) return;
  host.innerHTML = '<div id="onPageSummary"></div><div id="onPageChecks" class="rk"></div>';
  drawOnPage();
  animateIn(host);
}
function drawOnPage(){
  const checks = ONPAGE.checks;
  const totals = summarizeAuditChecks(checks);
  const judged = totals.pass + totals.warning + totals.error;
  let place = 'Active page';
  try{ const url = new URL(ONPAGE.url); place = `${url.host.replace(/^www\./, '')}${url.pathname}`; }catch{}
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  KIT.render($('onPageSummary'), {
    id:'onpage', context:`${place} · ${plural(checks.length, 'check')}`,
    insight: totals.error ? { tone:'bad', text:`${plural(totals.error, 'error')} to fix first${totals.warning ? `, then ${plural(totals.warning, 'warning')}` : ''}.` }
      : totals.warning ? { tone:'neutral', text:`No errors. ${plural(totals.warning, 'warning')} could be improved.` }
        : { tone:'good', text:'Every check passed.' },
    split: {
      title: `${judged ? Math.round(totals.pass / judged * 100) : 0}% of checks passed`, note:'Select a group to see only those checks.', facet:ONPAGE.show,
      pick: key => { ONPAGE.show = ONPAGE.show === key ? '' : key; drawOnPage(); },
      parts: AUDIT_PARTS.map(part => ({ key:part.key, label:part.label, colour:part.colour, ink:part.ink, value:totals[part.key] || 0 }))
    }
  });
  const rank = Object.fromEntries(AUDIT_PARTS.map((part, index) => [part.key, index]));
  const sections = new Map();
  checks.filter(check => !ONPAGE.show || check.status === ONPAGE.show).forEach(check => {
    if (!sections.has(check.section)) sections.set(check.section, []);
    sections.get(check.section).push(check);
  });
  // Sections with the worst findings come first, and so do checks inside them.
  const worst = list => Math.min(...list.map(check => rank[check.status] ?? 3));
  $('onPageChecks').replaceChildren(...Array.from(sections).sort((a, b) => worst(a[1]) - worst(b[1])).map(([title, list]) => {
    const card = uiNode('section', 'rk-card');
    const head = uiNode('div', 'rk-card__head');
    head.append(uiNode('h4', '', title), uiNode('span', 'rk-note', plural(list.length, 'check')));
    card.append(head, ...list.slice().sort((a, b) => (rank[a.status] ?? 3) - (rank[b.status] ?? 3)).map(auditRow));
    return card;
  }));
}
function auditRow(check){
  const part = AUDIT_PARTS.find(item => item.key === check.status) || AUDIT_PARTS[2];
  const details = (Array.isArray(check.details) ? check.details : [check.details]).filter(Boolean);
  const tips = (check.tips || []).filter(Boolean);
  const more = !!(check.value || details.length || tips.length);
  const row = uiNode(more ? 'details' : 'div', `rk-check is-${part.key}`);
  const head = uiNode(more ? 'summary' : 'div', 'rk-check__head');
  const mark = uiNode('i', '', part.mark);
  mark.setAttribute('aria-hidden', 'true');
  const copy = uiNode('span', 'rk-check__copy');
  copy.append(uiNode('b', '', check.label), uiNode('span', '', check.summary));
  head.append(mark, copy, uiNode('span', 'rk-sr', auditStatusLabel(check.status)));
  row.append(head);
  if (!more) return row;
  const body = uiNode('div', 'rk-check__body');
  if (check.value) body.append(uiNode('p', 'rk-check__value', check.value));
  const list = (title, entries) => {
    if (!entries.length) return;
    const ul = uiNode('ul');
    entries.forEach(entry => ul.append(uiNode('li', '', entry)));
    body.append(uiNode('h5', '', title), ul);
  };
  list('Found', details);
  list('What to do', tips);
  row.append(body);
  return row;
}


function formatStructuredDate(value){
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return escapeHtml(String(value));
  return escapeHtml(date.toLocaleDateString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  }));
}
function safeStructuredUrl(url){
  if (!url) return '';
  try{
    const parsed = new URL(String(url));
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : '';
  }catch{
    return '';
  }
}
function extractStringList(value, limit=4){
  const list = [];
  const push = (item)=>{
    if (item == null) return;
    if (typeof item === 'string'){
      const trimmed = item.trim();
      if (trimmed) list.push(trimmed);
      return;
    }
    if (Array.isArray(item)) return item.forEach(push);
    if (typeof item === 'object'){
      if (typeof item.name === 'string' && item.name.trim()) list.push(item.name.trim());
      else if (typeof item['@id'] === 'string' && item['@id'].trim()) list.push(item['@id'].trim());
    }
  };
  push(value);
  return Array.from(new Set(list)).slice(0, limit);
}
function pickStructuredTitle(item){
  return item?.name || item?.headline || (item?.questionCount ? `${item.questionCount} questions` : '') || item?.path || item?.typeLabel || 'Structured data item';
}
function formatMaybeLink(value){
  const safe = safeStructuredUrl(value);
  if (!safe) return escapeHtml(value || '—');
  return `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener">${escapeHtml(safe)}</a>`;
}
function structuredField(label, value, { trustedHtml=false } = {}){
  if (value == null || value === '' || (Array.isArray(value) && !value.length)) return '';
  const isLinkList = Array.isArray(value) && value.some(v => safeStructuredUrl(v));
  const rendered = Array.isArray(value)
    ? value.map(v => {
        const safe = safeStructuredUrl(v);
        return `<span class="chip">${safe ? `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener">${escapeHtml(v)}</a>` : escapeHtml(String(v))}</span>`;
      }).join(' ')
    : (trustedHtml ? String(value) : escapeHtml(String(value)));
  return `<div class="sd-detail${isLinkList ? ' sd-detail--links' : ''}"><span>${escapeHtml(label)}</span><strong>${rendered}</strong></div>`;
}
function renderStructuredPreview(item){
  const types = item.types || [];
  const typeSet = new Set(types.map(v => String(v || '').toLowerCase()));
  const imageUrl = safeStructuredUrl(item.image);
  if (typeSet.has('product')){
    const price = item.price ? `${escapeHtml(item.price)}${item.priceCurrency ? ` ${escapeHtml(item.priceCurrency)}` : ''}` : '';
    return `
      <div class="sd-preview sd-preview--product">
        ${imageUrl ? `<img src="${escapeHtml(imageUrl)}" alt="" class="sd-preview__image" />` : `<div class="sd-preview__image sd-preview__image--placeholder">Product</div>`}
        <div class="sd-preview__body">
          <div class="sd-preview__eyebrow">Product</div>
          <h5>${escapeHtml(item.name || 'Untitled product')}</h5>
          ${item.brand ? `<p>${escapeHtml(item.brand)}</p>` : ''}
          <div class="sd-preview__meta">
            ${price ? `<span class="chip chip--accent">${price}</span>` : ''}
            ${item.availability ? `<span class="chip">${escapeHtml(item.availability)}</span>` : ''}
            ${item.ratingValue ? `<span class="chip">★ ${escapeHtml(item.ratingValue)}${item.reviewCount ? ` (${escapeHtml(String(item.reviewCount))})` : ''}</span>` : ''}
          </div>
        </div>
      </div>
    `;
  }
  if (typeSet.has('article') || typeSet.has('blogposting') || typeSet.has('newsarticle')){
    return `
      <div class="sd-preview sd-preview--article">
        ${imageUrl ? `<img src="${escapeHtml(imageUrl)}" alt="" class="sd-preview__image" />` : `<div class="sd-preview__image sd-preview__image--placeholder">Article</div>`}
        <div class="sd-preview__body">
          <div class="sd-preview__eyebrow">Article</div>
          <h5>${escapeHtml(item.headline || item.name || 'Untitled article')}</h5>
          <div class="sd-preview__meta">
            ${item.author ? `<span class="chip">${escapeHtml(item.author)}</span>` : ''}
            ${item.datePublished ? `<span class="chip">${formatStructuredDate(item.datePublished)}</span>` : ''}
          </div>
          ${item.description ? `<p>${escapeHtml(item.description)}</p>` : ''}
        </div>
      </div>
    `;
  }
  if (typeSet.has('faqpage')){
    const questions = (item.questions || []).slice(0, 4);
    return `
      <div class="sd-preview sd-preview--list">
        <div class="sd-preview__eyebrow">FAQ</div>
        <h5>${escapeHtml(item.name || 'FAQPage')}</h5>
        <ul class="sd-list">
          ${questions.length ? questions.map(q => `<li>${escapeHtml(q)}</li>`).join('') : '<li>Questions detected, but no readable labels were extracted.</li>'}
        </ul>
      </div>
    `;
  }
  if (typeSet.has('breadcrumblist')){
    return `
      <div class="sd-preview sd-preview--list">
        <div class="sd-preview__eyebrow">Breadcrumbs</div>
        <h5>${escapeHtml(item.name || 'Breadcrumb trail')}</h5>
        <p>${escapeHtml(item.path || 'Breadcrumb items detected')}</p>
      </div>
    `;
  }
  if (typeSet.has('organization') || typeSet.has('localbusiness') || typeSet.has('person')){
    const hostname = (()=>{ try { return item.url ? new URL(item.url).hostname.replace(/^www\./,'') : ''; } catch { return ''; } })();
    return `
      <div class="sd-preview sd-preview--person">
        ${imageUrl ? `<img src="${escapeHtml(imageUrl)}" alt="" class="sd-preview__avatar" />` : `<div class="sd-preview__avatar sd-preview__avatar--placeholder">${escapeHtml((item.name || 'S').slice(0,1).toUpperCase())}</div>`}
        <div class="sd-preview__body">
          <div class="sd-preview__eyebrow">${escapeHtml(item.typeLabel || 'Entity')}</div>
          <h5>${escapeHtml(item.name || 'Untitled entity')}</h5>
          ${item.description ? `<p>${escapeHtml(item.description)}</p>` : ''}
          <div class="sd-preview__meta">
            ${hostname ? `<span class="chip">${escapeHtml(hostname)}</span>` : ''}
            ${item.telephone ? `<span class="chip">${escapeHtml(item.telephone)}</span>` : ''}
          </div>
        </div>
      </div>
    `;
  }
  if (typeSet.has('event')){
    return `
      <div class="sd-preview sd-preview--list">
        <div class="sd-preview__eyebrow">Event</div>
        <h5>${escapeHtml(item.name || 'Untitled event')}</h5>
        <div class="sd-preview__meta">
          ${item.startDate ? `<span class="chip">${formatStructuredDate(item.startDate)}</span>` : ''}
          ${item.location ? `<span class="chip">${escapeHtml(item.location)}</span>` : ''}
        </div>
      </div>
    `;
  }
  if (typeSet.has('videoobject')){
    return `
      <div class="sd-preview sd-preview--article">
        ${imageUrl ? `<img src="${escapeHtml(imageUrl)}" alt="" class="sd-preview__image" />` : `<div class="sd-preview__image sd-preview__image--placeholder">Video</div>`}
        <div class="sd-preview__body">
          <div class="sd-preview__eyebrow">Video</div>
          <h5>${escapeHtml(item.name || 'Untitled video')}</h5>
          <div class="sd-preview__meta">
            ${item.uploadDate ? `<span class="chip">${formatStructuredDate(item.uploadDate)}</span>` : ''}
            ${item.duration ? `<span class="chip">${escapeHtml(item.duration)}</span>` : ''}
          </div>
        </div>
      </div>
    `;
  }
  return `
    <div class="sd-preview sd-preview--generic">
      <div class="sd-preview__eyebrow">${escapeHtml(item.typeLabel || 'Structured data')}</div>
      <h5>${escapeHtml(pickStructuredTitle(item))}</h5>
      ${item.description ? `<p>${escapeHtml(item.description)}</p>` : '<p>Parsed from markup.</p>'}
    </div>
  `;
}
function renderStructuredItemCard(item){
  const title = String(pickStructuredTitle(item));
  const types = (item.types || []).slice(0, 4);
  const summary = item.summary && item.summary !== title && item.summary !== item.description ? item.summary : '';
  // A preview without a picture, questions or a path would only repeat the fields.
  const preview = item.image || item.path || (item.questions || []).length ? renderStructuredPreview(item) : '';
  const fieldRows = [
    structuredField('Name', item.name && item.name !== title ? item.name : ''),
    structuredField('Headline', item.headline && item.headline !== title ? item.headline : ''),
    structuredField('Description', item.description || ''),
    structuredField('URL', item.url ? formatMaybeLink(item.url) : '', { trustedHtml:true }),
    structuredField('Author', item.author || ''),
    structuredField('Brand', item.brand || ''),
    structuredField('Price', item.price ? `${item.price}${item.priceCurrency ? ` ${item.priceCurrency}` : ''}` : ''),
    structuredField('Availability', item.availability || ''),
    structuredField('Rating', item.ratingValue ? `${item.ratingValue}${item.reviewCount ? ` (${item.reviewCount} reviews)` : ''}` : ''),
    structuredField('Date published', item.datePublished ? formatStructuredDate(item.datePublished) : '', { trustedHtml:true }),
    structuredField('Start date', item.startDate ? formatStructuredDate(item.startDate) : '', { trustedHtml:true }),
    structuredField('Location', item.location || ''),
    structuredField('Breadcrumb path', item.path || ''),
    structuredField('Questions', (item.questions || []).length ? item.questions.map(v => String(v)) : []),
    structuredField('SameAs', (item.sameAs || []).slice(0, 4).map(v => safeStructuredUrl(v) || v)),
  ].filter(Boolean).join('');
  return `
    <article class="card sd-card">
      <div class="sd-card__head">
        <div>
          <h4>${escapeHtml(title)}</h4>
          <p>${escapeHtml([item.sourceLabel || item.source || 'Structured data', summary].filter(Boolean).join(' · '))}</p>
        </div>
        <div class="sd-badges">${(types.length ? types : [item.typeLabel || 'Item']).map(type => `<span class="badge badge--type">${escapeHtml(type)}</span>`).join('')}</div>
      </div>
      ${preview}
      ${fieldRows ? `<div class="sd-detail-grid">${fieldRows}</div>` : ''}
    </article>
  `;
}
function renderStructuredData(data){
  const items = Array.isArray(data?.items) ? data.items : [];
  const counts = data?.counts || {};
  let place = 'Active page';
  try{ const url = new URL(data?.url); place = `${url.host.replace(/^www\./, '')}${url.pathname}`; }catch{}
  const formats = [['jsonld', 'JSON-LD'], ['microdata', 'Microdata'], ['rdfa', 'RDFa']].filter(([key]) => Number(counts[key]));
  const types = new Map();
  items.forEach(item => (item.types?.length ? item.types : ['Thing']).forEach(type => types.set(type, (types.get(type) || 0) + 1)));
  const chosen = { type:'' };
  const cards = () => items.filter(item => !chosen.type || (item.types?.length ? item.types : ['Thing']).includes(chosen.type)).map(renderStructuredItemCard).join('');
  renderHtml('structuredDataResult', `<div class="rk">
    <div class="rk-head">
      <p class="rk-insight is-${items.length ? 'neutral' : 'warn'}">${items.length
        ? `${items.length} item${items.length === 1 ? '' : 's'} of ${types.size} type${types.size === 1 ? '' : 's'} found on this page.`
        : 'This page has no structured data.'}</p>
      <p class="rk-context">${escapeHtml([place, ...formats.map(([key, label]) => `${label} ${counts[key]}`)].join(' · '))}</p>
    </div>
    ${data?.errors?.length ? `<p class="rk-callout is-warn">${data.errors.length} block${data.errors.length === 1 ? '' : 's'} could not be read. Check the markup in the validator.</p>` : ''}
    ${types.size > 1 ? `<div class="rk-chips" role="group" aria-label="Show type"><button type="button" data-sd-type="" class="is-on" aria-pressed="true">All <small>${items.length}</small></button>${Array.from(types).sort((a, b) => b[1] - a[1]).map(([type, n]) => `<button type="button" data-sd-type="${escapeHtml(type)}" aria-pressed="false">${escapeHtml(type)} <small>${n}</small></button>`).join('')}</div>` : ''}
    <div id="structuredItems" class="rk-items">${items.length ? cards() : '<div class="rk-card rk-empty"><b>Nothing to preview</b>No JSON-LD, Microdata or RDFa was found. Adding schema can make a page eligible for rich results.</div>'}</div>
  </div>`);
  $('structuredDataResult').querySelector('.rk-chips')?.addEventListener('click', event => {
    const button = event.target.closest('[data-sd-type]');
    if (!button) return;
    chosen.type = button.dataset.sdType;
    button.parentElement.querySelectorAll('button').forEach(item => { const on = item === button; item.classList.toggle('is-on', on); item.setAttribute('aria-pressed', String(on)); });
    $('structuredItems').innerHTML = cards();
  });
}
function openSchemaValidator(url){
  const safe = normalizeUrl(url || '');
  if (!safe) return clearResult('Open a public page.', 'structuredDataResult');
  chrome.tabs.create({ url: `https://validator.schema.org/#url=${encodeURIComponent(safe)}` });
}
function openRichResultsTest(url){
  const safe = normalizeUrl(url || '');
  if (!safe) return clearResult('Open a public page.', 'structuredDataResult');
  chrome.tabs.create({ url: `https://search.google.com/test/rich-results?url=${encodeURIComponent(safe)}` });
}
function extractStructuredDataFromPage(){
  const MAX_ITEMS = 60;
  const result = {
    url: location.href,
    title: document.title || '',
    items: [],
    errors: [],
    counts: { jsonld: 0, microdata: 0, rdfa: 0 }
  };
  const seen = new Set();
  const toText = (value) => {
    if (value == null) return '';
    if (typeof value === 'string') return value.trim();
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (Array.isArray(value)) {
      const out = value.map(toText).filter(Boolean);
      return out[0] || '';
    }
    if (typeof value === 'object') {
      return String(
        value.name ||
        value.headline ||
        value.text ||
        value.description ||
        value.url ||
        value['@id'] ||
        ''
      ).trim();
    }
    return '';
  };
  const uniqueList = (values, limit=6) => {
    const out = [];
    const add = (value) => {
      if (value == null) return;
      if (Array.isArray(value)) return value.forEach(add);
      const text = toText(value);
      if (!text || out.includes(text)) return;
      out.push(text);
    };
    add(values);
    return out.slice(0, limit);
  };
  const cleanType = (value) => String(value || '').split('/').filter(Boolean).pop() || 'Thing';
  const cleanAvailability = (value) => String(value || '').split('/').filter(Boolean).pop() || String(value || '');
  const getImage = (value) => {
    if (!value) return '';
    if (typeof value === 'string') return value.trim();
    if (Array.isArray(value)) return getImage(value[0]);
    if (typeof value === 'object') {
      return String(value.url || value.contentUrl || value.thumbnailUrl || '').trim();
    }
    return '';
  };
  const getOffer = (value) => {
    if (!value) return null;
    if (Array.isArray(value)) return getOffer(value[0]);
    if (typeof value !== 'object') return null;
    return value;
  };
  const getAddress = (value) => {
    if (!value || typeof value !== 'object') return '';
    return [value.streetAddress, value.addressLocality, value.addressRegion, value.postalCode, value.addressCountry]
      .map(toText)
      .filter(Boolean)
      .join(', ');
  };
  const pushItem = (source, raw, summary) => {
    if (!raw || typeof raw !== 'object') return;
    const types = uniqueList(raw['@type'] || raw.type || summary.types || [], 6).map(cleanType);
    const key = JSON.stringify([source, raw['@id'] || summary.url || summary.name || summary.headline || '', types.join('|')]);
    if (seen.has(key) || result.items.length >= MAX_ITEMS) return;
    seen.add(key);
    const typeLabel = types.join(' · ') || 'Thing';
    result.items.push({
      source,
      sourceLabel: source === 'jsonld' ? 'JSON-LD' : source === 'microdata' ? 'Microdata' : 'RDFa',
      typeLabel,
      types,
      ...summary
    });
    result.counts[source] = Number(result.counts[source] || 0) + 1;
  };
  const summarizeNode = (node) => {
    if (!node || typeof node !== 'object') return null;
    const offer = getOffer(node.offers);
    const aggregateRating = node.aggregateRating && typeof node.aggregateRating === 'object' ? node.aggregateRating : null;
    const questions = Array.isArray(node.mainEntity)
      ? node.mainEntity.map(entity => toText(entity?.name || entity?.headline)).filter(Boolean)
      : [];
    const breadcrumbItems = Array.isArray(node.itemListElement)
      ? node.itemListElement.map(item => toText(item?.name || item?.item?.name || item?.item)).filter(Boolean)
      : [];
    return {
      name: toText(node.name),
      headline: toText(node.headline),
      description: toText(node.description),
      image: getImage(node.image || node.logo || node.thumbnailUrl),
      url: toText(node.url || node.mainEntityOfPage || node.sameAs),
      sameAs: uniqueList(node.sameAs || [], 4),
      author: toText(node.author),
      brand: toText(node.brand || node.manufacturer),
      price: toText(offer?.price),
      priceCurrency: toText(offer?.priceCurrency),
      availability: cleanAvailability(offer?.availability),
      ratingValue: toText(aggregateRating?.ratingValue || node.ratingValue),
      reviewCount: toText(aggregateRating?.reviewCount || aggregateRating?.ratingCount || node.reviewCount),
      datePublished: toText(node.datePublished),
      startDate: toText(node.startDate),
      endDate: toText(node.endDate),
      location: toText(node.location?.name || getAddress(node.location?.address) || node.location),
      telephone: toText(node.telephone),
      duration: toText(node.duration),
      uploadDate: toText(node.uploadDate),
      path: breadcrumbItems.join(' › '),
      questions,
      questionCount: questions.length,
      summary: toText(node.description) || toText(node.headline) || toText(node.name) || '',
    };
  };
  const walkJsonLd = (value) => {
    if (!value || result.items.length >= MAX_ITEMS) return;
    if (Array.isArray(value)) return value.forEach(walkJsonLd);
    if (typeof value !== 'object') return;
    if (Array.isArray(value['@graph'])) value['@graph'].forEach(walkJsonLd);
    if (value['@type'] || value['@id'] || value.name || value.headline) {
      pushItem('jsonld', value, summarizeNode(value) || {});
    }
  };
  const tryParseJsonLd = (text) => {
    try{
      return JSON.parse(text);
    }catch(err){
      try{
        const sanitized = text
          .replace(/^\s*<!--/, '')
          .replace(/-->\s*$/, '')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/(^|[^:])\/\/.*$/gm, '$1');
        return JSON.parse(sanitized);
      }catch(secondErr){
        result.errors.push(String(secondErr?.message || err?.message || 'Invalid JSON-LD'));
        return null;
      }
    }
  };

  Array.from(document.querySelectorAll('script[type="application/ld+json"]')).forEach(script => {
    const parsed = tryParseJsonLd(script.textContent || '');
    if (parsed) walkJsonLd(parsed);
  });

  const isNestedMicrodata = (el) => {
    let parent = el.parentElement;
    while (parent) {
      if (parent.hasAttribute('itemscope')) return true;
      parent = parent.parentElement;
    }
    return false;
  };
  const readMicrodataValue = (el) => {
    if (!el) return '';
    const tag = el.tagName.toLowerCase();
    if (el.hasAttribute('content')) return el.getAttribute('content') || '';
    if ((tag === 'a' || tag === 'link') && el.hasAttribute('href')) return el.href || el.getAttribute('href') || '';
    if ((tag === 'img' || tag === 'source') && el.hasAttribute('src')) return el.currentSrc || el.src || el.getAttribute('src') || '';
    if ((tag === 'audio' || tag === 'video') && el.hasAttribute('src')) return el.currentSrc || el.src || el.getAttribute('src') || '';
    if (tag === 'time' && el.hasAttribute('datetime')) return el.getAttribute('datetime') || '';
    return (el.textContent || '').trim();
  };
  Array.from(document.querySelectorAll('[itemscope]')).filter(el => !isNestedMicrodata(el)).forEach(root => {
    const props = {};
    const types = (root.getAttribute('itemtype') || '')
      .split(/\s+/)
      .map(cleanType)
      .filter(Boolean);
    Array.from(root.querySelectorAll('[itemprop]')).forEach(el => {
      const nestedOwner = el.closest('[itemscope]');
      if (nestedOwner && nestedOwner !== root) return;
      const key = (el.getAttribute('itemprop') || '').trim();
      if (!key) return;
      const value = readMicrodataValue(el);
      if (!value) return;
      if (!props[key]) props[key] = [];
      props[key].push(value);
    });
    pushItem('microdata', {
      '@type': types,
      name: props.name?.[0],
      description: props.description?.[0],
      image: props.image?.[0],
      url: props.url?.[0],
      brand: props.brand?.[0],
      price: props.price?.[0],
      priceCurrency: props.priceCurrency?.[0],
      availability: props.availability?.[0],
      author: props.author?.[0],
      itemListElement: props.item?.map(v => ({ name: v })) || []
    }, {
      name: props.name?.[0] || '',
      headline: props.headline?.[0] || '',
      description: props.description?.[0] || '',
      image: props.image?.[0] || '',
      url: props.url?.[0] || '',
      brand: props.brand?.[0] || '',
      price: props.price?.[0] || '',
      priceCurrency: props.priceCurrency?.[0] || '',
      availability: cleanAvailability(props.availability?.[0]),
      author: props.author?.[0] || '',
      path: (props.name || []).slice(0, 8).join(' › '),
      summary: props.description?.[0] || props.name?.[0] || ''
    });
  });

  const isNestedRdfa = (el) => {
    let parent = el.parentElement;
    while (parent) {
      if (parent.hasAttribute('typeof')) return true;
      parent = parent.parentElement;
    }
    return false;
  };
  const readRdfaValue = (el) => {
    if (!el) return '';
    return el.getAttribute('content')
      || el.getAttribute('resource')
      || el.getAttribute('href')
      || el.getAttribute('src')
      || el.getAttribute('datetime')
      || (el.textContent || '').trim();
  };
  Array.from(document.querySelectorAll('[typeof]')).filter(el => !isNestedRdfa(el)).forEach(root => {
    const props = {};
    const types = (root.getAttribute('typeof') || '')
      .split(/\s+/)
      .map(cleanType)
      .filter(Boolean);
    Array.from(root.querySelectorAll('[property]')).forEach(el => {
      const nestedOwner = el.closest('[typeof]');
      if (nestedOwner && nestedOwner !== root) return;
      const key = (el.getAttribute('property') || '').trim();
      if (!key) return;
      const value = readRdfaValue(el);
      if (!value) return;
      if (!props[key]) props[key] = [];
      props[key].push(value);
    });
    pushItem('rdfa', {
      '@type': types,
      name: props.name?.[0] || props.headline?.[0],
      description: props.description?.[0],
      image: props.image?.[0] || props.logo?.[0],
      url: props.url?.[0]
    }, {
      name: props.name?.[0] || '',
      headline: props.headline?.[0] || '',
      description: props.description?.[0] || '',
      image: props.image?.[0] || props.logo?.[0] || '',
      url: props.url?.[0] || '',
      author: props.author?.[0] || '',
      summary: props.description?.[0] || props.name?.[0] || ''
    });
  });

  return result;
}

/* ---------- deep links ---------- */
function openGSCInspect(siteUrl, url){
  const encoded = encodeURIComponent(url);
  const base = 'https://search.google.com/search-console/inspect';
  const qs = `?resource_id=${encodeURIComponent(siteUrl)}&url=${encoded}`;
  chrome.tabs.create({ url: base + qs });
}

/* ---------- messaging ---------- */
// Always resolves to a reply. A worker that is restarted mid-request answers with
// nothing, or rejects, and either used to leave a panel loading for good.
async function send(msg){
  let reply = null;
  try{ reply = await chrome.runtime.sendMessage(msg); }catch(_){ /* handled below */ }
  if (reply) return reply;
  return msg?.type === 'gbpWrite'
    ? { ok:false, code:'no_reply', error:'No confirmation came back. The change may still have been accepted, so check the live profile before trying again.' }
    : { ok:false, code:'no_reply', retryable:true, error:'The extension did not answer. Try again, or reopen it if this keeps happening.' };
}

/* ---------- Dates ---------- */
function toISO(daysAgo){ const d = new Date(Date.now() - daysAgo*86400000); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
function todayISO(){ const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }

/* ---------- Account label ---------- */
const GOOGLE_SWITCH_TIP_KEY = 'googleSwitchAccountTipDismissed';
// safe JWT payload decoder (no deprecated escape())
function parseIdToken(idToken){
  try{
    const base64Url = idToken.split('.')[1];            // JWT payload
    const base64 = base64Url.replace(/-/g,'+').replace(/_/g,'/'); // base64url -> base64
    const bin = atob(base64);                           // binary string
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);       // UTF-8 decode
    return JSON.parse(json);
  }catch{
    return null;
  }
}

async function setAccountLabel(accountOverride=null){
  try{
    const r = accountOverride?.account || accountOverride?.provider
      ? accountOverride
      : await send({ type:'getAccount' });
    // No answer is not the same as signed out, and must not clear the reports.
    if (r?.code === 'no_reply') throw apiErrorFromResponse(r);
    const idToken = r?.data || null;
    const payload = idToken ? parseIdToken(idToken) : null;
    const account = r?.account || null;
    const email = account?.email || payload?.email || '';
    const provider = account?.provider || r?.provider || (email ? 'chrome' : '');
    const googleIdentity = `${provider}:${email}`;
    const previousIdentity = DIRECT_MARKETING.googleIdentity;
    DIRECT_MARKETING.googleIdentity = googleIdentity;
    if (previousIdentity && previousIdentity !== googleIdentity){
      await resetGoogleUiState();
      if ($('navGbp')?.classList.contains('active') && email) void GBP_UI.load(true);
      if ($('navGoogleAds')?.classList.contains('active') && email) void directMarketingEnsureAccounts('ads', true);
    }
    const webAvailable = !!r?.webAvailable;
    const label = $('accountLabel'); if (label) label.textContent = email ? email : '';
    const mini = $('accountMini'); if (mini) mini.textContent = email ? email : '—';
    const settingsEmail = $('settingsAccountEmail'); if (settingsEmail) settingsEmail.textContent = email;
    const settingsHint = $('settingsAccountHint');
    if (settingsHint) settingsHint.textContent = email ? '' : 'Connect the account that opens your Search Console, Analytics and Ads.';
    const authMode = $('googleAuthMode');
    if (authMode){
      authMode.textContent = provider === 'web' ? 'Alternate account' : 'Chrome account';
      authMode.classList.toggle('hidden', !email);
    }
    setServiceActive('googleActiveStatus', !!email);
    $('settingsGoogleCard')?.classList.toggle('is-connected', !!email);
    const connectButton = $('connectGoogle');
    if (connectButton){ connectButton.hidden = !!email; connectButton.textContent = 'Connect Chrome account'; }
    const switchButton = $('switchGoogle');
    if (switchButton){
      switchButton.hidden = !email || !webAvailable;
      switchButton.textContent = 'Add account';
    }
    const chromeButton = $('useChromeGoogle');
    if (chromeButton) chromeButton.hidden = !email || provider !== 'web';
    ['logoutSettings', 'settingsRefreshSites'].forEach(id => { if ($(id)) $(id).hidden = !email; });
    renderSettingsSummary();
    await updateGoogleSwitchTip({ email, provider, webAvailable });
    return email;
  }catch(e){
    setServiceActive('googleActiveStatus', false);
    $('settingsGoogleCard')?.classList.remove('is-connected');
    const connectButton = $('connectGoogle'); if (connectButton) connectButton.hidden = false;
    const switchButton = $('switchGoogle'); if (switchButton) switchButton.hidden = true;
    const chromeButton = $('useChromeGoogle'); if (chromeButton) chromeButton.hidden = true;
    $('googleAuthMode')?.classList.add('hidden');
    $('googleSwitchTip')?.classList.add('hidden');
    ['logoutSettings', 'settingsRefreshSites'].forEach(id => { if ($(id)) $(id).hidden = true; });
    renderSettingsSummary();
    console.warn(e);
    return '';
  }
}
async function updateGoogleSwitchTip({ email='', provider='', webAvailable=false } = {}){
  const tip = $('googleSwitchTip');
  if (!tip) return;
  if (!email || provider !== 'chrome' || !webAvailable){
    tip.classList.add('hidden');
    return;
  }
  const stored = await chrome.storage.local.get(GOOGLE_SWITCH_TIP_KEY).catch(()=>({}));
  tip.classList.toggle('hidden', !!stored?.[GOOGLE_SWITCH_TIP_KEY]);
}

async function resetGoogleUiState({ clearSelections=false } = {}){
  DIRECT_MARKETING.generation++;
  DIRECT_MARKETING.loaded.ads = false;
  DIRECT_MARKETING.loaded.merchant = false;
  DIRECT_MARKETING.loading.ads = false;
  DIRECT_MARKETING.loading.merchant = false;
  ADS_UI.reset();
  GBP_UI.reset();
  state.ui.sitesCache = null;
  clearGoogleReports();
  if ($('merchantAccount')) $('merchantAccount').innerHTML = '<option value="">Load accessible accounts</option>';
  setSites([]);
  GA.props = null;
  GA.keyEventsByProperty = {};
  GA.keyEventSelections = {};
  GA.keyEventNotices = {};
  GA.keyEventCacheByProperty = {};
  GA.propCacheMeta = null;
  GA.reportCacheMeta = null;
  GA.generalNotice = '';
  if (clearSelections) await chrome.storage.local.remove(GA_STORAGE_KEYS.selections);
  if ($('gaProps')) $('gaProps').innerHTML = '<option value="">Select GA4 property</option>';
  gaRenderKeyEventState();
  gaRenderReportCacheNote();
  setCacheNote('sitesCacheStatus', null);
  setCacheNote('perfCacheStatus', null);
  try{ blendRenderSelectors(); }catch(_){}
}

// The action popup is destroyed the moment the Google account chooser takes
// focus, so the sendResponse for a sign-in never arrives here. The background
// records the outcome instead; drain it whenever this surface (re)opens.
async function consumeGoogleAuthEvent({ announce = true } = {}){
  let event = null;
  try{
    const response = await send({ type:'consumeAuthEvent' });
    event = response?.ok ? response.data : null;
  }catch(_){ return; }
  if (!event || !announce) return;
  // Anything older than a few minutes is stale; do not surprise the user with it.
  if (Date.now() - Number(event.at || 0) > 5 * 60 * 1000) return;
  if (event.ok){
    if (event.email) notify(`Switched to ${event.email}.`);
  }else if (event.error && !/cancelled/i.test(event.error)){
    notify(event.error, { error:true });
  }
}

async function runGoogleAccountChoice(messageType, buttonId){
  const button = $(buttonId);
  if (!button) return;
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = messageType === 'switchGoogleAccount'
    ? 'Opening account chooser…'
    : messageType === 'useChromeGoogleAccount' ? 'Using Chrome account…' : 'Connecting Chrome account…';
  try{
    const response = await send({ type:messageType });
    // This surface survived the flow, so it reports the outcome itself.
    await consumeGoogleAuthEvent({ announce:false });
    if (!response.ok) throw apiErrorFromResponse(response, 'Google sign-in failed.');
    await resetGoogleUiState({ clearSelections:true });
    await setAccountLabel(response);
    await renderAccountSwitcher();
    await loadSites({ forceRefresh:true });
    await loadGaPropsOnce({ forceRefresh:true }).catch(()=>{});
    blendRenderSelectors();
    notify(messageType === 'switchGoogleAccount'
      ? 'Alternate Google account connected.'
      : messageType === 'useChromeGoogleAccount' ? 'Switched back to the Chrome account.' : 'Chrome account connected.');
  }catch(e){
    await consumeGoogleAuthEvent({ announce:false });
    await resetGoogleUiState({ clearSelections:true });
    await setAccountLabel();
    await renderAccountSwitcher();
    notify(e?.message || String(e), { error:true });
  }finally{
    button.disabled = false;
    button.textContent = originalText;
  }
}

/* ---------- NAV ---------- */
const navMap = {
  navGbp: "panelGbp",
  navBlend:     "panelBlend",
  navIndex:     "panelIndex",
  navAnalytics: "panelAnalytics",
  navPerf:      "panelPerf",
  navCallRail:  "panelCallRail",
  navGoogleAds: "panelGoogleAds",
  navMerchant:  "panelMerchant",
  navOnPage:    "panelOnPage",
  navStructuredData: "panelStructuredData",
  navSettings:  "panelSettings"
};

// Opens on the tab that was open last in this browser session. Returns the step
// that loads that tab, to be run once every tab has been set up.
function mountNav(savedNav){
  // Runs when a tab is clicked, and for the tab the popup reopens on.
  const activationMap = {
    navAnalytics: () => { void gaOpenPanel(); },
    navCallRail: () => { void crEnsureInit(); },
    navSettings: () => { void crEnsureInit(); },
    navGbp: () => { void GBP_UI.load(); },
    navBlend: () => { void blendEnsureSources(); },
    navGoogleAds: () => { void directMarketingEnsureAccounts('ads'); },
    navMerchant: () => { void directMarketingEnsureAccounts('merchant'); },
    navOnPage: () => runOnPageAudit({ reason:'tab' }),
    navStructuredData: () => runStructuredDataScan({ reason:'tab' })
  };
  const show = (navId)=>{
    Object.values(navMap).forEach(id => { if(id){ const el=$(id); if(el) el.classList.add('hidden'); } });
    const pid = navMap[navId];
    if (pid) {
      const el=$(pid);
      if(el){
        el.classList.remove('hidden');
        animateIn(el);
      }
    }

    // highlight selected
    Object.keys(navMap).forEach(nid => {
      const b = $(nid);
      if (!b) return;
      b.classList.remove('active');
      b.removeAttribute('aria-current');
    });
    const btn = $(navId);
    if (btn){
      btn.classList.add('active');
      btn.setAttribute('aria-current', 'page');
    }
    setPanelContext(navId);
    qsa('.ws-pop[open]').forEach(pop => { pop.open = false; });
  };
  Object.keys(navMap).forEach(nid => {
    const b=$(nid);
    if(!b) return;
    b.addEventListener('animationend', () => b.classList.remove('is-picked'));
    b.addEventListener('click', ()=>{
      b.classList.remove('is-picked');
      void b.offsetWidth;
      b.classList.add('is-picked');
      show(nid);
      void sessionSet(SESSION_KEYS.nav, nid);
      setSidebarCollapsed(true, shouldPersistSidebarState());
      activationMap[nid]?.();
    });
  });
  const landing = Object.hasOwn(navMap, savedNav || '') ? savedNav : 'navBlend';
  show(landing);
  return () => activationMap[landing]?.();
}


/* ==========================================================================
   CALLRAIL
   Two views over one dataset: an Overview (KPIs, daily trend, outcome split,
   sources, movers) and a Calls-by-source list that drills into an individual
   call with its transcript.
   ========================================================================== */
/* ---------- compatibility helpers ----------
   Settings-panel code and the CallRail key flow still call these. They are thin
   adapters over the rebuilt panel rather than a second status system. */
function crSetStatus(msg, isError=false){
  const text = String(msg || '');
  const live = $('crPanelStatus');
  if (live) live.textContent = text;
  CR.statusText = text;
  renderCallrailSetting();
  if (isError && text) renderHtml('crResult', statusCard('❌ ' + text));
}
function crRenderListCacheNote(){
  setCacheNote('crListCacheStatus', CR.listCache, {
    network:'CallRail lists refreshed', cached:'Cached CallRail lists', stale:'Stale CallRail lists'
  });
}
function crRenderReportCacheNote(){
  setCacheNote('crReportCacheStatus', CR.reportCache, {
    network:'CallRail refreshed', cached:'Cached CallRail report', mixed:'CallRail updated', stale:'CallRail could not be reached. Showing the last report'
  });
}
function crComputeDates(range){
  // Accepts both the rebuilt numeric ranges and the legacy named ones so the
  // stored preference from an earlier version still resolves.
  const today = new Date();
  const iso = d => blendISO(d);
  const shift = days => { const d = new Date(today); d.setDate(today.getDate() - days); return d; };
  switch (String(range)){
    case 'today': return { start: iso(today), end: iso(today) };
    case 'yesterday': return { start: iso(shift(1)), end: iso(shift(1)) };
    case 'last7': return { start: iso(shift(7)), end: iso(shift(1)) };
    case 'last30': return { start: iso(shift(30)), end: iso(shift(1)) };
    case 'recent7': return { start: iso(shift(7)), end: iso(today) };
    case 'thisMonth': return { start: iso(new Date(today.getFullYear(), today.getMonth(), 1)), end: iso(today) };
    case 'lastMonth': {
      const first = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      const last = new Date(today.getFullYear(), today.getMonth(), 0);
      return { start: iso(first), end: iso(last) };
    }
    default: {
      const days = Number(range) || 28;
      return { start: iso(shift(days - 1)), end: iso(today) };
    }
  }
}

const CR_GROUPS = [
  { key:'source', label:'Source' },
  { key:'campaign', label:'Campaign' },
  { key:'keywords', label:'Keywords' },
  { key:'referrer', label:'Referrer' },
  { key:'landing_page', label:'Landing page' }
];
const CR = {
  inited: false,
  loading: false,
  data: null,
  compare: true,
  lastRows: [],
  lastMeta: {},
  reportCache: null,
  calls: null,
  callsLoading: false,
  openCallId: '',
  callDetails: {},
  filters: {
    group: 'source',
    sources: null,
    callSearch: '',
    outcome: ''
  }
};

function crResolveRange(){
  const mode = $('crRange')?.value || '28';
  const today = new Date();
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (mode === 'custom'){
    const start = $('crStart')?.value || '';
    const finish = $('crEnd')?.value || blendISO(end);
    if (!start) throw new Error('Pick a start date for the custom range.');
    if (start > finish) throw new Error('Start date must be before the end date.');
    return { start, end: finish };
  }
  const days = Number(mode) || 28;
  const start = new Date(end);
  start.setDate(end.getDate() - (days - 1));
  return { start: blendISO(start), end: blendISO(end) };
}
function crActiveFilters(){
  const device = $('crDevice')?.value || 'all';
  const lead = $('crLeadStatus')?.value || '';
  const first = $('crFirstTime')?.value || '';
  const min = $('crMinDur')?.value || '';
  const max = $('crMaxDur')?.value || '';
  const active = [
    device !== 'all' ? device : '',
    lead, first ? (first === 'true' ? 'first-time' : 'returning') : '',
    min ? `≥${min}s` : '', max ? `≤${max}s` : ''
  ].filter(Boolean);
  return { device, lead, first, min, max, active };
}
function crRenderFilterCount(){
  const el = $('crFilterCount');
  if (!el) return;
  const { active } = crActiveFilters();
  el.textContent = active.length || '';
  el.title = active.join(', ');
}
function crRenderConnection(){
  const host = $('crConnection');
  if (!host) return;
  host.innerHTML = $('crAccount')?.value
    ? '<i class="ws-dot is-on" aria-hidden="true"></i>Connected'
    : '<i class="ws-dot" aria-hidden="true"></i>Not connected · <button type="button" class="ws-link" data-cr-nav="navSettings">Open Settings</button>';
}

/* ---------- fetch ---------- */
const crLoadSummary = latestOnly(
  () => controlSignature(['crAccount','crCompany','crRange','crStart','crEnd','crCompare','crDevice','crLeadStatus','crFirstTime','crMinDur','crMaxDur'], CR.filters.group),
  crLoadSummaryNow
);
async function crLoadSummaryNow({ forceRefresh=false } = {}){
  const accountId = $('crAccount')?.value || '';
  crRenderConnection();
  if (!accountId){
    renderHtml('crResult', statusCard('Pick a CallRail account. If the list is empty, add your API key in Settings.'));
    return;
  }
  let range;
  try{ range = crResolveRange(); }
  catch(e){ return renderHtml('crResult', statusCard(e.message)); }

  const compare = !!$('crCompare')?.checked;
  CR.compare = compare;
  const prev = compare ? blendPrevRange(range) : null;
  const companyId = $('crCompany')?.value || '';
  const companyName = $('crCompany')?.selectedOptions?.[0]?.textContent || '';
  const filters = crActiveFilters();
  const group = CR.filters.group;
  const epoch = REPORT_EPOCH;
  const settings = RUN_SETTINGS.crLoad();

  CR.loading = true;
  setReportBusy(['crLoad', 'crRefreshData'], true);
  renderReportLoading('crResult', forceRefresh ? 'Refreshing CallRail…' : 'Loading CallRail…');
  void crSetStored({
    callrailAccountNumericId: accountId,
    callrailCompanyId: companyId,
    callrailRange: $('crRange')?.value || '28',
    callrailStart: range.start,
    callrailEnd: range.end,
    callrailGroupBy: group,
    callrailDevice: filters.device,
    callrailLeadStatus: filters.lead,
    callrailFirstTime: filters.first,
    callrailMinDur: filters.min,
    callrailMaxDur: filters.max
  }).catch(()=>{});

  const base = {
    type:'callrailCallSummary', accountId, companyId, companyName,
    device: filters.device, lead_status: filters.lead,
    first_time_callers: filters.first, min_duration: filters.min, max_duration: filters.max,
    forceRefresh
  };
  const job = payload => payload ? blendSend(payload) : Promise.resolve(null);

  try{
    const [current, previous, trend, prevTrend] = await Promise.all([
      job(Object.assign({}, base, { start_date:range.start, end_date:range.end, group_by:group, groupByLabel:group, include_voicemails:true })),
      job(prev && Object.assign({}, base, { start_date:prev.start, end_date:prev.end, group_by:group, include_voicemails:false })),
      job(Object.assign({}, base, { start_date:range.start, end_date:range.end, group_by:'date', include_voicemails:false })),
      job(prev && Object.assign({}, base, { start_date:prev.start, end_date:prev.end, group_by:'date', include_voicemails:false }))
    ]);

    if (epoch !== REPORT_EPOCH) return;
    if (!current?.ok) throw apiErrorFromResponse(current, 'CallRail request failed.');

    const rows = blendCrRows(current);
    const prevRows = blendCrRows(previous);
    const trendRows = blendCrRows(trend).slice().sort((a,b) => String(a.key).localeCompare(String(b.key)));
    const prevTrendRows = blendCrRows(prevTrend).slice().sort((a,b) => String(a.key).localeCompare(String(b.key)));

    CR.data = {
      range, prevRange: prev, compare, group, companyName, accountId, companyId,
      rows, prevRows,
      daily: trendRows, prevDaily: prevTrendRows,
      trendAvailable: !!trend?.ok && trendRows.length > 1,
      totals: crSummarizeRows(rows),
      prevTotals: prevRows.length ? crSummarizeRows(prevRows) : null
    };
    CR.lastRows = rows;
    CR.lastMeta = { start: range.start, end: range.end, groupBy: group, groupByLabel: group, companyName };
    CR.calls = null;
    CR.callsLoading = false;
    CR.callsToken = (CR.callsToken || 0) + 1;
    CR.openCallId = '';
    const results = [current, previous, trend, prevTrend];
    renderHtml('crResult', reportNotice(results, 'crRefreshData'));
    crRenderAll();
    markSettingsShown('crLoad', settings);
    void crPersist();
    CR.reportCache = combineCacheMeta(results.map(result => result?.cache));
    crRenderReportCacheNote();
    if (KIT.view('cr').tab === 'calls') void crLoadCalls();
  }catch(e){
    if (epoch === REPORT_EPOCH) renderApiError('crResult', e, 'crRefreshData');
  }finally{
    CR.loading = false;
    setReportBusy(['crLoad', 'crRefreshData'], false);
  }
}
async function crLoadCalls({ forceRefresh=false } = {}){
  if (!CR.data) return;
  const token = CR.callsToken = (CR.callsToken || 0) + 1;
  CR.callsLoading = true;
  crRenderSections();
  const filters = crActiveFilters();
  const selected = CR.filters.sources;
  const single = selected && selected.size === 1 ? Array.from(selected)[0] : '';
  const response = await blendSend({
    type:'callrailListCalls',
    accountId: CR.data.accountId,
    companyId: CR.data.companyId,
    start_date: CR.data.range.start,
    end_date: CR.data.range.end,
    source: CR.data.group === 'source' ? single : '',
    device: filters.device,
    lead_status: filters.lead,
    first_time_callers: filters.first,
    min_duration: filters.min,
    max_duration: filters.max,
    limit: 100,
    forceRefresh
  });
  if (token !== CR.callsToken) return;
  CR.calls = response?.ok
    ? { rows: response.data?.calls || [], total: Number(response.data?.total || 0), error:'' }
    : { rows: [], total: 0, error: response?.error || 'Could not load calls.' };
  CR.callsLoading = false;
  crRenderSections();
}
async function crToggleCall(callId){
  if (!CR.data) return;
  if (CR.openCallId === callId){
    CR.openCallId = '';
    crRenderSections();
    return;
  }
  CR.openCallId = callId;
  // Opening a call that failed last time is a request to try it again.
  if (CR.callDetails[callId]?.error) delete CR.callDetails[callId];
  crRenderSections();
  if (CR.callDetails[callId]) return;
  const response = await blendSend({
    type:'callrailCallDetail', accountId: CR.data.accountId, callId
  });
  CR.callDetails[callId] = response?.ok
    ? response.data
    : { error: response?.error || 'Could not load this call.' };
  if (CR.openCallId === callId) crRenderSections();
}

/* ---------- recordings ---------- */
let CR_PLAYER = null;
const crWho = call => call.customer_name || call.customer_phone_number || 'Unknown caller';
const crWhen = call => call.start_time ? String(call.start_time).replace('T', ' ').slice(0, 16) : '—';
const crRecordingLink = call => /^https:\/\//i.test(call.recording_player || '') ? call.recording_player : '';
function crPlayLabel(status, who){
  return status === 'playing' ? `Pause the recording of ${who}` : status === 'loading' ? 'Loading the recording' : `Play the recording of ${who}`;
}
function crPlayButton(call, text=''){
  const id = String(call.id), status = CR_PLAYER?.statusOf(id) || 'idle';
  return `<button type="button" class="cr-play ${text ? 'has-text' : ''} is-${status}" data-cr-play="${escapeHtml(id)}" data-who="${escapeHtml(crWho(call))}" aria-label="${escapeHtml(crPlayLabel(status, crWho(call)))}">${playerIcon(status === 'playing' ? 'pause' : 'play')}${text ? `<span>${status === 'playing' ? 'Pause' : text}</span>` : ''}</button>`;
}
// Restyles the buttons in place, so starting a call does not redraw the list.
function crSyncPlayButtons(){
  document.querySelectorAll('[data-cr-play]').forEach(button => {
    const status = CR_PLAYER.statusOf(button.dataset.crPlay), playing = status === 'playing';
    button.className = `cr-play ${button.classList.contains('has-text') ? 'has-text' : ''} is-${status}`;
    button.setAttribute('aria-label', crPlayLabel(status, button.dataset.who));
    button.querySelector('svg').outerHTML = playerIcon(playing ? 'pause' : 'play');
    const text = button.querySelector('span');
    if (text) text.textContent = playing ? 'Pause' : 'Play recording';
  });
}
function crPlayCall(callId){
  const call = CR.calls?.rows.find(row => String(row.id) === callId);
  if (!call || !CR.data) return;
  void CR_PLAYER.toggle({
    id: callId, accountId: CR.data.accountId, title: crWho(call), link: crRecordingLink(call),
    detail: [crWhen(call), call.source || call.source_name].filter(Boolean).join(' · '),
    seconds: Number(call.recording_duration || call.duration) || 0
  });
}
function mountCallPlayer(){
  const host = $('callPlayer');
  if (!host || CR_PLAYER) return;
  CR_PLAYER = createCallPlayer({
    host, escape: escapeHtml, onChange: crSyncPlayButtons,
    // No answer means the page that plays recordings is not open.
    send: command => chrome.runtime.sendMessage({ target:'call-audio', ...command }).catch(() => null),
    open: async () => {
      const response = await send({ type:'callAudioOpen' });
      if (!response?.ok) throw new Error(response?.error);
    }
  });
  chrome.runtime.onMessage.addListener(msg => { if (msg?.type === 'callAudioState') CR_PLAYER.receive(msg.state); });
  void CR_PLAYER.connect();
}

/* ---------- render ---------- */
function crCallRow(call){
  const open = CR.openCallId === String(call.id);
  const detail = CR.callDetails[String(call.id)];
  const when = crWhen(call);
  const who = crWho(call);
  const place = [call.customer_city, call.customer_state].filter(Boolean).join(', ');
  return `
    <div class="cr-call ${open ? 'is-open' : ''}">
      <span class="cr-play-slot">${call.recording ? crPlayButton(call) : ''}</span>
      <button type="button" class="cr-call__head" data-cr-call="${escapeHtml(String(call.id))}" aria-expanded="${open}">
        <span class="cr-call__who">
          <b>${escapeHtml(who)}</b>
          <span>${escapeHtml(when)}${place ? ` · ${escapeHtml(place)}` : ''}</span>
        </span>
        <span class="cr-call__meta">
          <span class="cr-pill ${call.answered ? 'is-ok' : 'is-bad'}">${call.answered ? 'Answered' : 'Missed'}</span>
          ${call.first_call ? '<span class="cr-pill">First-time</span>' : ''}
          <span class="cr-call__dur">${escapeHtml(call.formatted_duration || formatDurationShort(call.duration))}</span>
        </span>
      </button>
      ${open ? `<div class="cr-call__body">${crCallDetail(call, detail)}</div>` : ''}
    </div>`;
}
function crCallDetail(call, detail){
  if (!detail) return `<div class="blend-hint">Loading call detail…</div>`;
  if (detail.error) return `<div class="blend-empty"><b>Could not load this call</b>${escapeHtml(detail.error)}</div>`;
  const merged = Object.assign({}, call, detail.call || {});
  const facts = [
    ['Source', merged.source || merged.source_name],
    ['Tracking name', merged.source_name !== merged.source ? merged.source_name : ''],
    ['Campaign', merged.campaign],
    ['Keywords', merged.keywords],
    ['Landing page', merged.landing_page_url],
    ['Referrer', merged.referring_url || merged.referrer],
    ['Tracking number', merged.tracking_phone_number],
    ['Device', merged.device_type],
    ['Lead status', merged.lead_status]
  ].filter(([, value]) => value);

  let transcript = '';
  if (detail.transcriptState === 'ready' && detail.transcript?.length){
    transcript = `
      <div class="cr-transcript">
        <h5>Transcript</h5>
        ${detail.transcript.map(line => `
          <p class="cr-line"><span>${escapeHtml(line.role || '')}</span>${escapeHtml(line.text)}</p>
        `).join('')}
      </div>`;
  } else {
    // CallRail omits the field entirely when transcription is not on the plan,
    // so this is a plan state rather than an error.
    transcript = `<div class="blend-hint">No transcript for this call. Call transcription is a paid CallRail add-on and must be enabled on the company before recordings are transcribed.</div>`;
  }

  return `
    ${detail.summary ? `<div class="cr-summary">${escapeHtml(detail.summary)}</div>` : ''}
    ${facts.length ? `<dl class="cr-facts">${facts.map(([k,v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(String(v))}</dd></div>`).join('')}</dl>` : ''}
    ${merged.recording || crRecordingLink(merged) ? `<div class="cr-recording">${merged.recording ? crPlayButton(merged, 'Play recording') : ''}${crRecordingLink(merged) ? `<a class="cr-rec" href="${escapeHtml(crRecordingLink(merged))}" target="_blank" rel="noopener">Open in CallRail ↗</a>` : ''}</div>` : '<div class="blend-hint">This call was not recorded.</div>'}
    ${transcript}`;
}
const crValues = row => ({
  total_calls:Number(row.total_calls || 0), answered_calls:Number(row.answered_calls || 0), first_time_callers:Number(row.first_time_callers || 0),
  missedRate: row.total_calls ? crRate(row.missed_calls, row.total_calls) : null,
  average_duration: Number(row.average_duration || 0) || null
});
const CR_COLUMNS = [COLUMN.calls, COLUMN.answered, COLUMN.missedRate, COLUMN.firstTime, COLUMN.duration];
function crDailySeries(model, compare){
  const axis = blendDateAxis(model.range);
  const prevAxis = compare && model.prevRange ? blendDateAxis(model.prevRange) : [];
  const read = (rows, dates, pick, gap) => {
    const map = new Map((rows || []).map(row => [String(row.key), pick(row)]));
    return alignDaily(map, dates, { gap });
  };
  const line = (label, pick, options={}) => ({ label, colour:SRC_COLOUR.cr, format:options.format || FMT.count, axisFormat:options.axisFormat || compactAxis, delta:options.delta,
    values: read(model.daily, axis, pick, options.gap),
    prev: compare ? read(model.prevDaily, axis.map((_, i) => prevAxis[i]), pick, options.gap) : null,
    weight: options.gap ? read(model.daily, axis, row => row.total_calls) : undefined,
    prevWeight: options.gap && compare ? read(model.prevDaily, axis.map((_, i) => prevAxis[i]), row => row.total_calls) : undefined });
  return { axis, series: {
    total_calls: line('Calls', row => row.total_calls),
    missed_calls: line('Missed calls', row => row.missed_calls, { delta:{ better:'down' } }),
    first_time_callers: line('First-time callers', row => row.first_time_callers),
    average_duration: line('Average length', row => row.average_duration, { gap:true, format:FMT.duration, axisFormat:FMT.duration, delta:{ better:'none' } })
  } };
}
function crInsight(t, p){
  if (!t.total_calls) return { tone:'neutral', text:'No calls matched these settings.' };
  const missed = crRate(t.missed_calls, t.total_calls);
  const lead = p?.total_calls ? `${changePhrase('Calls', t.total_calls, p.total_calls)} to ${FMT.count(t.total_calls)}` : `${FMT.count(t.total_calls)} calls came in`;
  const before = p?.total_calls ? crRate(p.missed_calls, p.total_calls) : null;
  const trend = before === null || Math.abs(missed - before) < 0.01 ? '' : missed > before ? `, up from ${(before * 100).toFixed(0)}%` : `, down from ${(before * 100).toFixed(0)}%`;
  return { tone: toneOf(t.total_calls, p?.total_calls), text:`${lead}. ${t.missed_calls ? `${(missed * 100).toFixed(0)}% went unanswered${trend}` : 'None went unanswered'}.` };
}
function crRenderAll(){
  crRenderConnection();
  crRenderFilterCount();
  crRenderSections();
}
function crRenderSections(){
  const model = CR.data;
  const host = $('crSections');
  if (!model || !host) return;
  const t = model.totals;
  const p = CR.compare ? model.prevTotals : null;
  const { axis, series } = crDailySeries(model, !!p);
  const group = CR_GROUPS.find(item => item.key === model.group) || CR_GROUPS[0];
  const rows = pairRows(model.rows, model.prevRows, { compare:!!p, values:crValues, label: row => row.key || 'Unattributed' });
  const voicemails = Math.min(Number(t.voicemails || 0), Number(t.total_calls || 0));
  const tile = (key, label, now, before, format, delta) => ({ key, label, value:format(now), colour:SRC_COLOUR.cr,
    delta: p ? KIT.change(now, before, delta) : null, was: p ? format(before) : '', spark: model.trendAvailable ? series[key]?.values : null });
  KIT.render(host, {
    id:'cr', file:`callrail-${model.range.start}-${model.range.end}`,
    context: `${model.companyName || 'All companies'} · ${periodText(model.range, p && model.prevRange)}`,
    insight: crInsight(t, p),
    highlights: topMoves('sources', rows, COLUMN.calls),
    tiles: [
      tile('total_calls', 'Calls', t.total_calls, p?.total_calls, FMT.count),
      Object.assign(tile('missed_calls', 'Missed calls', t.missed_calls, p?.missed_calls, FMT.count, { better:'down' }), { sub:`${(crRate(t.missed_calls, t.total_calls) * 100).toFixed(0)}% of calls` }),
      Object.assign(tile('first_time_callers', 'First-time callers', t.first_time_callers, p?.first_time_callers, FMT.count), { sub:`${(crRate(t.first_time_callers, t.total_calls) * 100).toFixed(0)}% of calls` }),
      tile('average_duration', 'Average length', t.average_duration, p?.average_duration, FMT.duration, { better:'none' })
    ],
    chart: model.trendAvailable ? { axis, series } : null,
    split: {
      title:'How calls ended', note:'Select answered or missed to list those calls.', facet: CR.filters.outcome || '',
      pick: key => { CR.filters.outcome = CR.filters.outcome === key ? '' : key; crShowCalls(); },
      parts: [
        { key:'answered', label:'Answered', colour:'#1fae5c', value:Math.max(0, Number(t.answered_calls || 0) - voicemails) },
        { key:'missed', label:'Missed', colour:'#dc3c3d', value:Number(t.missed_calls || 0) },
        { key:'voicemail', label:'Voicemail', colour:'#fbb315', ink:'#2b1d00', value:voicemails, fixed:true }
      ]
    },
    explorer: { tabs: [
      { key:'sources', label:'Sources', heading:group.label, noun:'rows', primary:'total_calls', count:model.rows.length, colour:SRC_COLOUR.cr, columns:CR_COLUMNS, rows,
        action: model.group === 'source' ? { label:'List these calls', attribute:'data-cr-calls-from' } : null,
        controls: `<label>Group by<select data-cr-filter="group">${optionTags(CR_GROUPS.map(item => [item.key, item.label]), model.group)}</select></label>`,
        emptyTitle:'No calls in this range', emptyText:'Try a longer date range, clear the filters, or check the company.' },
      crCallsTab()
    ] }
  });
}
// Opens the call list, which is its own request and only runs when asked for.
function crShowCalls(){
  KIT.view('cr').tab = 'calls';
  if (!CR.calls && !CR.callsLoading) void crLoadCalls();
  else crRenderSections();
  void crPersist();
}
function crCallsTab(){
  const tab = { key:'calls', label:'Calls', noun:'calls', controls:'', html:'', open: () => { if (!CR.calls && !CR.callsLoading) crShowCalls(); } };
  const empty = (title, text, button='') => `<div class="rk-empty"><b>${escapeHtml(title)}</b>${escapeHtml(text)}${button}</div>`;
  if (CR.callsLoading || !CR.calls) return Object.assign(tab, { html:'<div class="report-loading" role="status"><span aria-hidden="true"></span>Loading individual calls…</div>' });
  if (CR.calls.error) return Object.assign(tab, { html: empty('Could not load calls', CR.calls.error, '<button type="button" class="rk-link" data-cr-loadcalls="1">Try again</button>') });
  const source = CR.filters.sources?.size === 1 ? Array.from(CR.filters.sources)[0] : '';
  const outcome = CR.filters.outcome || '';
  tab.controls = `<input type="search" class="rk-search" data-cr-filter="callSearch" placeholder="Find a caller, number or campaign" aria-label="Find calls" value="${escapeHtml(CR.filters.callSearch || '')}">
    <div class="rk-seg" role="group" aria-label="Show calls">${[['', 'All'], ['answered', 'Answered'], ['missed', 'Missed']].map(([key, label]) => `<button type="button" data-cr-outcome="${key}" aria-pressed="${outcome === key}" class="${outcome === key ? 'is-on' : ''}">${label}</button>`).join('')}</div>`;
  const search = (CR.filters.callSearch || '').trim().toLowerCase();
  const rows = CR.calls.rows.filter(call => (!outcome || !!call.answered === (outcome === 'answered'))
    && (!search || [call.customer_name, call.customer_phone_number, call.source, call.source_name, call.campaign, call.keywords].filter(Boolean).join(' ').toLowerCase().includes(search)));
  const chip = source ? `<button type="button" class="rk-filter" data-cr-calls-from="">Source: ${escapeHtml(source)} <span aria-hidden="true">×</span><span class="rk-sr">Show every source</span></button>` : '';
  const partial = CR.calls.total > CR.calls.rows.length;
  tab.html = `${chip}${rows.length ? `<div class="cr-calls">${rows.map(crCallRow).join('')}</div>` : empty('No matching calls', partial ? 'None of the 100 most recent calls match.' : 'Clear the search or choose All.')}
    <div class="rk-foot"><span>${rows.length.toLocaleString()} call${rows.length === 1 ? '' : 's'}${partial ? ` · from the ${CR.calls.rows.length} most recent of ${Number(CR.calls.total).toLocaleString()}` : ''}</span></div>`;
  return tab;
}
async function crPersist(){
  if (!CR.data) return;
  await sessionSet(SESSION_KEYS.cr, {
    savedAt: Date.now(), compare: CR.compare,
    filters: Object.assign({}, CR.filters, {
      sources: CR.filters.sources ? Array.from(CR.filters.sources) : null
    }),
    model: CR.data
  });
}
async function crRestore(){
  await REPORT_VIEWS_READY;
  const saved = await sessionGet(SESSION_KEYS.cr);
  if (!saved?.model || CR.data || CR.loading) return false;
  try{
    CR.compare = !!saved.compare;
    const filters = Object.assign({}, saved.filters || {});
    filters.sources = Array.isArray(filters.sources) ? new Set(filters.sources) : null;
    CR.filters = Object.assign(CR.filters, filters);
    CR.data = saved.model;
    CR.lastRows = saved.model.rows || [];
    CR.lastMeta = { start:saved.model.range?.start, end:saved.model.range?.end, groupBy:saved.model.group, groupByLabel:saved.model.group, companyName:saved.model.companyName };
    const compareEl = $('crCompare');
    if (compareEl) compareEl.checked = CR.compare;
    renderHtml('crResult', '');
    crRenderAll();
    setCacheNote('crReportCacheStatus', { source:'cache', fetchedAt: saved.savedAt }, { cached:'Restored from this browser session' });
    if (KIT.view('cr').tab === 'calls') void crLoadCalls();
    return true;
  }catch(_){ return false; }
}
function mountCallRail(){
  on('crLoad', 'click', () => { void crLoadSummary(); });
  on('crRefreshData', 'click', () => { void crLoadSummary({ forceRefresh:true }); });
  on('crRange', 'change', () => {
    const custom = $('crRange')?.value === 'custom';
    setDateRangeMode('crRange', 'crStart', custom, { open:custom });
    if (!custom && CR.data) void crLoadSummary();
  });
  ['crCompare','crStart','crEnd','crDevice','crLeadStatus','crFirstTime','crMinDur','crMaxDur'].forEach(id => {
    on(id, 'change', () => { crRenderFilterCount(); if (CR.data) void crLoadSummary(); });
  });
  on('crAccount', 'change', async () => {
    crRenderConnection();
    try { await crLoadCompanies(); } catch(_){}
    crRenderConnection();
    if (CR.data) void crLoadSummary();
  });
  on('crCompany', 'change', () => { crRenderConnection(); if (CR.data) void crLoadSummary(); });

  $('crConnection')?.addEventListener('click', event => {
    const nav = event.target?.closest?.('[data-cr-nav]')?.getAttribute('data-cr-nav');
    if (nav) $(nav)?.click();
  });
  mountCallPlayer();
  const sections = $('crSections');
  sections?.addEventListener('click', event => {
    const play = event.target?.closest?.('[data-cr-play]')?.getAttribute('data-cr-play');
    if (play) return void crPlayCall(play);
    const callId = event.target?.closest?.('[data-cr-call]')?.getAttribute('data-cr-call');
    if (callId) return void crToggleCall(callId);
    if (event.target?.closest?.('[data-cr-loadcalls]')) return void crLoadCalls();
    const from = event.target?.closest?.('[data-cr-calls-from]')?.getAttribute('data-cr-calls-from');
    if (from != null){
      CR.filters.sources = from ? new Set([from]) : null;
      CR.calls = null;
      CR.callsLoading = false;
      crShowCalls();
      return;
    }
    const outcome = event.target?.closest?.('[data-cr-outcome]')?.getAttribute('data-cr-outcome');
    if (outcome != null){
      CR.filters.outcome = outcome;
      crRenderSections();
      void crPersist();
    }
  });
  sections?.addEventListener('change', event => {
    const key = event.target?.getAttribute?.('data-cr-filter');
    if (key !== 'group') return;
    CR.filters.group = event.target.value;
    CR.filters.sources = null;
    void crLoadSummary();
  });
  sections?.addEventListener('input', event => {
    const key = event.target?.getAttribute?.('data-cr-filter');
    if (key === 'callSearch'){ CR.filters.callSearch = event.target.value; crRenderSections(); }
  });

  crRenderConnection();
  crRenderFilterCount();
  void crRestore();
}

/* ==========================================================================
   SESSION REPORT CACHE
   chrome.storage.session lives for the browser session and is cleared when the
   browser closes — exactly the lifetime asked for. Reports rendered before the
   popup was dismissed are restored on reopen instead of being refetched.
   ========================================================================== */
const SESSION_KEYS = {
  blend: 'mcSessionBlend',
  perf: 'mcSessionPerf',
  ga: 'mcSessionGa',
  cr: 'mcSessionCr',
  nav: 'mcSessionNav'
};
const GSC_DATA_STATE_KEY = 'gscDataState';
function normalizeGscDataState(value){
  return value === 'all' ? 'all' : 'final';
}
// Search Console is always queried for finalized data. The fresh/"may change"
// option was removed from the UI; this is the single source of that decision.
function currentGscDataState(){
  return 'final';
}
async function applyGscDataState(value, { persist=true } = {}){
  const normalized = normalizeGscDataState(value);
  ['perfDataState', 'blendDataState'].forEach(id => { if ($(id)) $(id).value = normalized; });
  const maxDate = new Date();
  maxDate.setDate(maxDate.getDate() - (normalized === 'all' ? 0 : 2));
  const maxIso = dateRangeIso(maxDate);
  [['perfCustomStart', 'dateStart', 'dateEnd'], ['blendCustomStart', 'blendStart', 'blendEnd']].forEach(([rootId, startId, endId]) => {
    const root = $(rootId);
    if (root) root.dataset.maxOffset = normalized === 'all' ? '0' : '2';
    const start = $(startId);
    const end = $(endId);
    if (end?.value && end.value > maxIso) end.value = maxIso;
    if (start?.value && end?.value && start.value > end.value) start.value = end.value;
    const state = DATE_RANGE_CONTROLS.get(startId);
    if (state){
      dateRangeSync(state);
      if (!state.popover.hidden) dateRangeRender(state);
    }
  });
  if (persist) await chrome.storage.local.set({ [GSC_DATA_STATE_KEY]: normalized });
  return normalized;
}
// Still runs on start-up: it is what applies the two-day lag to the date
// pickers, so a range cannot be chosen past the last finalized day.
async function hydrateGscDataState(){
  await applyGscDataState('final', { persist:false });
}
function sessionAvailable(){
  return !!(chrome?.storage?.session);
}
async function sessionGet(key){
  if (!sessionAvailable()) return null;
  try{
    const stored = await chrome.storage.session.get(key);
    return stored?.[key] ?? null;
  }catch(_){ return null; }
}
async function sessionSet(key, value){
  if (!sessionAvailable()) return;
  try{ await chrome.storage.session.set({ [key]: value }); }catch(_){ /* quota or unavailable */ }
}
async function sessionClear(key){
  if (!sessionAvailable()) return;
  try{ await chrome.storage.session.remove(key); }catch(_){ /* noop */ }
}
// Maps do not survive structured cloning into storage, so daily series are
// stored as plain arrays and rehydrated on read.
function sessionPackMaps(daily){
  const out = {};
  Object.entries(daily || {}).forEach(([key, map]) => {
    out[key] = map instanceof Map ? Array.from(map.entries()) : (Array.isArray(map) ? map : []);
  });
  return out;
}
function sessionUnpackMaps(packed){
  const out = {};
  Object.entries(packed || {}).forEach(([key, entries]) => {
    out[key] = new Map(Array.isArray(entries) ? entries : []);
  });
  return out;
}

/* ==========================================================================
   CLIENT WORKSPACES
   A workspace stores the GSC property + GA4 property + CallRail company as a
   single named client, so switching client is one click instead of three
   pickers. Stored locally; never leaves the browser.
   ========================================================================== */
const WS_KEYS = { list:'mcWorkspaces', active:'mcActiveWorkspace' };
const WS = { list: [], activeId: '', loaded: false, dirty: false };

async function wsLoad(){
  const stored = await new Promise(resolve => chrome.storage.local.get([WS_KEYS.list, WS_KEYS.active], resolve));
  // The read is async, so a save or delete can land while it is in flight.
  // Applying the snapshot then would silently discard that edit.
  if (WS.loaded || WS.dirty) return;
  WS.list = Array.isArray(stored[WS_KEYS.list]) ? stored[WS_KEYS.list] : [];
  WS.activeId = stored[WS_KEYS.active] || '';
  WS.loaded = true;
  wsRender();
}
async function wsPersist(){
  WS.dirty = true;
  WS.loaded = true;
  await new Promise(resolve => chrome.storage.local.set({
    [WS_KEYS.list]: WS.list,
    [WS_KEYS.active]: WS.activeId
  }, resolve));
}
function wsActive(){
  return WS.list.find(item => item.id === WS.activeId) || null;
}
function wsCaptureCurrent(name){
  const gaProp = gaCurrentPropertyId();
  const gaName = (GA.props || []).find(item => String(item.id) === String(gaProp))?.displayName || '';
  return {
    id: `ws_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    name,
    gscSiteUrl: $('sites')?.value || '',
    ga4PropertyId: gaProp || '',
    ga4PropertyName: gaName,
    callrailAccountId: $('crAccount')?.value || '',
    callrailCompanyId: $('crCompany')?.value || '',
    callrailCompanyName: $('crCompany')?.selectedOptions?.[0]?.textContent || '',
    googleEmail: $('accountLabel')?.textContent || '',
    gbpLocationNames: GBP_UI.selected(),
    gbpGoogleIdentity: DIRECT_MARKETING.googleIdentity,
    createdAt: Date.now()
  };
}
function wsSummaryLine(workspace){
  const parts = [];
  if (workspace.gbpLocationNames?.length) parts.push(`${workspace.gbpLocationNames.length} GBP locations`);
  if (workspace.gscSiteUrl) parts.push(workspace.gscSiteUrl.replace(/^sc-domain:/, '').replace(/^https?:\/\//, '').replace(/\/$/, ''));
  if (workspace.ga4PropertyName) parts.push(workspace.ga4PropertyName);
  else if (workspace.ga4PropertyId) parts.push(`GA4 ${workspace.ga4PropertyId}`);
  if (workspace.callrailCompanyName) parts.push(workspace.callrailCompanyName);
  return parts.length ? parts.join(' · ') : 'No sources saved';
}
function wsRender(){
  const active = wsActive();
  const nameEl = $('wsCurrentName');
  if (nameEl) nameEl.textContent = active ? active.name : 'No client';
  const list = $('wsList');
  if (!list) return;
  if (!WS.list.length){
    list.innerHTML = `<div class="ws-empty">No clients saved yet. Pick a Search Console property, a GA4 property and a CallRail company, then save them here as a named client.</div>`;
    return;
  }
  list.innerHTML = WS.list.map(workspace => `
    <div class="ws-item ${workspace.id === WS.activeId ? 'is-active' : ''}" data-ws="${escapeHtml(workspace.id)}">
      <div class="ws-item__main">
        <div class="ws-item__name">${escapeHtml(workspace.name)}</div>
        <div class="ws-item__meta">${escapeHtml(wsSummaryLine(workspace))}</div>
      </div>
      <button class="ws-item__del" data-ws-del="${escapeHtml(workspace.id)}" title="Delete ${escapeHtml(workspace.name)}" aria-label="Delete ${escapeHtml(workspace.name)}">×</button>
    </div>
  `).join('');
}
async function wsApply(id){
  const workspace = WS.list.find(item => item.id === id);
  if (!workspace) return;
  WS.activeId = id;
  wsRender();
  wsCloseMenu();
  await wsPersist();
  if (WS.activeId !== id) return; // another client was picked meanwhile

  // The reports on screen belong to the previous client.
  clearGoogleReports();
  clearCallrailReport();
  GBP_UI.applyClient(workspace);

  // A source this client does not have is left unset, never inherited from the
  // client before it.
  const pick = (selectId, value) => {
    if (value) sessionSelectionRecord(selectId, value);
    else delete SESSION_SELECTION[selectId];
    if ($(selectId)) $(selectId).value = value || '';
  };
  if (workspace.gscSiteUrl) setSelectedSite(workspace.gscSiteUrl, 'manual');
  else { pick('sites', ''); syncSitePickerLabel(); setEnabled(); }
  pick('gaProps', workspace.ga4PropertyId);
  pick('crAccount', workspace.callrailAccountId);
  sessionSelectionRecord('crCompany', workspace.callrailCompanyId || '');
  blendRenderConnectors();
  blendRenderSelectors();
  await Promise.all([
    gaHandlePropertyChange().catch(() => {}),
    crLoadCompanies().catch(() => {})
  ]);
  if (WS.activeId !== id) return;
  if ($('crCompany')) $('crCompany').value = workspace.callrailCompanyId || '';
  crRenderConnection();
  blendRenderSelectors();
  notify(`Switched to ${workspace.name}.`);
}
function wsOpenMenu(){
  $('wsMenu')?.classList.remove('hidden');
  $('wsToggle')?.setAttribute('aria-expanded', 'true');
}
function wsCloseMenu(){
  $('wsMenu')?.classList.add('hidden');
  $('wsToggle')?.setAttribute('aria-expanded', 'false');
}
async function wsSaveCurrent(){
  const input = $('wsNewName');
  const name = (input?.value || '').trim();
  if (!name){
    input?.focus();
    return;
  }
  const workspace = wsCaptureCurrent(name);
  if (!workspace.gscSiteUrl && !workspace.ga4PropertyId && !workspace.callrailCompanyId && !workspace.gbpLocationNames.length){
    notify('Pick at least one property before saving a client.', { error:true });
    return;
  }
  const existingIndex = WS.list.findIndex(item => item.name.toLowerCase() === name.toLowerCase());
  if (existingIndex >= 0) WS.list[existingIndex] = Object.assign({}, workspace, { id: WS.list[existingIndex].id });
  else WS.list.push(workspace);
  WS.activeId = existingIndex >= 0 ? WS.list[existingIndex].id : workspace.id;
  await wsPersist();
  wsRender();
  GBP_UI.applyClient(wsActive());
  if (input) input.value = '';
  wsCloseMenu();
  notify(`Saved ${name}.`);
}
async function wsDelete(id){
  const workspace = WS.list.find(item => item.id === id);
  if (!workspace) return;
  WS.list = WS.list.filter(item => item.id !== id);
  if (WS.activeId === id) WS.activeId = '';
  await wsPersist();
  wsRender();
  GBP_UI.applyClient(wsActive());
}
function mountWorkspaces(){
  on('wsToggle', 'click', (event) => {
    event.preventDefault();
    $('wsMenu')?.classList.contains('hidden') ? wsOpenMenu() : wsCloseMenu();
  });
  on('wsSave', 'click', () => { void wsSaveCurrent(); });
  on('wsNewName', 'keydown', (event) => { if (event.key === 'Enter') void wsSaveCurrent(); });
  on('wsList', 'click', (event) => {
    const deleteId = event.target?.getAttribute?.('data-ws-del');
    if (deleteId){
      event.stopPropagation();
      void wsDelete(deleteId);
      return;
    }
    const row = event.target?.closest?.('[data-ws]');
    if (row) void wsApply(row.getAttribute('data-ws'));
  });
  document.addEventListener('click', (event) => {
    if (!event.target?.closest?.('.ws-wrap')) wsCloseMenu();
  });
  void wsLoad();
}

/* ==========================================================================
   GOOGLE ACCOUNT SWITCHER
   ========================================================================== */
async function renderAccountSwitcher(){
  const host = $('googleAccountList');
  if (!host) return;
  let info = null;
  try{
    const response = await send({ type:'authListAccounts' });
    info = response?.ok ? response.data : null;
  }catch(_){ info = null; }

  if (!info){
    host.hidden = true;
    return;
  }
  // One account needs no list: the line above already names it.
  const row = (email, active, kind, attrs, removable) => `
    <div class="st-account${active ? ' is-on' : ''}">
      <button type="button" ${attrs} aria-pressed="${active}"><b>${escapeHtml(email)}</b><span>${kind}</span></button>
      ${removable ? `<button type="button" class="st-remove" data-acct-del="${escapeHtml(email)}" title="Remove ${escapeHtml(email)}" aria-label="Remove ${escapeHtml(email)}">×</button>` : ''}
    </div>`;
  const rows = [];
  if (info.chromeAccount?.email) rows.push(row(info.chromeAccount.email, info.provider === 'chrome', 'Chrome account', 'data-auth-provider="chrome"', false));
  (info.accounts || []).forEach(account => rows.push(row(account.email, !!account.active, 'Added account', `data-acct="${escapeHtml(account.email)}"`, true)));
  host.hidden = rows.length < 2;
  host.innerHTML = rows.join('');
}
// Brings this surface in line with the signed-in account, whichever surface
// changed it. setAccountLabel() clears the old account's data; this loads the
// new account's lists.
async function syncGoogleAccount(){
  const before = DIRECT_MARKETING.googleIdentity;
  const email = await setAccountLabel();
  if (!email || before === DIRECT_MARKETING.googleIdentity) return;
  await Promise.all([
    loadSites().catch(e => showSitesNotice(statusCardForError(e, { retryTarget:'refreshSites' }))),
    loadGaPropsOnce().catch(() => {})
  ]);
  blendRenderSelectors();
}
function mountAccountSwitcher(){
  on('settingsServices', 'click', event => {
    const nav = event.target.closest('[data-open-tab]')?.dataset.openTab;
    if (nav) $(nav)?.click();
  });
  on('googleAccountList', 'click', async (event) => {
    const removeEmail = event.target?.getAttribute?.('data-acct-del');
    if (removeEmail){
      event.stopPropagation();
      const removed = await send({ type:'authRemoveAccount', email: removeEmail });
      if (!removed.ok) notify(removed.error || 'Could not disconnect that account.', { error:true });
      await renderAccountSwitcher();
      await syncGoogleAccount();
      return;
    }
    const providerRow = event.target?.closest?.('[data-auth-provider="chrome"]');
    if (providerRow){
      if (providerRow.getAttribute('aria-pressed') !== 'true') $('useChromeGoogle')?.click();
      return;
    }
    const row = event.target?.closest?.('[data-acct]');
    if (!row || row.getAttribute('aria-pressed') === 'true') return;
    const email = row.getAttribute('data-acct');
    const response = await send({ type:'authSelectAccount', email });
    if (!response?.ok){
      notify(response?.error || 'Could not switch account.', { error:true });
      return;
    }
    await renderAccountSwitcher();
    await syncGoogleAccount();
    notify(`Switched to ${email}.`);
  });
  on('googleSwitchTipAction', 'click', async () => {
    await chrome.storage.local.set({ [GOOGLE_SWITCH_TIP_KEY]: true });
    $('googleSwitchTip')?.classList.add('hidden');
    $('navSettings')?.click();
    setTimeout(() => $('switchGoogle')?.focus(), 0);
  });
  on('googleSwitchTipDismiss', 'click', async () => {
    await chrome.storage.local.set({ [GOOGLE_SWITCH_TIP_KEY]: true });
    $('googleSwitchTip')?.classList.add('hidden');
  });
  void renderAccountSwitcher();
}

/* ==========================================================================
   SEARCH CONSOLE PERFORMANCE
   Four dimensions in one report (query / page / country / device), a real
   compare-to-previous, and an interactive clicks-and-impressions trend.
   ========================================================================== */
const PERF_DIMS = [
  { key:'query',   label:'Queries',   noun:'query' },
  { key:'page',    label:'Pages',     noun:'page' },
  { key:'country', label:'Countries', noun:'country' },
  { key:'device',  label:'Devices',   noun:'device' }
];
const PERF = {
  loading: false,
  data: null,
  compare: true
};
function perfResolveRange(){
  const mode = $('perfRange')?.value || '28';
  const today = new Date();
  const lagDays = currentGscDataState() === 'all' ? 0 : 2;
  const anchor = new Date(today.getFullYear(), today.getMonth(), today.getDate() - lagDays);
  if (mode === 'custom'){
    const start = $('dateStart')?.value || '';
    let end = $('dateEnd')?.value || blendISO(anchor);
    if (!start) throw new Error('Pick a start date for the custom range.');
    // Search Console has no data for the last ~2 days; silently clamping is
    // kinder than returning an empty report the user cannot explain.
    if (end > blendISO(anchor)) end = blendISO(anchor);
    if (start > end) throw new Error('Start date must be before the end date.');
    return { start, end };
  }
  const days = Number(mode) || 28;
  const start = new Date(anchor);
  start.setDate(anchor.getDate() - (days - 1));
  return { start: blendISO(start), end: blendISO(anchor) };
}
const perfLoadReport = latestOnly(
  () => controlSignature(['sites','perfScope','inspectUrl','perfRange','dateStart','dateEnd','perfCompare']),
  perfLoadReportNow
);
async function perfLoadReportNow({ forceRefresh=false } = {}){
  const siteUrl = $('sites')?.value?.trim();
  if (!siteUrl){
    renderHtml('perfResult', statusCard('Pick a Search Console property first.'));
    return;
  }
  const pageOnly = $('perfScope')?.value === 'page';
  const url = pageOnly ? normalizeUrl($('inspectUrl')?.value?.trim() || '') : null;
  if (pageOnly){
    if (!url){
      renderHtml('perfResult', statusCard('Enter a page URL, or switch the scope back to the whole property.'));
      return;
    }
    if (!propertyCoversUrl(siteUrl, url)){
      renderHtml('perfResult', statusCard('The selected property does not cover that URL.'));
      return;
    }
  }

  let range;
  try{ range = perfResolveRange(); }
  catch(e){ return renderHtml('perfResult', statusCard(e.message)); }

  const compare = !!$('perfCompare')?.checked;
  PERF.compare = compare;
  const prev = compare ? blendPrevRange(range) : null;

  const epoch = REPORT_EPOCH;
  const settings = RUN_SETTINGS.loadPerf();
  PERF.loading = true;
  setReportBusy(['loadPerf', 'refreshPerf'], true);
  renderReportLoading('perfResult', forceRefresh ? 'Refreshing Search Console…' : 'Loading Search Console…');
  const dataState = currentGscDataState();
  const base = { type:'perf', siteUrl, url, pageOnly, dataState, forceRefresh };
  const job = (payload) => payload ? blendSend(payload) : Promise.resolve(null);

  try{
    const names = ['trend', 'trendPrev', 'summary', 'summaryPrev'];
    const requests = [
      job(Object.assign({}, base, { startDate:range.start, endDate:range.end, dimensions:['date'], rowLimit:1000 })),
      job(prev && Object.assign({}, base, { startDate:prev.start, endDate:prev.end, dimensions:['date'], rowLimit:1000 })),
      job(Object.assign({}, base, { startDate:range.start, endDate:range.end })),
      job(prev && Object.assign({}, base, { startDate:prev.start, endDate:prev.end }))
    ];
    PERF_DIMS.forEach(dim => {
      names.push(dim.key, `${dim.key}Prev`);
      requests.push(job(Object.assign({}, base, { startDate:range.start, endDate:range.end, dimensions:[dim.key], rowLimit:500 })));
      requests.push(job(prev && Object.assign({}, base, { startDate:prev.start, endDate:prev.end, dimensions:[dim.key], rowLimit:500 })));
    });

    const settled = await Promise.all(requests);
    const raw = {};
    names.forEach((name, index) => { raw[name] = settled[index]; });
    if (epoch !== REPORT_EPOCH) return;

    if (raw.trend && !raw.trend.ok && raw.summary && !raw.summary.ok){
      throw apiErrorFromResponse(raw.summary, 'Search Console request failed.');
    }

    const trendRows = blendGscRows(raw.trend);
    const trendPrevRows = blendGscRows(raw.trendPrev);
    const summaryRow = blendGscRows(raw.summary)[0] || null;
    const prevSummaryRow = blendGscRows(raw.summaryPrev)[0] || null;

    const totals = summaryRow || {
      clicks: blendSum(trendRows, 'clicks'),
      impressions: blendSum(trendRows, 'impressions'),
      ctr: 0, position: 0
    };
    const prevTotals = prevSummaryRow || (trendPrevRows.length ? {
      clicks: blendSum(trendPrevRows, 'clicks'),
      impressions: blendSum(trendPrevRows, 'impressions'),
      ctr: 0, position: 0
    } : null);

    const dims = {};
    PERF_DIMS.forEach(dim => {
      dims[dim.key] = {
        rows: blendGscRows(raw[dim.key]),
        prev: blendGscRows(raw[`${dim.key}Prev`])
      };
    });

    PERF.data = {
      range, prevRange: prev, compare, pageOnly, url, siteUrl, dataState,
      axis: blendDateAxis(range),
      daily: {
        clicks: blendDailyMap(trendRows, 0, row => row.clicks),
        impressions: blendDailyMap(trendRows, 0, row => row.impressions),
        // A day without impressions has no rate or rank to plot.
        ctr: blendDailyMap(trendRows.filter(row => row.impressions), 0, row => row.ctr),
        position: blendDailyMap(trendRows.filter(row => row.impressions), 0, row => row.position)
      },
      dailyPrev: {
        clicks: blendDailyMap(trendPrevRows, 0, row => row.clicks),
        impressions: blendDailyMap(trendPrevRows, 0, row => row.impressions),
        // A day without impressions has no rate or rank to plot.
        ctr: blendDailyMap(trendPrevRows.filter(row => row.impressions), 0, row => row.ctr),
        position: blendDailyMap(trendPrevRows.filter(row => row.impressions), 0, row => row.position)
      },
      totals, prevTotals, dims
    };
    renderHtml('perfResult', reportNotice(settled, 'refreshPerf'));
    perfRenderAll();
    markSettingsShown('loadPerf', settings);
    void perfPersist();
    setCacheNote('perfCacheStatus', combineCacheMeta(settled.map(result => result?.cache)), {
      network:'Search Console refreshed', cached:'Cached Search Console report', mixed:'Search Console updated',
      stale:'Search Console could not be reached. Showing the last report'
    });
  }catch(e){
    if (epoch === REPORT_EPOCH) renderApiError('perfResult', e, 'refreshPerf');
  }finally{
    PERF.loading = false;
    setReportBusy(['loadPerf', 'refreshPerf'], false);
  }
}
const PERF_BANDS = [
  { key:'top3', label:'Top 3', colour:'#6fdc98', ink:'#062a14', test: position => position <= 3 },
  { key:'page1', label:'4–10', colour:'#39b86a', ink:'#062a14', test: position => position <= 10 },
  { key:'page2', label:'11–20', colour:'#259150', test: position => position <= 20 },
  { key:'beyond', label:'21+', colour:'#1c6b3e', test: () => true }
];
const perfBandOf = position => Number(position) > 0 ? PERF_BANDS.find(band => band.test(Number(position))).key : '';
const perfValues = row => ({
  clicks: Number(row.clicks || 0), impressions: Number(row.impressions || 0),
  ctr: row.impressions ? Number(row.ctr || 0) : null, position: Number(row.position || 0) || null
});
// "https://site.com/a/b" reads as "/a/b" while every page is on one host.
function pageLabeller(rows){
  const hosts = new Set(rows.map(row => { try { return new URL(row.key).host; } catch { return ''; } }));
  return row => {
    try { const url = new URL(row.key); return `${hosts.size > 1 ? url.host : ''}${decodeURI(url.pathname)}${url.search}`; }
    catch { return row.key || '(not set)'; }
  };
}
const REGION_NAMES = (() => { try { return new Intl.DisplayNames(undefined, { type:'region' }); } catch { return null; } })();
// Search Console reports ISO alpha-3 codes; browsers only name alpha-2 ones.
const ALPHA3 = 'afgAF albAL dzaDZ andAD agoAO argAR armAM ausAU autAT azeAZ bhsBS bhrBH bgdBD brbBB blrBY belBE blzBZ benBJ btnBT bolBO bihBA bwaBW braBR brnBN bgrBG bfaBF khmKH cmrCM canCA chlCL chnCN colCO cogCG codCD criCR civCI hrvHR cubCU cypCY czeCZ dnkDK domDO ecuEC egyEG slvSV estEE ethET fjiFJ finFI fraFR gabGA gmbGM geoGE deuDE ghaGH grcGR gtmGT ginGN guyGY htiHT hndHN hkgHK hunHU islIS indIN idnID irnIR irqIQ irlIE isrIL itaIT jamJM jpnJP jorJO kazKZ kenKE kwtKW kgzKG laoLA lvaLV lbnLB lbyLY ltuLT luxLU macMO mdgMG mwiMW mysMY mdvMV mliML mltMT mrtMR musMU mexMX mdaMD mcoMC mngMN mneME marMA mozMZ mmrMM namNA nplNP nldNL nzlNZ nicNI nerNE ngaNG korKR mkdMK norNO omnOM pakPK psePS panPA pngPG pryPY perPE phlPH polPL prtPT priPR qatQA rouRO rusRU rwaRW sauSA senSN srbRS sycSC sleSL sgpSG svkSK svnSI somSO zafZA sspSS espES lkaLK sdnSD surSR sweSE cheCH syrSY twnTW tjkTJ tzaTZ thaTH tlsTL tgoTG ttoTT tunTN turTR tkmTM ugaUG ukrUA areAE gbrGB usaUS uryUY uzbUZ venVE vnmVN yemYE zmbZM zweZW reuRE glpGP mtqMQ guiGF pyfPF nclNC jeyJE ggyGG imnIM gibGI cymKY bmuBM guamGU gumGU virVI abwAW cuwCW xkkXK';
const ALPHA2 = new Map(ALPHA3.split(' ').map(pair => [pair.slice(0, 3), pair.slice(-2)]));
function countryLabel(code){
  const key = String(code || '').toLowerCase();
  const short = ALPHA2.get(key);
  try { if (short && REGION_NAMES) return REGION_NAMES.of(short); } catch { /* not a region the browser knows */ }
  return key === 'zzz' ? 'Unknown region' : key.toUpperCase() || '(not set)';
}
// One explorer tab from Search Console rows. Shared with the blended report.
function gscTab(dim, rows, prevRows, compare){
  const kinds = {
    query: { label:'Queries', noun:'queries', heading:'Query' },
    page: { label:'Pages', noun:'pages', heading:'Page' },
    country: { label:'Countries', noun:'countries', heading:'Country' },
    device: { label:'Devices', noun:'devices', heading:'Device' }
  };
  const pageName = dim === 'page' ? pageLabeller(rows) : null;
  const label = { page: pageName, country: row => countryLabel(row.key), device: row => toTitleCase(row.key) }[dim];
  return Object.assign({
    key: dim, primary:'clicks', colour: SRC_COLOUR.gsc, count: rows.length,
    columns: [COLUMN.clicks, COLUMN.impressions, COLUMN.ctr, COLUMN.position],
    rows: pairRows(rows, prevRows, { cap:500, compare, values:perfValues, label,
      extra: row => ({ link: dim === 'page' ? row.key : '', facet: perfBandOf(row.position) }) }),
    emptyTitle: `No ${kinds[dim].noun} returned`,
    emptyText: 'Search Console may have nothing for this range, or may be withholding rare entries for privacy.'
  }, kinds[dim], rows.length >= 500 ? { note: `Showing the top 500 ${kinds[dim].noun} by clicks.` } : {});
}
// Clicks are impressions times CTR, so the larger of the two moves is the cause.
function perfInsight(now, before, scope){
  const ctr = row => row?.impressions ? row.clicks / row.impressions : 0;
  if (!before?.clicks || !before.impressions || !now.clicks || !now.impressions){
    return { tone:'neutral', text: now.impressions
      ? `${scope} earned ${FMT.count(now.clicks)} clicks from ${FMT.count(now.impressions)} impressions.`
      : 'Search Console recorded no impressions in this range.' };
  }
  const clicks = Math.log(now.clicks / before.clicks);
  if (Math.abs(clicks) < 0.02) return { tone:'neutral', text:`Clicks held steady at ${FMT.count(now.clicks)}.` };
  const shown = Math.log(now.impressions / before.impressions);
  const rate = Math.log(ctr(now) / ctr(before));
  const cause = Math.abs(shown) >= Math.abs(rate)
    ? `because ${scope === 'This page' ? 'the page' : 'the site'} was shown ${shown > 0 ? 'more' : 'less'} often in search`
    : `because ${rate > 0 ? 'more' : 'fewer'} of the people who saw it clicked`;
  return { tone: clicks > 0 ? 'good' : 'bad', text:`${changePhrase('Clicks', now.clicks, before.clicks)}, mostly ${cause}.` };
}
function perfRenderAll(){
  const model = PERF.data;
  const host = $('perfSections');
  if (!model || !host) return;
  const t = model.totals;
  const p = PERF.compare ? model.prevTotals : null;
  const axis = model.axis;
  const prevAxis = model.prevRange ? blendDateAxis(model.prevRange) : [];
  const now = key => alignDaily(model.daily[key], axis, { gap: key === 'ctr' || key === 'position' });
  const before = key => p && model.prevRange ? alignDaily(model.dailyPrev[key], axis.map((_, i) => prevAxis[i]), { gap: key === 'ctr' || key === 'position' }) : null;
  const weights = { weight: now('impressions'), prevWeight: before('impressions') };
  const series = {
    clicks: { label:'Clicks', colour:SRC_COLOUR.gsc, values:now('clicks'), prev:before('clicks'), format:FMT.count, axisFormat:compactAxis },
    impressions: { label:'Impressions', colour:SRC_COLOUR.gsc, values:now('impressions'), prev:before('impressions'), format:FMT.count, axisFormat:compactAxis }
  };
  if (model.daily.ctr?.size) series.ctr = Object.assign({ label:'CTR', colour:SRC_COLOUR.gsc, values:now('ctr'), prev:before('ctr'), format:FMT.percent(2), axisFormat:FMT.percent(1), delta:DELTA.points }, weights);
  if (model.daily.position?.size) series.position = Object.assign({ label:'Average position', colour:SRC_COLOUR.gsc, values:now('position'), prev:before('position'), format:FMT.decimal(1), invert:true, delta:DELTA.rank }, weights);

  const ctr = t.impressions ? t.clicks / t.impressions : 0;
  const prevCtr = p?.impressions ? p.clicks / p.impressions : null;
  const tile = (key, label, value, prev, format, delta) => ({
    key, label, value: value === null ? '—' : format(value), colour:SRC_COLOUR.gsc,
    delta: p && prev !== null ? KIT.change(value, prev, delta) : null, was: p && prev !== null ? format(prev) : '',
    // A sparkline reads up as better, so rank is flipped.
    spark: key === 'position' ? series.position?.values.map(v => v === null ? null : -v) : series[key]?.values
  });
  const tabs = PERF_DIMS.map(dim => gscTab(dim.key, model.dims[dim.key].rows, model.dims[dim.key].prev, !!p));
  const bandTab = tabs[0].rows.length ? tabs[0] : tabs[1];
  const scope = model.pageOnly ? 'This page' : 'Your site';
  KIT.render(host, {
    id:'perf', file:`search-console-${model.range.start}-${model.range.end}`,
    context: `${String(model.pageOnly ? model.url : model.siteUrl).replace(/^sc-domain:/, '')} · ${periodText(model.range, p && model.prevRange)}`,
    insight: perfInsight(t, p, scope),
    highlights: topMoves(bandTab.key, bandTab.rows, COLUMN.clicks),
    tiles: [
      tile('clicks', 'Clicks', t.clicks, p ? p.clicks : null, FMT.count),
      tile('impressions', 'Impressions', t.impressions, p ? p.impressions : null, FMT.count),
      tile('ctr', 'CTR', ctr, prevCtr, FMT.percent(2), DELTA.points),
      tile('position', 'Average position', Number(t.position) || null, p?.position || null, FMT.decimal(1), DELTA.rank)
    ],
    chart: { axis, series },
    split: {
      title: `Where your ${bandTab.noun} rank`, note:'Select a group to list it below.', tab: bandTab.key,
      parts: PERF_BANDS.map(band => ({ key:band.key, label:band.label, colour:band.colour, ink:band.ink,
        value: bandTab.rows.filter(row => !row.gone && row.facet === band.key).length }))
    },
    explorer: { tabs }
  });
}
async function perfPersist(){
  if (!PERF.data) return;
  await sessionSet(SESSION_KEYS.perf, {
    savedAt: Date.now(),
    rangeMode: $('perfRange')?.value || '',
    compare: PERF.compare,
    model: Object.assign({}, PERF.data, {
      daily: sessionPackMaps(PERF.data.daily),
      dailyPrev: sessionPackMaps(PERF.data.dailyPrev)
    })
  });
}
// Puts the date control back to what the restored report covers.
function restoreRangeMode(selectId, startId, endId, mode, range){
  const select = $(selectId);
  if (!select || !Array.from(select.options).some(option => option.value === mode)) return;
  select.value = mode;
  if (mode !== 'custom') return;
  $(startId).value = range?.start || '';
  $(endId).value = range?.end || '';
  syncDateRangeControl(startId);
  setDateRangeMode(selectId, startId, true);
}
async function perfRestore(){
  await REPORT_VIEWS_READY;
  const saved = await sessionGet(SESSION_KEYS.perf);
  if (!saved?.model || PERF.data || PERF.loading) return false;
  try{
    if (!saved.model.dataState || normalizeGscDataState(saved.model.dataState) !== currentGscDataState()) return false;
    PERF.compare = !!saved.compare;
    PERF.data = Object.assign({}, saved.model, {
      daily: sessionUnpackMaps(saved.model.daily),
      dailyPrev: sessionUnpackMaps(saved.model.dailyPrev)
    });
    const compareEl = $('perfCompare');
    if (compareEl) compareEl.checked = PERF.compare;
    restoreRangeMode('perfRange', 'dateStart', 'dateEnd', saved.rangeMode, PERF.data.range);
    renderHtml('perfResult', '');
    perfRenderAll();
    setCacheNote('perfCacheStatus', { source:'cache', fetchedAt: saved.savedAt }, { cached:'Restored from this browser session' });
    return true;
  }catch(_){ return false; }
}
// The report on screen can outlive the property picker. Say whose it is.
function perfFlagOtherProperty(){
  const shown = PERF.data?.siteUrl;
  const note = $('perfCacheStatus');
  if (!shown || !note || PERF.loading || shown === $('sites')?.value) return;
  note.textContent = `This report is for ${shown}. Update to load the selected property.`;
  note.classList.remove('hidden');
  note.classList.add('is-stale');
}
function mountPerf(){
  on('loadPerf', 'click', () => { void perfLoadReport(); });
  on('refreshPerf', 'click', () => { void perfLoadReport({ forceRefresh:true }); });
  on('perfRange', 'change', () => {
    const custom = $('perfRange')?.value === 'custom';
    setDateRangeMode('perfRange', 'dateStart', custom, { open:custom });
    if (!custom && PERF.data) void perfLoadReport();
  });
  ['perfScope', 'perfCompare', 'dateStart', 'dateEnd'].forEach(id => {
    on(id, 'change', () => { if (PERF.data) void perfLoadReport(); });
  });
  on('sites', 'change', perfFlagOtherProperty);
  on('perfScope', 'change', () => syncPageField());
  void perfRestore();
}

/* ==========================================================================
   BLENDED REPORT — Command Centre
   Pulls GSC + GA4 + CallRail for one client and renders KPIs, an interactive
   trend, and per-platform detail tables. Each source degrades independently:
   a missing connector greys out its own tiles rather than failing the report.
   ========================================================================== */
const BLEND_SRC = {
  gsc: { key:'gsc', label:'Search Console', colour:'#39e07a', cls:'src-gsc' },
  ga:  { key:'ga',  label:'GA4',            colour:'#7f77dd', cls:'src-ga'  },
  cr:  { key:'cr',  label:'CallRail',       colour:'#f1b84a', cls:'src-cr'  }
};
const BLEND = {
  loading: false,
  eventsOpen: false,
  range: null,
  compare: true,
  data: null,
  filters: {
    gaDim: 'sessionDefaultChannelGroup',
    crGroup: 'source',
    gscDim: 'page',
    keyChannels: null
  }
};

function blendNormalisePath(value){
  if (!value) return '';
  let path = String(value).trim();
  try{
    if (/^https?:\/\//i.test(path)) path = new URL(path).pathname;
  }catch(_){ /* keep raw value */ }
  path = path.split('#')[0].split('?')[0];
  if (!path.startsWith('/')) path = `/${path}`;
  if (path.length > 1) path = path.replace(/\/+$/, '');
  return path.toLowerCase() || '/';
}
function blendISO(date){
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function blendResolveRange(){
  const mode = $('blendRange')?.value || '28';
  const today = new Date();
  // Search Console lags ~2 days; anchoring every source to the same window keeps
  // the sources comparable even though GA4 and CallRail could go later.
  const lagDays = currentGscDataState() === 'all' ? 0 : 2;
  const anchor = new Date(today.getFullYear(), today.getMonth(), today.getDate() - lagDays);
  if (mode === 'custom'){
    const start = $('blendStart')?.value || '';
    let end = $('blendEnd')?.value || blendISO(anchor);
    if (!start) throw new Error('Pick a start date for the custom range.');
    if (end > blendISO(anchor)) end = blendISO(anchor);
    if (start > end) throw new Error('Start date must be before the end date.');
    return { start, end };
  }
  const days = Number(mode) || 28;
  const start = new Date(anchor);
  start.setDate(anchor.getDate() - (days - 1));
  return { start: blendISO(start), end: blendISO(anchor) };
}
function blendPrevRange(range){
  const start = new Date(`${range.start}T00:00:00`);
  const end = new Date(`${range.end}T00:00:00`);
  const days = Math.round((end - start) / 86400000) + 1;
  const prevEnd = new Date(start);
  prevEnd.setDate(start.getDate() - 1);
  const prevStart = new Date(prevEnd);
  prevStart.setDate(prevEnd.getDate() - (days - 1));
  return { start: blendISO(prevStart), end: blendISO(prevEnd) };
}
function blendGaDate(value){
  const raw = String(value || '');
  if (/^\d{8}$/.test(raw)) return `${raw.slice(0,4)}-${raw.slice(4,6)}-${raw.slice(6,8)}`;
  return raw;
}

/* ---------- connector awareness ---------- */
function blendConnectorState(){
  const siteUrl = $('sites')?.value?.trim() || '';
  const gaProp = (typeof gaCurrentPropertyId === 'function' ? gaCurrentPropertyId() : '') || '';
  const gaName = (GA.props || []).find(item => String(item.id) === String(gaProp))?.displayName || '';
  const crAccount = $('crAccount')?.value || '';
  const crCompany = $('crCompany')?.value || '';
  const crCompanyName = crCompany
    ? ($('crCompany')?.selectedOptions?.[0]?.textContent || '')
    : 'All companies';
  const keyEvents = gaProp && typeof gaGetSelectedKeyEvents === 'function'
    ? gaGetSelectedKeyEvents(gaProp)
    : [];
  return {
    gsc: { on: !!siteUrl, value: siteUrl.replace(/^sc-domain:/, '').replace(/^https?:\/\//, '').replace(/\/$/, '') || 'No property selected', nav:'navPerf' },
    ga:  { on: !!gaProp, value: gaName || (gaProp ? `Property ${gaProp}` : 'No property selected'), nav:'navAnalytics', propertyId: gaProp, keyEvents },
    cr:  { on: !!crAccount, value: crAccount ? crCompanyName : 'Not connected', nav:'navCallRail', accountId: crAccount, companyId: crCompany }
  };
}
function blendRenderConnectors(){
  // The connector chips duplicated what the selectors already show, so the
  // status now lives on each selector as a dot instead of a separate row.
  const workspace = typeof wsActive === 'function' ? wsActive() : null;
  const nameEl = $('blendClientName');
  if (nameEl) nameEl.textContent = workspace ? workspace.name : 'Blended report';
  const host = $('blendConnectors');
  if (host) host.innerHTML = '';
}

/* ---------- fetch ---------- */
async function blendSend(payload){
  try{
    const response = await send(payload);
    if (!response?.ok) return {
      ok:false,
      error:response?.error || 'Request failed.',
      code:response?.code || 'unknown',
      retryable:!!response?.retryable,
      retryAfterSeconds:Number(response?.retryAfterSeconds || 0),
      detail:response?.detail || ''
    };
    return { ok:true, data: response.data, cache: response.cache || null };
  }catch(e){
    const error = normalizeApiError(e);
    return { ok:false, error:error.message, code:error.code || 'unknown', retryable:!!error.retryable, retryAfterSeconds:Number(error.retryAfterSeconds || 0), detail:error.detail || '' };
  }
}
async function blendFetchAll({ forceRefresh=false } = {}){
  const state = blendConnectorState();
  const range = blendResolveRange();
  const compare = !!$('blendCompare')?.checked;
  const prev = compare ? blendPrevRange(range) : null;
  BLEND.range = range;
  BLEND.compare = compare;

  const siteUrl = $('sites')?.value?.trim() || '';
  const propertyId = state.ga.propertyId;
  const keyEventNames = state.ga.keyEvents || [];
  const accountId = state.cr.accountId;
  const companyId = state.cr.companyId;
  const crGroup = BLEND.filters.crGroup;
  const gaDim = BLEND.filters.gaDim;
  const gscDim = BLEND.filters.gscDim;
  const dataState = currentGscDataState();

  const jobs = {};
  const add = (name, payload) => { jobs[name] = payload ? blendSend(payload) : Promise.resolve(null); };

  // --- Search Console ---
  const gscBase = { type:'perf', siteUrl, url:null, pageOnly:false, dataState, forceRefresh };
  add('gscTrend', siteUrl && Object.assign({}, gscBase, { startDate:range.start, endDate:range.end, dimensions:['date'], rowLimit:1000 }));
  add('gscBreak', siteUrl && Object.assign({}, gscBase, { startDate:range.start, endDate:range.end, dimensions:[gscDim], rowLimit:500 }));
  add('gscTrendPrev', (siteUrl && prev) && Object.assign({}, gscBase, { startDate:prev.start, endDate:prev.end, dimensions:['date'], rowLimit:1000 }));
  add('gscBreakPrev', (siteUrl && prev) && Object.assign({}, gscBase, { startDate:prev.start, endDate:prev.end, dimensions:[gscDim], rowLimit:500 }));

  // --- GA4 ---
  const gaBase = { type:'gaReport', propertyId, forceRefresh };
  const gaMetrics = ['sessions', 'keyEvents'];
  add('gaTrend', propertyId && Object.assign({}, gaBase, {
    startDate:range.start, endDate:range.end,
    dimensions:['date', 'sessionDefaultChannelGroup'], metrics:gaMetrics, rowLimit:2000
  }));
  add('gaTrendPrev', (propertyId && prev) && Object.assign({}, gaBase, {
    startDate:prev.start, endDate:prev.end,
    dimensions:['date', 'sessionDefaultChannelGroup'], metrics:gaMetrics, rowLimit:2000
  }));
  // Sessions are session-scoped, so a session spanning midnight is counted in
  // both days. Summing the date-split trend therefore overstates the total by a
  // few sessions. These date-free requests are what the KPI cards use, so the
  // headline matches the channel table and GA4 itself; the trend still drives
  // the per-day line.
  add('gaTotals', propertyId && Object.assign({}, gaBase, {
    startDate:range.start, endDate:range.end,
    dimensions:['sessionDefaultChannelGroup'], metrics:gaMetrics, rowLimit:100
  }));
  add('gaTotalsPrev', (propertyId && prev) && Object.assign({}, gaBase, {
    startDate:prev.start, endDate:prev.end,
    dimensions:['sessionDefaultChannelGroup'], metrics:gaMetrics, rowLimit:100
  }));
  add('gaBreak', propertyId && Object.assign({}, gaBase, {
    startDate:range.start, endDate:range.end,
    dimensions:[gaDim], metrics:gaMetrics, rowLimit:300, orderByMetric:'sessions'
  }));
  add('gaBreakPrev', (propertyId && prev) && Object.assign({}, gaBase, {
    startDate:prev.start, endDate:prev.end,
    dimensions:[gaDim], metrics:gaMetrics, rowLimit:300, orderByMetric:'sessions'
  }));
  const keyFilter = keyEventNames.length ? { fieldName:'eventName', values:keyEventNames } : null;
  add('gaEvents', propertyId && Object.assign({}, gaBase, {
    startDate:range.start, endDate:range.end,
    dimensions:['eventName'], metrics:['keyEvents', 'eventCount'],
    inListFilter:keyFilter, rowLimit:100, orderByMetric:'keyEvents'
  }));
  add('gaEventsPrev', (propertyId && prev) && Object.assign({}, gaBase, {
    startDate:prev.start, endDate:prev.end,
    dimensions:['eventName'], metrics:['keyEvents', 'eventCount'],
    inListFilter:keyFilter, rowLimit:100, orderByMetric:'keyEvents'
  }));
  // Key events per channel follow the Advertising → Key event performance basis,
  // so the chips here filter on attributed credit rather than session channel.
  // Every key-event request goes through this, which keeps them on one basis:
  // the selected events, credited by attributed channel, with the same
  // session-scoped fallback when the property will not serve attribution.
  const keyEventJob = ({ dims, fallbackDims, metrics, startDate, endDate, rowLimit }) => (async () => {
    const base = Object.assign({}, gaBase, {
      startDate, endDate, inListFilter:keyFilter, rowLimit, orderByMetric:'keyEvents'
    });
    const attributed = await blendSend(Object.assign({}, base, {
      dimensions:dims, metrics:gaCompatibleMetrics(dims, metrics)
    }));
    if (attributed.ok || !gaIsCompatibilityError({ message: attributed.error })){
      return Object.assign({}, attributed, { attributed:true, attributionError:null });
    }
    // The property will not serve the attributed split. A session-scoped table
    // is still worth showing, as long as the section says that is what it is.
    const fallback = await blendSend(Object.assign({}, base, {
      dimensions:fallbackDims, metrics
    }));
    return Object.assign({}, fallback, { attributed:false, attributionError:attributed.error });
  })();
  jobs.gaEventsByChannel = propertyId ? keyEventJob({
    dims:['eventName', GA_ATTRIBUTION_CHANNEL_DIM],
    fallbackDims:['eventName', GA_SESSION_CHANNEL_DIM],
    metrics:['keyEvents', 'eventCount'],
    startDate:range.start, endDate:range.end, rowLimit:400
  }) : Promise.resolve(null);
  // The Key events KPI has to answer the same question as the section under it.
  // It used to read gaTotals, which counts *every* key event in the property and
  // splits them by session channel, so a selection of 11 events could head a
  // card with 101 while the table below showed 6.
  jobs.gaKeyTotals = propertyId ? keyEventJob({
    dims:[GA_ATTRIBUTION_CHANNEL_DIM],
    fallbackDims:[GA_SESSION_CHANNEL_DIM],
    metrics:['keyEvents'],
    startDate:range.start, endDate:range.end, rowLimit:200
  }) : Promise.resolve(null);
  jobs.gaKeyTotalsPrev = (propertyId && prev) ? keyEventJob({
    dims:[GA_ATTRIBUTION_CHANNEL_DIM],
    fallbackDims:[GA_SESSION_CHANNEL_DIM],
    metrics:['keyEvents'],
    startDate:prev.start, endDate:prev.end, rowLimit:200
  }) : Promise.resolve(null);
  jobs.gaKeyTrend = propertyId ? keyEventJob({
    dims:['date', GA_ATTRIBUTION_CHANNEL_DIM],
    fallbackDims:['date', GA_SESSION_CHANNEL_DIM],
    metrics:['keyEvents'],
    startDate:range.start, endDate:range.end, rowLimit:2000
  }) : Promise.resolve(null);

  // --- CallRail ---
  // Match the CallRail panel's request exactly. It sends the filter fields and
  // the company name; blend used to omit them, which hashed to a different
  // cache entry, so the blended report never saw the result the CallRail tab
  // had already fetched successfully. Sharing the shape shares the cache, and
  // makes the blended figures honour the same filters.
  const crFilters = typeof crActiveFilters === 'function' ? crActiveFilters() : {};
  const crBase = {
    type:'callrailCallSummary', accountId, companyId, forceRefresh,
    companyName: $('crCompany')?.selectedOptions?.[0]?.textContent || '',
    device: crFilters.device,
    lead_status: crFilters.lead,
    first_time_callers: crFilters.first,
    min_duration: crFilters.min,
    max_duration: crFilters.max,
    include_voicemails: false
  };
  add('crBreak', accountId && Object.assign({}, crBase, { start_date:range.start, end_date:range.end, group_by:crGroup }));
  add('crBreakPrev', (accountId && prev) && Object.assign({}, crBase, { start_date:prev.start, end_date:prev.end, group_by:crGroup }));
  // The Calls KPI counts organic-search calls, so it needs the source split
  // rather than the date split the trend line uses.
  add('crSource', accountId && Object.assign({}, crBase, { start_date:range.start, end_date:range.end, group_by:'source' }));
  add('crSourcePrev', (accountId && prev) && Object.assign({}, crBase, { start_date:prev.start, end_date:prev.end, group_by:'source' }));
  add('crTrend', accountId && Object.assign({}, crBase, { start_date:range.start, end_date:range.end, group_by:'date' }));
  add('crTrendPrev', (accountId && prev) && Object.assign({}, crBase, { start_date:prev.start, end_date:prev.end, group_by:'date' }));

  const names = Object.keys(jobs);
  const settled = await Promise.all(names.map(name => jobs[name]));
  const out = {};
  names.forEach((name, index) => { out[name] = settled[index]; });
  out._state = state;
  out._range = range;
  out._prev = prev;
  out._dataState = dataState;
  return out;
}

/* ---------- shaping ---------- */
function blendGaRows(result, metricNames){
  if (!result?.ok) return [];
  const data = result.data || {};
  const index = Object.fromEntries((data.metricHeaders || []).map((header, i) => [header.name, i]));
  return (data.rows || []).map(row => {
    const dims = (row.dimensionValues || []).map(value => value.value || '');
    const entry = { dims, key: dims.join(' · ') };
    metricNames.forEach(name => {
      entry[name] = Number(row.metricValues?.[index[name]]?.value || 0);
    });
    return entry;
  });
}
function blendGscRows(result){
  if (!result?.ok) return [];
  return (result.data?.rows || []).map(row => ({
    key: row.keys?.[0] || '',
    clicks: Number(row.clicks || 0),
    impressions: Number(row.impressions || 0),
    ctr: Number(row.ctr || 0),
    position: Number(row.position || 0)
  }));
}
function blendCrRows(result){
  if (!result?.ok) return [];
  return (result.data?.rows || []).map(row => ({
    key: row.key || '',
    total_calls: Number(row.total_calls || 0),
    answered_calls: Number(row.answered_calls || 0),
    missed_calls: Number(row.missed_calls || 0),
    voicemails: Number(row.voicemails || 0),
    first_time_callers: Number(row.first_time_callers || 0),
    average_duration: Number(row.average_duration || 0),
    formatted_average_duration: row.formatted_average_duration || ''
  }));
}
function blendSum(rows, field){
  return (rows || []).reduce((total, row) => total + Number(row[field] || 0), 0);
}
function blendDailyMap(rows, dateIndex, valueFn){
  const map = new Map();
  (rows || []).forEach(row => {
    const date = blendGaDate(Array.isArray(row.dims) ? row.dims[dateIndex] : row.key);
    if (!date) return;
    map.set(date, (map.get(date) || 0) + Number(valueFn(row) || 0));
  });
  return map;
}
function blendDateAxis(range){
  const dates = [];
  const cursor = new Date(`${range.start}T00:00:00`);
  const end = new Date(`${range.end}T00:00:00`);
  let guard = 0;
  while (cursor <= end && guard++ < 400){
    dates.push(blendISO(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}
/* Organic *search* only. Social, video and community platforms are excluded
   even though CallRail also labels them "Organic". */
const BLEND_SEARCH_ENGINES = /\b(google|bing|yahoo|duck\s*duck\s*go|duckduckgo|yandex|baidu|ecosia|startpage|qwant|brave|naver|seznam|searx|mojeek|dogpile|lycos|petal|sogou|daum|aol|ask)\b/i;
const BLEND_NON_SEARCH_ORGANIC = /\b(facebook|fb|meta|instagram|threads|twitter|linkedin|pinterest|tiktok|youtube|reddit|snapchat|whatsapp|telegram|tumblr|quora|nextdoor|discord|twitch|vk|weibo|wechat|medium|substack)\b/i;
function blendIsOrganicSearchSource(key){
  const source = String(key || '');
  if (!/organic/i.test(source)) return false;
  if (BLEND_NON_SEARCH_ORGANIC.test(source)) return false;
  return BLEND_SEARCH_ENGINES.test(source) || /organic\s*search/i.test(source);
}

/* ==========================================================================
   BLEND SEGMENTS · 0.8.1
   Which slice of traffic the blended KPI cards describe. Each segment says how
   to recognise itself on the GA4 side (channel group) and on the CallRail side
   (call source), so sessions, key events and calls always describe the same
   audience. Chosen in Settings; Organic search is the default.
   ========================================================================== */
const BLEND_SEGMENT_KEY = 'blendSegment';
const BLEND_SEGMENT_DEFAULT = 'organicSearch';
const BLEND_SEGMENTS = {
  organicSearch: {
    label: 'Organic search',
    noun: 'Organic',
    channel: c => c === 'organic search',
    source: key => blendIsOrganicSearchSource(key)
  },
  paidSearch: {
    label: 'Paid search',
    noun: 'Paid search',
    channel: c => c === 'paid search',
    source: key => /\bpaid\b|\bcpc\b|\bppc\b|\bads?\b/i.test(String(key || '')) && BLEND_SEARCH_ENGINES.test(String(key || ''))
  },
  paidAll: {
    label: 'All paid',
    noun: 'Paid',
    channel: c => c.startsWith('paid') || c === 'display' || c === 'cross-network',
    source: key => /\bpaid\b|\bcpc\b|\bppc\b|\bads?\b|\bdisplay\b/i.test(String(key || ''))
  },
  organicAll: {
    label: 'All organic',
    noun: 'Organic',
    channel: c => c.startsWith('organic'),
    source: key => /organic/i.test(String(key || ''))
  },
  social: {
    label: 'Social',
    noun: 'Social',
    channel: c => c.includes('social'),
    source: key => BLEND_NON_SEARCH_ORGANIC.test(String(key || ''))
  },
  direct: {
    label: 'Direct',
    noun: 'Direct',
    channel: c => c === 'direct',
    source: key => /^\s*direct\b/i.test(String(key || ''))
  },
  referral: {
    label: 'Referral',
    noun: 'Referral',
    channel: c => c === 'referral',
    source: key => /referr/i.test(String(key || ''))
  },
  all: {
    label: 'All traffic',
    noun: 'Total',
    channel: () => true,
    source: () => true
  }
};
let BLEND_SEGMENT = BLEND_SEGMENT_DEFAULT;
function blendSegment(){
  return BLEND_SEGMENTS[BLEND_SEGMENT] || BLEND_SEGMENTS[BLEND_SEGMENT_DEFAULT];
}
async function blendHydrateSegment(){
  try{
    const stored = await chrome.storage.local.get(BLEND_SEGMENT_KEY);
    const value = stored?.[BLEND_SEGMENT_KEY];
    if (value && BLEND_SEGMENTS[value]) BLEND_SEGMENT = value;
  }catch(_){ /* keep the default */ }
  ['blendSegmentChoice', 'blendSegmentQuick'].forEach(id => { if ($(id)) $(id).value = BLEND_SEGMENT; });
}
function mountBlendSegment(){
  // The same choice sits in Settings and in the report's own bar.
  const selects = ['blendSegmentChoice', 'blendSegmentQuick'].map($).filter(Boolean);
  selects.forEach(select => {
    select.innerHTML = Object.entries(BLEND_SEGMENTS)
      .map(([id, seg]) => `<option value="${id}">${escapeHtml(seg.label)}</option>`).join('');
    select.value = BLEND_SEGMENT;
    select.addEventListener('change', () => {
      if (!BLEND_SEGMENTS[select.value]) return;
      BLEND_SEGMENT = select.value;
      selects.forEach(other => { other.value = BLEND_SEGMENT; });
      void chrome.storage.local.set({ [BLEND_SEGMENT_KEY]: BLEND_SEGMENT }).catch(() => {});
      if (!BLEND.data) return;
      // The loaded rows cover every segment, so this costs no request. A report
      // restored after the popup closed no longer has them and is loaded again.
      if (!BLEND.raw) return void blendRun();
      BLEND.data = blendShape(BLEND.raw);
      blendRenderAll();
      void blendPersist();
    });
  });
}
function blendShape(raw){
  const range = raw._range;
  const state = raw._state;
  const axis = blendDateAxis(range);

  const gaTrend = blendGaRows(raw.gaTrend, ['sessions', 'keyEvents']);
  const gaTrendPrev = blendGaRows(raw.gaTrendPrev, ['sessions', 'keyEvents']);
  // GA4's channel group is matched exactly. The old /organic/i test also swept
  // in Organic Social, Organic Video and Organic Shopping, which inflated the
  // figure sitting next to Search Console clicks.
  const segment = blendSegment();
  const matchChannelAt = index => row => segment.channel(String(row.dims?.[index] || '').trim().toLowerCase());
  const isOrganic = matchChannelAt(1);       // date x channel rows
  const isOrganicTotal = matchChannelAt(0);  // channel-only rows
  // Prefer the date-free totals; fall back to the trend if that request failed.
  const gaTotalsRows = blendGaRows(raw.gaTotals, ['sessions', 'keyEvents']);
  const gaTotalsPrevRows = blendGaRows(raw.gaTotalsPrev, ['sessions', 'keyEvents']);
  const sumTotals = (rows, trendRows, field, organicOnly) => rows.length
    ? blendSum(organicOnly ? rows.filter(isOrganicTotal) : rows, field)
    : blendSum(organicOnly ? trendRows.filter(isOrganic) : trendRows, field);

  // Key events have their own requests: scoped to the selected events and split
  // by attributed channel, so the KPI card reconciles with the key-event section
  // and with Advertising → Key event performance. gaTotals is only a fallback
  // for when that request fails, and it is neither of those things, so the card
  // says as much when it has to be used.
  const gaKeyTotalsRows = blendGaRows(raw.gaKeyTotals, ['keyEvents']);
  const gaKeyTotalsPrevRows = blendGaRows(raw.gaKeyTotalsPrev, ['keyEvents']);
  const gaKeyTrendRows = blendGaRows(raw.gaKeyTrend, ['keyEvents']);
  const keyTotals = (keyRows, fallbackRows, trendRows, organicOnly) => keyRows.length
    ? blendSum(organicOnly ? keyRows.filter(isOrganicTotal) : keyRows, 'keyEvents')
    : sumTotals(fallbackRows, trendRows, 'keyEvents', organicOnly);

  const gscTrend = blendGscRows(raw.gscTrend);
  const gscTrendPrev = blendGscRows(raw.gscTrendPrev);
  // CallRail labels sources like "Google Organic", "Bing Organic",
  // "Facebook Organic". The word "organic" alone is not enough: Facebook
  // Organic is organic *social*, not organic *search*, and counting it here
  // would not reconcile against Search Console. So the source has to name a
  // search engine, or say "organic search" outright, and known social and
  // video networks are rejected even when they say organic.
  const isOrganicCall = row => segment.source(row.key);
  const crSource = blendCrRows(raw.crSource);
  const crSourcePrev = blendCrRows(raw.crSourcePrev);
  const crOrganic = crSource.filter(isOrganicCall);
  const crOrganicPrev = crSourcePrev.filter(isOrganicCall);
  const crTrend = blendCrRows(raw.crTrend);
  const crTrendPrev = blendCrRows(raw.crTrendPrev);

  const daily = {
    sessions: blendDailyMap(gaTrend.filter(isOrganic), 0, row => row.sessions),
    // Key events follow the same segment as sessions. They used to sum all
    // traffic while the card divided them by organic sessions and called the
    // result "of organic", which inflated the rate by whatever share of the
    // property is not organic.
    keyEvents: gaKeyTrendRows.length
      ? blendDailyMap(gaKeyTrendRows.filter(isOrganic), 0, row => row.keyEvents)
      : blendDailyMap(gaTrend.filter(isOrganic), 0, row => row.keyEvents),
    clicks: blendDailyMap(gscTrend, 0, row => row.clicks),
    impressions: blendDailyMap(gscTrend, 0, row => row.impressions),
    calls: blendDailyMap(crTrend, 0, row => row.total_calls)
  };
  // No earlier key-event line: that request is split by attributed channel for
  // this period only, and the session-scoped one would not be comparable.
  const dailyPrev = {
    sessions: blendDailyMap(gaTrendPrev.filter(isOrganic), 0, row => row.sessions),
    keyEvents: gaKeyTrendRows.length ? new Map() : blendDailyMap(gaTrendPrev.filter(isOrganic), 0, row => row.keyEvents),
    clicks: blendDailyMap(gscTrendPrev, 0, row => row.clicks),
    impressions: blendDailyMap(gscTrendPrev, 0, row => row.impressions),
    calls: blendDailyMap(crTrendPrev, 0, row => row.total_calls)
  };

  const totals = {
    sessions: sumTotals(gaTotalsRows, gaTrend, 'sessions', true),
    sessionsAll: sumTotals(gaTotalsRows, gaTrend, 'sessions', false),
    keyEvents: keyTotals(gaKeyTotalsRows, gaTotalsRows, gaTrend, true),
    keyEventsAll: keyTotals(gaKeyTotalsRows, gaTotalsRows, gaTrend, false),
    clicks: blendSum(gscTrend, 'clicks'),
    impressions: blendSum(gscTrend, 'impressions'),
    calls: crSource.length ? blendSum(crOrganic, 'total_calls') : blendSum(crTrend, 'total_calls'),
    callsAll: blendSum(crSource.length ? crSource : crTrend, 'total_calls'),
    missed: crSource.length ? blendSum(crOrganic, 'missed_calls') : blendSum(crTrend, 'missed_calls')
  };
  const prevTotals = {
    sessions: sumTotals(gaTotalsPrevRows, gaTrendPrev, 'sessions', true),
    sessionsAll: sumTotals(gaTotalsPrevRows, gaTrendPrev, 'sessions', false),
    keyEvents: keyTotals(gaKeyTotalsPrevRows, gaTotalsPrevRows, gaTrendPrev, true),
    keyEventsAll: keyTotals(gaKeyTotalsPrevRows, gaTotalsPrevRows, gaTrendPrev, false),
    clicks: blendSum(gscTrendPrev, 'clicks'),
    impressions: blendSum(gscTrendPrev, 'impressions'),
    calls: crSourcePrev.length ? blendSum(crOrganicPrev, 'total_calls') : blendSum(crTrendPrev, 'total_calls'),
    callsAll: blendSum(crSourcePrev.length ? crSourcePrev : crTrendPrev, 'total_calls'),
    missed: crSourcePrev.length ? blendSum(crOrganicPrev, 'missed_calls') : blendSum(crTrendPrev, 'missed_calls')
  };

  return {
    state,
    range,
    segment: BLEND_SEGMENT,
    segmentLabel: segment.label,
    segmentNoun: segment.noun,
    dataState: normalizeGscDataState(raw._dataState),
    prevRange: raw._prev,
    axis,
    daily,
    dailyPrev,
    totals,
    prevTotals,
    available: {
      gsc: !!raw.gscTrend?.ok,
      ga: !!raw.gaTrend?.ok,
      cr: !!raw.crTrend?.ok || !!raw.crBreak?.ok
    },
    errors: {
      gsc: raw.gscTrend && !raw.gscTrend.ok ? raw.gscTrend.error : '',
      ga: raw.gaTrend && !raw.gaTrend.ok ? raw.gaTrend.error : '',
      cr: raw.crBreak && !raw.crBreak.ok ? raw.crBreak.error : ''
    },
    ga: {
      channels: Array.from(new Set(gaTrend.map(row => row.dims?.[1]).filter(Boolean))).sort(),
      byChannel: blendGaRows(raw.gaEventsByChannel, ['keyEvents', 'eventCount']),
      // The key-event split is attributed, so its channel names come from a
      // different dimension than the session trend above and have to be listed
      // from the rows themselves.
      byChannelAttributed: raw.gaEventsByChannel ? raw.gaEventsByChannel.attributed !== false : true,
      // What the KPI card is actually counting: 'attributed' and 'session' both
      // honour the event selection, 'fallback' is the unscoped gaTotals figure.
      keyTotalsBasis: gaKeyTotalsRows.length
        ? (raw.gaKeyTotals?.attributed === false ? 'session' : 'attributed')
        : 'fallback',
      byChannelError: raw.gaEventsByChannel?.attributionError || null,
      breakdown: blendGaRows(raw.gaBreak, ['sessions', 'keyEvents']),
      breakdownPrev: blendGaRows(raw.gaBreakPrev, ['sessions', 'keyEvents']),
      events: blendGaRows(raw.gaEvents, ['keyEvents', 'eventCount']),
      eventsPrev: blendGaRows(raw.gaEventsPrev, ['keyEvents', 'eventCount']),
      selectedEvents: state.ga.keyEvents || []
    },
    gsc: {
      breakdown: blendGscRows(raw.gscBreak),
      breakdownPrev: blendGscRows(raw.gscBreakPrev)
    },
    cr: {
      breakdown: blendCrRows(raw.crBreak),
      breakdownPrev: blendCrRows(raw.crBreakPrev),
      trendAvailable: !!raw.crTrend?.ok
    }
  };
}

/* ---------- KPI cards ---------- */

/* ---------- interactive chart ---------- */

/* ---------- section rendering ---------- */
const BLEND_GA_DIMS = [
  ['sessionDefaultChannelGroup', 'Channel'], ['landingPagePlusQueryString', 'Landing page'],
  ['country', 'Country'], ['deviceCategory', 'Device'], ['sessionSourceMedium', 'Source / medium']
];
const blendPicker = (filter, options, label='By') => `<label>${label}<select data-blend-filter="${filter}">${optionTags(options, BLEND.filters[filter])}</select></label>`;
function blendTrafficTab(model, compare){
  const name = (BLEND_GA_DIMS.find(item => item[0] === BLEND.filters.gaDim) || BLEND_GA_DIMS[0])[1];
  const values = row => ({ sessions:Number(row.sessions || 0), keyEvents:Number(row.keyEvents || 0), cvr: row.sessions ? row.keyEvents / row.sessions : null });
  return { key:'traffic', label:'Traffic', heading:name, noun:'rows', primary:'sessions', colour:SRC_COLOUR.ga,
    columns:[COLUMN.sessions, COLUMN.keyEvents, COLUMN.cvr],
    rows: model.available.ga ? pairRows(model.ga.breakdown, model.ga.breakdownPrev, { cap:300, compare, values }) : [],
    controls: blendPicker('gaDim', BLEND_GA_DIMS),
    note: model.available.ga ? 'All traffic, not only the segment chosen above.' : '',
    emptyTitle: model.available.ga ? 'No sessions in this range' : 'GA4 is not connected',
    emptyText: model.available.ga ? 'Try a longer date range.' : (model.errors.ga || 'Choose a GA4 property under Sources, then run the report.') };
}
function blendEventsTab(model, compare){
  const selected = BLEND.filters.keyChannels;
  const filtered = !!selected?.size;
  const attributed = model.ga.byChannelAttributed !== false;
  let source = model.ga.events, before = model.ga.eventsPrev;
  if (filtered){
    // With a channel filter on, totals must come from the event x channel report
    // rather than the event totals, or the numbers would ignore the filter.
    const byEvent = new Map();
    (model.ga.byChannel || []).forEach(row => {
      const [event, channel] = row.dims || [];
      if (!event || !selected.has(channel || '')) return;
      const entry = byEvent.get(event) || { key:event, keyEvents:0, eventCount: attributed ? null : 0 };
      entry.keyEvents += row.keyEvents;
      // Event count is not served alongside an attributed channel, so it stays
      // empty rather than summing to a misleading zero.
      if (!attributed) entry.eventCount += row.eventCount;
      byEvent.set(event, entry);
    });
    source = Array.from(byEvent.values());
    before = [];
  }
  const channels = blendChannelOptions(model);
  const chips = channels.length ? `<div class="rk-chips" role="group" aria-label="Channels">${channels.map(name => {
    const on = !filtered || selected.has(name);
    return `<button type="button" data-blend-channel="${escapeHtml(name)}" aria-pressed="${on}" class="${on ? 'is-on' : ''}">${escapeHtml(name)}</button>`;
  }).join('')}</div>` : '';
  const basis = model.ga.byChannelError
    ? 'GA4 would not serve the attributed channel split for this property, so channels here are session-scoped.'
    : 'Channels are credited the way Advertising → Key event performance does it.';
  return { key:'events', label:'Key events', heading:'Event', noun:'events', primary:'keyEvents', colour:SRC_COLOUR.ga,
    columns:[COLUMN.keyEvents, { key:'eventCount', label:'Event count', format:FMT.count }],
    rows: model.available.ga ? pairRows(source, before, { compare: compare && !filtered,
      values: row => ({ keyEvents:Number(row.keyEvents || 0), eventCount: row.eventCount === null ? null : Number(row.eventCount || 0) }) }) : [],
    controls: model.available.ga ? chips : '',
    note: !model.available.ga ? '' : filtered ? `${basis} Comparison is unavailable while channels are filtered.` : basis,
    emptyTitle: model.available.ga ? 'No key events recorded' : 'GA4 is not connected',
    emptyText: model.available.ga ? 'The selected events did not fire in this range. Widen the dates or change the events under Sources.' : 'Choose a GA4 property under Sources, then run the report.' };
}
function blendCallsTab(model, compare){
  const group = CR_GROUPS.find(item => item.key === BLEND.filters.crGroup) || CR_GROUPS[0];
  return { key:'calls', label:'Calls', heading:group.label, noun:'rows', primary:'total_calls', colour:SRC_COLOUR.cr,
    columns:[COLUMN.calls, COLUMN.answered, COLUMN.missedRate, COLUMN.firstTime],
    rows: model.available.cr ? pairRows(model.cr.breakdown, model.cr.breakdownPrev, { compare, values:crValues, label: row => row.key || 'Unattributed' }) : [],
    controls: blendPicker('crGroup', CR_GROUPS.map(item => [item.key, item.label])),
    emptyTitle: model.available.cr ? 'No calls in this range' : 'CallRail is not connected',
    emptyText: model.available.cr ? 'Try a longer date range, or check the company under Sources.' : (model.errors.cr || 'Add your API key in Settings, then choose an account under Sources.') };
}
function blendSearchTab(model, compare){
  const tab = gscTab(BLEND.filters.gscDim, model.available.gsc ? model.gsc.breakdown : [], model.gsc.breakdownPrev, compare);
  return Object.assign(tab, { key:'search', label:'Search', count:undefined,
    controls: blendPicker('gscDim', [['page', 'Page'], ['query', 'Query'], ['country', 'Country'], ['device', 'Device']]) },
    model.available.gsc ? {} : { emptyTitle:'Search Console is not connected', emptyText: model.errors.gsc || 'Choose a property under Sources, then run the report.' });
}
function blendInsight(model, compare){
  const t = model.totals, p = model.prevTotals;
  const noun = model.segment === 'all' ? 'Sessions' : `${model.segmentNoun} sessions`;
  if (!model.available.ga){
    if (model.available.gsc) return perfInsight(t, compare ? p : null, 'Your site');
    return { tone:'neutral', text:`${FMT.count(t.calls)} calls came in.` };
  }
  if (!compare || !p.sessions) return { tone:'neutral', text:`${FMT.count(t.sessions)} ${noun.charAt(0).toLowerCase()}${noun.slice(1)} led to ${FMT.credit(t.keyEvents)} key events.` };
  const events = (t.keyEvents - p.keyEvents) / (p.keyEvents || 1), sessions = (t.sessions - p.sessions) / p.sessions;
  const joined = Math.sign(Math.round(events * 50)) * Math.sign(Math.round(sessions * 50)) < 0 ? 'but' : 'and';
  const second = changePhrase('key events', t.keyEvents, p.keyEvents);
  return { tone: toneOf(p.keyEvents ? t.keyEvents : t.sessions, p.keyEvents || p.sessions), text:`${changePhrase(noun, t.sessions, p.sessions)}${second ? `, ${joined} ${second}` : ''}.` };
}
function blendRenderAll(){
  const model = BLEND.data;
  const host = $('blendSections');
  if (!model || !host) return;
  const compare = BLEND.compare && !!model.prevRange;
  const t = model.totals, p = model.prevTotals;
  const prevAxis = compare ? blendDateAxis(model.prevRange) : [];
  const line = (key, label, colour, format=FMT.count) => ({ label, colour, format, axisFormat:compactAxis,
    values: alignDaily(model.daily[key], model.axis),
    prev: compare && model.dailyPrev?.[key]?.size ? alignDaily(model.dailyPrev[key], model.axis.map((_, i) => prevAxis[i])) : null });
  const all = {
    impressions: line('impressions', 'Impressions', SRC_COLOUR.gsc), clicks: line('clicks', 'Search clicks', SRC_COLOUR.gsc),
    sessions: line('sessions', model.segment === 'all' ? 'Sessions' : `${model.segmentNoun} sessions`, SRC_COLOUR.ga),
    keyEvents: line('keyEvents', 'Key events', SRC_COLOUR.ga, FMT.credit),
    calls: line('calls', model.segment === 'all' ? 'Calls' : 'Calls from every source', SRC_COLOUR.cr)
  };
  const series = Object.fromEntries(Object.entries(all).filter(([key]) => model.daily[key]?.size));
  const share = (part, whole) => whole ? `${(part / whole * 100).toFixed(part / whole < 0.1 ? 1 : 0)}%` : '0%';
  const tile = (key, src, label, sub, format=FMT.count) => model.available[src]
    ? { key, label, value:format(t[key]), colour:SRC_COLOUR[src], sub, spark: series[key]?.values,
        delta: compare ? KIT.change(t[key], p[key]) : null, was: compare ? format(p[key]) : '' }
    : { key, label, value:'—', colour:SRC_COLOUR[src], off:true, sub: src === 'cr' ? 'Connect CallRail in Settings' : src === 'ga' ? 'Choose a GA4 property' : 'Choose a property', nav: src === 'cr' ? 'navSettings' : '' };
  // The label has to describe what the number counts: when the scoped request
  // failed the figure covers every key event, not the selected ones.
  const scoped = model.ga.keyTotalsBasis !== 'fallback' && model.ga.selectedEvents.length;
  const prefix = model.segment === 'all' ? '' : `${model.segmentNoun} `;
  const tabs = [blendTrafficTab(model, compare), blendEventsTab(model, compare), blendCallsTab(model, compare), blendSearchTab(model, compare)];
  const lead = model.available.ga ? [tabs[0], COLUMN.sessions] : model.available.gsc ? [tabs[3], COLUMN.clicks] : [tabs[2], COLUMN.calls];
  KIT.render(host, {
    id:'blend', flow:true, metric: series.sessions ? 'sessions' : series.clicks ? 'clicks' : 'calls',
    file:`blended-${model.range.start}-${model.range.end}`,
    context: periodText(model.range, compare && model.prevRange),
    insight: blendInsight(model, compare),
    highlights: topMoves(lead[0].key, lead[0].rows, lead[1]),
    tiles: [
      tile('impressions', 'gsc', 'Impressions', 'in Google Search'),
      tile('clicks', 'gsc', 'Search clicks', `${share(t.clicks, t.impressions)} of impressions`),
      tile('sessions', 'ga', `${prefix}sessions`.replace(/^s/, 'S'), model.segment === 'all' ? 'all traffic' : `${share(t.sessions, t.sessionsAll)} of all sessions`),
      tile('keyEvents', 'ga', 'Key events', `${share(t.keyEvents, t.sessions)} of sessions${scoped ? '' : ' · all events'}`, FMT.credit),
      // CallRail's daily figures cover every source, so a card about one kind of
      // traffic leaves its line out. The chart shows it under its own name.
      Object.assign(tile('calls', 'cr', `${prefix}calls`.replace(/^c/, 'C'), t.calls ? `${share(t.missed, t.calls)} missed` : 'none in this range'),
        model.segment === 'all' ? {} : { spark:null })
    ],
    chart: { axis:model.axis, series },
    explorer: { tabs }
  });
}
// The four tabs share one card, so a filter inside it redraws the report.
function blendRenderSourceSummary(state){
  const sources = [['gsc', state.gsc.on], ['ga', state.ga.on], ['cr', state.cr.on]];
  const on = sources.filter(([, connected]) => connected).length;
  if ($('blendSourceDots')) $('blendSourceDots').innerHTML = sources.map(([key, connected]) => `<i class="${connected ? 'is-on' : ''}" style="--c:${SRC_COLOUR[key]}"></i>`).join('');
  if ($('blendSourceCount')) $('blendSourceCount').textContent = on ? `${on} of 3 sources` : 'Choose sources';
}

/* ---------- Command Centre inline source selectors ---------- */
function blendOptionList(items, current){
  return items.map(item => `<option value="${escapeHtml(item.value)}" ${String(item.value) === String(current) ? 'selected' : ''}>${escapeHtml(item.label)}</option>`).join('');
}
function blendSourceField({ id, src, label, options, current, disabled, emptyLabel, placeholder, on }){
  const meta = BLEND_SRC[src];
  return `
    <label class="blend-src ${on ? 'is-on' : 'is-off'}">
      <span class="blend-src__label">
        <i class="blend-dot ${meta.cls}" aria-hidden="true"></i>
        <span class="blend-src__name" title="${escapeHtml(label)}">${escapeHtml(label)}</span>
        <b class="blend-src__state">${on ? 'Connected' : 'Not set'}</b>
      </span>
      <select id="${escapeHtml(id)}" ${disabled ? 'disabled' : ''}>
        ${placeholder ? `<option value="">${escapeHtml(disabled ? emptyLabel : placeholder)}</option>` : ''}
        ${blendOptionList(options, current)}
      </select>
    </label>
  `;
}
function blendRenderSelectors(){
  const host = $('blendSources');
  if (!host) return;
  const state = blendConnectorState();
  blendRenderSourceSummary(state);

  const siteOptions = Array.from($('sites')?.options || []).map(option => ({
    value: option.value,
    label: String(option.textContent || option.value || '').replace(/\s{2,}/g, ' ').replace(/\s*\(site\w+\)\s*$/, '').trim()
  }));
  const gaOptions = (GA.props || []).map(item => ({ value: item.id, label: String(item.displayName || item.id || '') }));
  const crAccounts = Array.from($('crAccount')?.options || []).map(option => ({
    value: option.value, label: String(option.textContent || option.value || '').replace(/\s*•.*$/, '').trim()
  }));
  const crCompanies = Array.from($('crCompany')?.options || []).map(option => ({
    value: option.value, label: String(option.textContent || option.value || '')
  }));

  const events = state.ga.propertyId ? gaGetCurrentKeyEvents(state.ga.propertyId) : [];
  const selectedEvents = new Set(state.ga.keyEvents || []);
  const activeCount = selectedEvents.size || events.length;

  redraw(host, `
    <div class="blend-src-grid">
      ${blendSourceField({ id:'blendSite', src:'gsc', label:'Search Console', options:siteOptions,
        current:$('sites')?.value || '', disabled:!siteOptions.length,
        emptyLabel:'Sign in to load', placeholder:'Select property', on:state.gsc.on })}
      ${blendSourceField({ id:'blendGaProp', src:'ga', label:'GA4 property', options:gaOptions,
        current:state.ga.propertyId, disabled:!gaOptions.length,
        emptyLabel:'Sign in to load', placeholder:'Select property', on:state.ga.on })}
      ${blendSourceField({ id:'blendCrAccount', src:'cr', label:'CallRail account', options:crAccounts,
        current:state.cr.accountId, disabled:!crAccounts.length,
        emptyLabel:'Add key in Settings', placeholder:'Select account', on:state.cr.on })}
      ${blendSourceField({ id:'blendCrCompany', src:'cr', label:'CallRail company', options:crCompanies,
        current:state.cr.companyId, disabled:!crCompanies.length,
        emptyLabel:'Pick an account first', placeholder:'', on:!!state.cr.accountId })}
    </div>

    ${state.ga.propertyId && events.length ? `
      <details class="blend-events" ${BLEND.eventsOpen ? 'open' : ''}>
        <summary>
          <span><i class="blend-dot src-ga" aria-hidden="true"></i>Key events</span>
          <span class="blend-events__count">${escapeHtml(formatMetricValue(activeCount))} of ${escapeHtml(formatMetricValue(events.length))} selected</span>
        </summary>
        <div class="blend-events__body">
          <div class="blend-events__actions">
            <button type="button" class="blend-mini" data-blend-events="all">Select all</button>
            <button type="button" class="blend-mini" data-blend-events="none">Clear</button>
          </div>
          <div class="blend-chiprow" id="blendEventChips">
            ${events.map(item => `
              <button type="button" class="blend-chip ${selectedEvents.size === 0 || selectedEvents.has(item.eventName) ? 'is-on' : ''}" data-blend-event="${escapeHtml(item.eventName)}">
                <span>${escapeHtml(item.eventName)}</span>
              </button>
            `).join('')}
          </div>
        </div>
      </details>
    ` : ''}
  `);
}
async function blendApplySite(value){
  const select = $('sites');
  if (!select) return;
  if (value) return setSelectedSite(value, 'manual');
  select.value = value;
  syncSitePickerLabel();
  setEnabled();
}
async function blendApplyGaProperty(value){
  if (typeof gaSetSelectedProperty === 'function'){
    try { await gaSetSelectedProperty(value); } catch(_){}
  } else if ($('gaProps')){
    $('gaProps').value = value;
  }
  await blendEnsureKeyEvents();
}
async function blendApplyCrAccount(value){
  const select = $('crAccount');
  if (!select) return;
  select.value = value;
  // Chosen from the blended report, so no change event fires on the CallRail
  // panel's own select. Record it the same way the GA4 property does.
  if (typeof sessionSelectionRecord === 'function') sessionSelectionRecord('crAccount', value);
  if (typeof crLoadCompanies === 'function'){
    try { await crLoadCompanies(); } catch(_){}
  }
}
function blendToggleEvent(eventName){
  const propertyId = gaCurrentPropertyId();
  if (!propertyId) return;
  const available = gaGetCurrentKeyEvents(propertyId).map(item => item.eventName);
  // Without the loaded list there is nothing to seed "all" from, and the click
  // would store a single event - turning a deselect into "show only this one",
  // which reads as the card emptying out. Do nothing until the list is there.
  if (!available.length) return;
  const current = new Set(gaGetSelectedKeyEvents(propertyId));
  // An empty stored selection means "all", so the first click has to start from
  // the full list or deselecting one event would look like selecting one.
  if (!current.size) available.forEach(name => current.add(name));
  // Clearing the last one means "all" again rather than "none", which would
  // otherwise render an empty card with no way back.
  if (current.size === 1 && current.has(eventName)){
    GA.keyEventSelections[propertyId] = [];
    void gaSetStored({ [GA_STORAGE_KEYS.selections]: GA.keyEventSelections });
    return;
  }
  if (current.has(eventName)) current.delete(eventName);
  else current.add(eventName);
  GA.keyEventSelections[propertyId] = Array.from(current);
  void gaSetStored({ [GA_STORAGE_KEYS.selections]: GA.keyEventSelections });
}
function blendSetAllEvents(mode){
  const propertyId = gaCurrentPropertyId();
  if (!propertyId) return;
  const available = gaGetCurrentKeyEvents(propertyId).map(item => item.eventName);
  GA.keyEventSelections[propertyId] = mode === 'all' ? available.slice() : [];
  void gaSetStored({ [GA_STORAGE_KEYS.selections]: GA.keyEventSelections });
}

/* ---------- channel filter for the key-events table ---------- */
function blendChannelOptions(model){
  const set = new Set();
  // Prefer the channels the key-event rows actually carry. Those come from the
  // attributed dimension, which does not always produce the same set of names as
  // the session-scoped trend — "Unassigned" in particular shows up under
  // attribution and never in the session channel group.
  (model?.ga?.byChannel || []).forEach(row => {
    const name = row.dims?.[1] || '';
    if (name) set.add(name);
  });
  if (!set.size) (model?.ga?.channels || []).forEach(name => { if (name) set.add(name); });
  return Array.from(set).sort();
}

/* ---------- session restore ---------- */
async function blendPersist(){
  if (!BLEND.data) return;
  const model = BLEND.data;
  await sessionSet(SESSION_KEYS.blend, {
    savedAt: Date.now(),
    rangeMode: $('blendRange')?.value || '',
    range: model.range,
    prevRange: model.prevRange,
    compare: BLEND.compare,
    filters: Object.assign({}, BLEND.filters, {
      keyChannels: BLEND.filters.keyChannels ? Array.from(BLEND.filters.keyChannels) : null
    }),
    model: Object.assign({}, model, { daily: sessionPackMaps(model.daily), dailyPrev: sessionPackMaps(model.dailyPrev) })
  });
}
async function blendRestore(){
  await REPORT_VIEWS_READY;
  const saved = await sessionGet(SESSION_KEYS.blend);
  if (!saved?.model || BLEND.data || BLEND.loading) return false;
  try{
    if (!saved.model.dataState || normalizeGscDataState(saved.model.dataState) !== currentGscDataState()) return false;
    BLEND.compare = !!saved.compare;
    const filters = Object.assign({}, saved.filters || {});
    filters.keyChannels = Array.isArray(filters.keyChannels) ? new Set(filters.keyChannels) : null;
    BLEND.filters = Object.assign(BLEND.filters, filters);
    BLEND.data = Object.assign({}, saved.model, { daily: sessionUnpackMaps(saved.model.daily), dailyPrev: sessionUnpackMaps(saved.model.dailyPrev) });
    BLEND.range = saved.range || null;

    restoreRangeMode('blendRange', 'blendStart', 'blendEnd', saved.rangeMode, saved.range);
    const compareEl = $('blendCompare');
    if (compareEl) compareEl.checked = BLEND.compare;

    blendRenderAll();
    setCacheNote('blendCacheStatus', { source:'cache', fetchedAt: saved.savedAt }, {
      cached: 'Restored from this browser session'
    });
    return true;
  }catch(_){
    return false;
  }
}

/* ---------- orchestration ---------- */
const BLEND_BUTTONS = ['blendRun', 'blendRefresh'];
const blendRun = latestOnly(
  () => controlSignature(['sites','gaProps','crAccount','crCompany','blendRange','blendStart','blendEnd','blendCompare'],
    [BLEND.filters.gaDim, BLEND.filters.gscDim, BLEND.filters.crGroup, GA.keyEventSelections[gaCurrentPropertyId()] || []]),
  async options => {
    // Feedback first: the key-event list below can itself take a while.
    BLEND.loading = true;
    setReportBusy(BLEND_BUTTONS, true);
    try{ await blendRunNow(options); }
    finally{
      BLEND.loading = false;
      setReportBusy(BLEND_BUTTONS, false);
    }
  }
);
async function blendRunNow({ forceRefresh=false } = {}){
  const epoch = REPORT_EPOCH;
  renderReportLoading('blendResult', forceRefresh ? 'Refreshing every connected source…' : 'Pulling Search Console, GA4 and CallRail…');
  await blendEnsureKeyEvents();
  if (epoch !== REPORT_EPOCH) return;
  blendRenderConnectors();
  blendRenderSelectors();
  const state = blendConnectorState();
  if (!state.gsc.on && !state.ga.on && !state.cr.on){
    renderHtml('blendResult', statusCard('Choose at least one source, then run the report.'));
    if ($('blendSourcePop')) $('blendSourcePop').open = true;
    return;
  }

  const settings = RUN_SETTINGS.blendRun();
  try{
    const raw = await blendFetchAll({ forceRefresh });
    if (epoch !== REPORT_EPOCH) return;
    const attempted = [
      raw._state?.gsc?.on ? raw.gscTrend : null,
      raw._state?.ga?.on ? raw.gaTrend : null,
      raw._state?.cr?.on ? raw.crBreak : null
    ].filter(Boolean);
    if (attempted.length && attempted.every(result => !result.ok)){
      throw apiErrorFromResponse(attempted[0], 'Connected sources could not be loaded.');
    }
    BLEND.raw = raw;
    BLEND.data = blendShape(raw);
    const results = Object.entries(raw).filter(([name]) => !name.startsWith('_')).map(([, result]) => result);
    renderHtml('blendResult', reportNotice(results, 'blendRefresh'));
    blendRenderAll();
    markSettingsShown('blendRun', settings);
    void blendPersist();
    setCacheNote('blendCacheStatus', combineCacheMeta(results.map(result => result?.cache)), {
      network: 'Blended report refreshed',
      cached: 'Cached blended report',
      mixed: 'Blended report updated',
      stale: 'A source could not be reached. Showing its last figures'
    });
  }catch(e){
    if (epoch === REPORT_EPOCH) renderApiError('blendResult', e, 'blendRefresh');
  }
}
async function blendEnsureSources(){
  // The blended panel is the landing tab, so the GA4 and CallRail pickers may
  // never have been opened. Initialise them here or their columns come back
  // empty and the report looks broken rather than unconfigured.
  const tasks = [];
  if (typeof loadGaPropsOnce === 'function' && !(GA.props || []).length){
    tasks.push(loadGaPropsOnce().catch(() => {}));
  }
  tasks.push(crEnsureInit().catch(() => {}));
  await Promise.all(tasks.map(task => task.then(blendRenderSelectors)));
  await blendEnsureKeyEvents();
  blendRenderConnectors();
  blendRenderSelectors();
}
async function blendEnsureKeyEvents(){
  // gaGetSelectedKeyEvents() validates the saved selection against the list of
  // events loaded for the property. Without that list the selection is silently
  // discarded and the report falls back to every key event, so load it first.
  const propertyId = typeof gaCurrentPropertyId === 'function' ? gaCurrentPropertyId() : '';
  if (!propertyId) return;
  if ((GA.keyEventsByProperty?.[propertyId] || []).length) return;
  if (typeof gaLoadKeyEvents !== 'function') return;
  try { await gaLoadKeyEvents(propertyId); } catch(_) { /* selection stays unfiltered */ }
}
function mountBlend(){
  on('blendRun', 'click', () => { void blendRun(); });
  on('blendRefresh', 'click', () => { void blendRun({ forceRefresh:true }); });
  on('blendRange', 'change', () => {
    const custom = $('blendRange')?.value === 'custom';
    setDateRangeMode('blendRange', 'blendStart', custom, { open:custom });
    // Changing the range no longer refetches; press Run.
  });
  /* Nothing re-fetches on a control change; Run and the refresh icon are the
     only things that spend API quota. */

  // Delegated: inline handlers are blocked by the extension CSP.
  const sections = $('blendSections');
  sections?.addEventListener('click', event => {
    const channel = event.target?.closest?.('[data-blend-channel]')?.getAttribute('data-blend-channel');
    if (channel != null){
      if (!BLEND.filters.keyChannels) BLEND.filters.keyChannels = new Set();
      const set = BLEND.filters.keyChannels;
      if (set.has(channel)) set.delete(channel);
      else set.add(channel);
      blendRenderAll();
      void blendPersist();
      return;
    }
  });
  sections?.addEventListener('change', event => {
    const filter = event.target?.getAttribute?.('data-blend-filter');
    if (!filter) return;
    BLEND.filters[filter] = event.target.value;
    // A different dimension is a different request.
    void blendRun();
  });

  $('blendConnectors')?.addEventListener('click', event => {
    const nav = event.target?.closest?.('[data-blend-nav]')?.getAttribute('data-blend-nav');
    if (nav) $(nav)?.click();
  });

  const sources = $('blendSources');
  sources?.addEventListener('change', async event => {
    const id = event.target?.id;
    if (id === 'blendSite') await blendApplySite(event.target.value);
    else if (id === 'blendGaProp') await blendApplyGaProperty(event.target.value);
    else if (id === 'blendCrAccount') await blendApplyCrAccount(event.target.value);
    else if (id === 'blendCrCompany' && $('crCompany')){
      $('crCompany').value = event.target.value;
      if (typeof sessionSelectionRecord === 'function') sessionSelectionRecord('crCompany', event.target.value);
    }
    else return;
    blendRenderConnectors();
    blendRenderSelectors();
  });
  sources?.addEventListener('toggle', event => {
    if (event.target?.tagName === 'DETAILS') BLEND.eventsOpen = event.target.open;
  }, true);
  sources?.addEventListener('click', event => {
    const eventName = event.target?.closest?.('[data-blend-event]')?.getAttribute('data-blend-event');
    if (eventName){
      blendToggleEvent(eventName);
      blendRenderSelectors();
      return;
    }
    const bulk = event.target?.closest?.('[data-blend-events]')?.getAttribute('data-blend-events');
    if (bulk){
      blendSetAllEvents(bulk);
      blendRenderSelectors();
    }
  });

  blendRenderConnectors();
  blendRenderSelectors();
  void blendRestore();
}

/* ========================================================================== 
   DIRECT GOOGLE ADS + MERCHANT API · 0.8.4
   Both panels use the extension's existing Google OAuth account. Ads access
   follows the OAuth client's Cloud project; no MCP, proxy or token header.
   ========================================================================== */
const DIRECT_MARKETING = {
  googleIdentity:'',
  generation:0,
  loaded:{ ads:false, merchant:false },
  loading:{ ads:false, merchant:false }
};
const ADS_UI = createAdsUI({ request:directMarketingRequest, escape:escapeHtml, kit:KIT, getIdentity:()=>DIRECT_MARKETING.googleIdentity, store:{ get:sessionGet, set:sessionSet, clear:sessionClear } });
const GBP_UI = createGbpUI({ request:directMarketingRequest, escape:escapeHtml, kit:KIT, getClient:wsActive, getIdentity:()=>DIRECT_MARKETING.googleIdentity });

function directMarketingDates(rangeId, startId, endId, { ignoreCustom=false } = {}){
  if (!ignoreCustom && $(rangeId)?.value === 'custom'){
    const startDate = $(startId)?.value || '';
    const endDate = $(endId)?.value || '';
    if (!startDate || !endDate) throw new Error('Choose a start and end date in the calendar.');
    return { startDate, endDate };
  }
  const selectedDays = Number($(rangeId)?.value);
  const days = Number.isFinite(selectedDays) && selectedDays > 0 ? selectedDays : 30;
  const end = new Date();
  end.setDate(end.getDate() - 1);
  const start = new Date(end);
  start.setDate(start.getDate() - days + 1);
  return { startDate:dateRangeIso(start), endDate:dateRangeIso(end) };
}
function directMarketingFlatten(value, prefix='', out={}, depth=0){
  if (depth > 3 || value == null){ if (prefix) out[prefix] = value; return out; }
  if (Array.isArray(value)){ out[prefix || 'value'] = value.map(item => typeof item === 'object' ? JSON.stringify(item) : item).join(', '); return out; }
  if (typeof value !== 'object'){ out[prefix || 'value'] = value; return out; }
  Object.entries(value).forEach(([key, child]) => {
    const next = prefix ? `${prefix}.${key}` : key;
    if (child && typeof child === 'object' && !Array.isArray(child)) directMarketingFlatten(child, next, out, depth + 1);
    else if (Array.isArray(child)) out[next] = child.map(item => typeof item === 'object' ? JSON.stringify(item) : item).join(', ');
    else out[next] = child;
  });
  return out;
}
function directMarketingValue(key, value){
  if (value == null || value === '') return '—';
  const lower = String(key || '').toLowerCase();
  const numeric = Number(value);
  if (Number.isFinite(numeric) && /(?:costmicros|averagecpc|costperconversion|amountmicros)$/.test(lower)) return (numeric / 1000000).toLocaleString(undefined, { maximumFractionDigits:2 });
  if (Number.isFinite(numeric) && /(?:ctr|rate)$/.test(lower)) return `${(numeric * 100).toFixed(2)}%`;
  if (typeof value === 'number') return value.toLocaleString();
  return String(value);
}
function directMarketingRender(targetId, rows, title){
  const flatRows = (rows || []).map(row => directMarketingFlatten(row));
  if (!flatRows.length) return renderHtml(targetId, statusCard(`No ${title.toLowerCase()} data was returned for this selection.`));
  const keys = [];
  flatRows.slice(0, 25).forEach(row => Object.keys(row).forEach(key => { if (!keys.includes(key) && keys.length < 10) keys.push(key); }));
  const head = keys.map(key => `<th>${escapeHtml(toTitleCase(key.split('.').pop().replace(/([a-z])([A-Z])/g,'$1 $2').replace(/_/g,' ')))}</th>`).join('');
  const body = flatRows.map(row => `<tr>${keys.map(key => `<td>${escapeHtml(directMarketingValue(key, row[key]))}</td>`).join('')}</tr>`).join('');
  renderHtml(targetId, `<section class="blend-section"><div class="blend-section__head"><div><h4>${escapeHtml(title)}</h4><p>${flatRows.length.toLocaleString()} row${flatRows.length === 1 ? '' : 's'}</p></div></div><div class="blend-table-shell"><table class="blend-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div></section>`);
}
async function directMarketingRequest(type, payload={}){
  const response = await send({ type, ...payload });
  if (!response?.ok) throw apiErrorFromResponse(response, 'Google API request failed.');
  return response.data;
}
function directMarketingFillAccounts(kind, items){
  const isAds = kind === 'ads';
  const select = $(isAds ? 'adsCustomer' : 'merchantAccount');
  if (!select) return;
  const previous = select.value;
  const options = (items || []).map(item => {
    if (isAds){
      const id = String(item?.customerId || item?.resourceName || '').replace(/\D/g,'');
      const formatted = id.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3');
      return { id, label:id ? `${item?.descriptiveName || 'Google Ads'} · ${formatted}${item?.manager ? ' · Manager' : ''}` : '' };
    }
    const id = String(item?.name || item?.accountId || item?.id || '').replace(/\D/g,'');
    const label = item?.accountName || item?.displayName || item?.name || id;
    return { id, label:id && label !== id ? `${label} · ${id}` : id };
  }).filter(item => item.id);
  select.innerHTML = options.length ? options.map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.label)}</option>`).join('') : '<option value="">No accessible accounts</option>';
  if (options.some(item => item.id === previous)) select.value = previous;
  sessionSelectionApply?.(select.id);
}
async function directMarketingEnsureAccounts(kind, force=false){
  if (DIRECT_MARKETING.loading[kind] || (DIRECT_MARKETING.loaded[kind] && !force)) return;
  const isAds = kind === 'ads';
  const status = $(isAds ? 'adsStatus' : 'merchantStatus');
  DIRECT_MARKETING.loading[kind] = true;
  const generation = DIRECT_MARKETING.generation;
  if (status) status.textContent = 'Loading accessible accounts…';
  try{
    // Reloading accounts is the user asking for the current list, so it skips
    // the cache that serves the panel's ordinary opens.
    const data = await directMarketingRequest(isAds ? 'googleAdsListCustomers' : 'merchantListAccounts', { forceRefresh: !!force });
    if (generation !== DIRECT_MARKETING.generation) return;
    const items = isAds ? (data.customers || data) : data.accounts;
    if (isAds){
      ADS_UI.setAccounts(items);
      sessionSelectionApply('adsCustomer');
      await ADS_UI.accountChanged();
    }else directMarketingFillAccounts(kind, items);
    DIRECT_MARKETING.loaded[kind] = true;
    if (status && (!isAds || data?.warning)) status.textContent = data?.warning || `${(items || []).length} accessible account${(items || []).length === 1 ? '' : 's'}.`;
  }catch(error){
    if (generation !== DIRECT_MARKETING.generation) return;
    if (status) status.textContent = normalizeApiError(error).message;
    renderHtml(isAds ? 'adsResult' : 'merchantResult', statusCardForError(error, { retryTarget:isAds ? 'adsRefreshAccounts' : 'merchantRefreshAccounts' }));
  }finally{ if (generation === DIRECT_MARKETING.generation) DIRECT_MARKETING.loading[kind] = false; }
}
async function directMarketingRunAds(){ await ADS_UI.run(); }
async function directMarketingRunMerchant(){
  const accountId = $('merchantAccount')?.value;
  if (!accountId) return renderHtml('merchantResult', statusCard('Select a Merchant Center account first.'));
  const token = DIRECT_MARKETING.merchantToken = (DIRECT_MARKETING.merchantToken || 0) + 1;
  const epoch = REPORT_EPOCH;
  const superseded = () => token !== DIRECT_MARKETING.merchantToken || epoch !== REPORT_EPOCH;
  setReportBusy(['merchantRun'], true);
  const preset = $('merchantPreset')?.value || 'product_performance';
  const settings = RUN_SETTINGS.merchantRun();
  renderReportLoading('merchantResult', 'Loading Merchant Center report…');
  try{
    const title = $('merchantPreset')?.selectedOptions?.[0]?.textContent || 'Merchant Center';
    const usesDate = ['product_performance','best_sellers','competitive_visibility'].includes(preset);
    const dates = directMarketingDates('merchantRange', 'merchantStart', 'merchantEnd', { ignoreCustom:!usesDate });
    const data = await directMarketingRequest('merchantRunPreset', {
      accountId, preset, ...dates, forceRefresh: true,
      countryCode:String($('merchantCountry')?.value || 'US').trim().toUpperCase(),
      categoryId:String($('merchantCategory')?.value || '166').trim(),
      marketingMethod:$('merchantMethod')?.value || ''
    });
    if (superseded()) return;
    merchantRender(data.rows, title, preset, usesDate ? dates : null);
    markSettingsShown('merchantRun', settings);
    if ($('merchantStatus')) $('merchantStatus').textContent = 'Loaded from Google just now';
  }catch(error){ if (!superseded()) renderApiError('merchantResult', error, 'merchantRun'); }
  finally{ if (token === DIRECT_MARKETING.merchantToken) setReportBusy(['merchantRun'], false); }
}
function directMarketingUpdateMerchantFields(){
  const preset = $('merchantPreset')?.value || 'product_performance';
  const uses = (id, list) => $(id)?.classList.toggle('hidden', !list.includes(preset));
  uses('merchantRangeField', ['product_performance','best_sellers','competitive_visibility']);
  uses('merchantMethodField', ['product_performance','competitive_visibility']);
  uses('merchantCountryField', ['price_competitiveness','best_sellers','competitive_visibility']);
  uses('merchantCategoryField', ['best_sellers','competitive_visibility']);
  const allListings = $('merchantMethod')?.options?.[0];
  if (allListings) allListings.textContent = preset === 'competitive_visibility' ? 'Shopping ads (default)' : 'All listings';
}
const merchantMoney = value => value?.amountMicros === undefined ? null : Number(value.amountMicros) / 1e6;
const merchantWords = value => { const text = String(value || '').replace(/_/g, ' ').toLowerCase(); return text ? text.charAt(0).toUpperCase() + text.slice(1) : ''; };
function merchantCurrency(rows, pick){
  const code = rows.map(pick).find(value => value?.currencyCode)?.currencyCode;
  try { const format = new Intl.NumberFormat(undefined, { style:'currency', currency:code }); return value => format.format(value); }
  catch { return value => Number(value).toLocaleString(undefined, { maximumFractionDigits:2 }); }
}
// Google returns one row per product, country and listing type. Added up, they
// answer "how did this product do".
function merchantGroup(rows, keyOf, labelOf){
  const groups = new Map();
  rows.forEach(row => {
    const key = keyOf(row) || '(not set)';
    const entry = groups.get(key) || { key, label:labelOf(row) || key, clicks:0, impressions:0, conversions:0 };
    entry.clicks += Number(row.clicks || 0); entry.impressions += Number(row.impressions || 0); entry.conversions += Number(row.conversions || 0);
    groups.set(key, entry);
  });
  return Array.from(groups.values(), entry => ({ key:entry.key, label:entry.label, sub:entry.key === entry.label ? '' : entry.key,
    values:{ clicks:entry.clicks, impressions:entry.impressions, ctr:entry.impressions ? entry.clicks / entry.impressions : null, conversions:entry.conversions } }));
}
// Turns one Merchant report into the shared layout, or null for a shape it does
// not know, which then falls back to the plain table.
function merchantSpec(preset, raw){
  const colour = '#1fae5c', count = FMT.count, percent = FMT.percent(1);
  const view = key => raw.map(row => row?.[key]).filter(Boolean);
  const name = row => row.title || row.offerId || row.id;
  const text = (key, label) => ({ key, label, text:true });
  const cut = raw.length >= 250 ? 'Google returned the first 250 rows, so these figures cover those rows only.' : '';
  const products = (rows, columns, primary, extra={}) => Object.assign({ key:'products', label:'Products', heading:'Product', noun:'products', primary, count:rows.length, colour, columns, rows }, extra);

  if (preset === 'product_performance'){
    const rows = view('productPerformanceView');
    if (!rows.length) return null;
    const items = merchantGroup(rows, row => row.offerId || row.title, name);
    const brands = merchantGroup(rows, row => row.brand, row => row.brand);
    const countries = merchantGroup(rows, row => row.customerCountryCode, row => { try { return REGION_NAMES.of(row.customerCountryCode); } catch { return row.customerCountryCode; } });
    const sum = key => items.reduce((total, row) => total + row.values[key], 0);
    const clicks = sum('clicks'), impressions = sum('impressions');
    const hasConversions = rows.some(row => row.conversions != null);
    const top = items.slice().sort((a, b) => b.values.clicks - a.values.clicks);
    const leading = top.slice(0, 5).reduce((total, row) => total + row.values.clicks, 0);
    const columns = [COLUMN.clicks, COLUMN.impressions, COLUMN.ctr, ...(hasConversions ? [{ key:'conversions', label:'Conversions', format:FMT.credit }] : [])];
    const tab = (key, label, heading, noun, list) => ({ key, label, heading, noun, primary:'clicks', count:list.length, colour, columns, rows:list });
    return {
      insight: { tone:'neutral', text: clicks ? items.length > 5 ? `Your top 5 products bring in ${(leading / clicks * 100).toFixed(0)}% of ${count(clicks)} clicks.` : `${count(items.length)} products earned ${count(clicks)} clicks.` : 'These products were shown but not clicked.' },
      tiles: [
        { key:'clicks', label:'Clicks', value:count(clicks) }, { key:'impressions', label:'Impressions', value:count(impressions) },
        { key:'ctr', label:'CTR', value:FMT.percent(2)(impressions ? clicks / impressions : 0) },
        hasConversions ? { key:'conversions', label:'Conversions', value:FMT.credit(sum('conversions')) } : { key:'products', label:'Products', value:count(items.length) }
      ],
      explorer: { tabs: [tab('products', 'Products', 'Product', 'products', items),
        ...(brands.length > 1 ? [tab('brands', 'Brands', 'Brand', 'brands', brands)] : []),
        ...(countries.length > 1 ? [tab('countries', 'Countries', 'Country', 'countries', countries)] : [])] }, note: cut
    };
  }
  if (preset === 'product_status'){
    const rows = view('productView');
    if (!rows.length) return null;
    const money = merchantCurrency(rows, row => row.price);
    const issueName = issue => merchantWords(issue?.type?.code || issue?.type?.canonicalAttribute) || 'Unnamed issue';
    const severity = issue => String(issue?.severity?.aggregatedSeverity || '');
    const state = row => { const all = (row.itemIssues || []).map(severity); return all.includes('DISAPPROVED') ? 'blocked' : all.length ? 'warning' : 'clean'; };
    const items = rows.map((row, index) => ({ key:row.id || row.offerId || String(index), label:name(row), sub:row.brand || '', facet:state(row),
      values:{ issues:(row.itemIssues || []).length, price:merchantMoney(row.price), availability:merchantWords(row.availability), potential:merchantWords(row.clickPotential) },
      facts:[['Issues found', [...new Set((row.itemIssues || []).map(issueName))].join(', ')], ['Offer ID', row.offerId]] }));
    const issues = new Map();
    rows.forEach(row => new Set((row.itemIssues || []).map(issueName)).forEach(label => issues.set(label, (issues.get(label) || 0) + 1)));
    const tally = key => items.filter(item => item.facet === key).length;
    const blocked = tally('blocked'), warned = tally('warning');
    const missing = rows.filter(row => /OUT_OF_STOCK/i.test(row.availability || '')).length;
    return {
      insight: blocked ? { tone:'bad', text:`${count(blocked)} of ${count(rows.length)} products are disapproved and cannot show.` }
        : warned ? { tone:'neutral', text:`No disapprovals. ${count(warned)} of ${count(rows.length)} products have something to improve.` }
          : { tone:'good', text:`All ${count(rows.length)} products are free of issues.` },
      tiles: [{ key:'all', label:'Products checked', value:count(rows.length) }, { key:'blocked', label:'Disapproved', value:count(blocked) }, { key:'warned', label:'With other issues', value:count(warned) }, { key:'stock', label:'Out of stock', value:count(missing) }],
      split: { title:'Product health', note:'Select a group to list it.', tab:'products', parts:[
        { key:'clean', label:'No issues', colour:'#1fae5c', value:tally('clean') }, { key:'warning', label:'Has issues', colour:'#fbb315', ink:'#2b1d00', value:warned }, { key:'blocked', label:'Disapproved', colour:'#dc3c3d', value:blocked }] },
      explorer: { tabs: [
        products(items, [{ key:'issues', label:'Issues', format:count, bar:false, delta:{ better:'down' } }, { key:'price', label:'Price', format:money, sum:false }, text('availability', 'Availability'), text('potential', 'Click potential')], 'issues'),
        ...(issues.size ? [{ key:'issues', label:'Issues', heading:'Issue', noun:'issues', primary:'products', count:issues.size, colour:'#fbb315', columns:[{ key:'products', label:'Products', format:count, sum:false }],
          rows:Array.from(issues, ([label, value]) => ({ key:label, label, values:{ products:value } })) }] : [])] }, note: cut
    };
  }
  if (preset === 'price_competitiveness'){
    const rows = view('priceCompetitivenessProductView');
    if (!rows.length) return null;
    const money = merchantCurrency(rows, row => row.price);
    const items = rows.map((row, index) => {
      const price = merchantMoney(row.price), benchmark = merchantMoney(row.benchmarkPrice);
      const gap = price !== null && benchmark ? (price - benchmark) / benchmark : null;
      return { key:row.id || row.offerId || String(index), label:name(row), sub:row.brand || '', facet: gap === null ? '' : gap > 0.01 ? 'above' : gap < -0.01 ? 'below' : 'level', values:{ price, benchmark, gap } };
    });
    const tally = key => items.filter(item => item.facet === key).length;
    const above = tally('above'), known = items.filter(item => item.facet).length;
    return {
      insight: { tone: above > known / 2 ? 'bad' : 'good', text: known ? `${count(above)} of ${count(known)} products cost more than the market benchmark.` : 'Google has no benchmark price for these products yet.' },
      tiles: [{ key:'known', label:'With a benchmark', value:count(known) }, { key:'above', label:'Priced above', value:count(above) }, { key:'level', label:'About the same', value:count(tally('level')) }, { key:'below', label:'Priced below', value:count(tally('below')) }],
      split: { title:'Your price against the benchmark', note:'Within 1% counts as the same.', tab:'products', parts:[
        { key:'below', label:'Below', colour:'#1fae5c', value:tally('below') }, { key:'level', label:'Same', colour:'#7d8f85', value:tally('level') }, { key:'above', label:'Above', colour:'#c9871f', value:above }] },
      explorer: { tabs:[products(items, [{ key:'gap', label:'Difference', format:value => `${value > 0 ? '+' : ''}${percent(value)}`, sum:false, bar:false }, { key:'price', label:'Your price', format:money, sum:false }, { key:'benchmark', label:'Benchmark', format:money, sum:false }], 'gap')] }, note: cut
    };
  }
  if (preset === 'price_insights'){
    const rows = view('priceInsightsProductView');
    if (!rows.length) return null;
    const money = merchantCurrency(rows, row => row.price);
    const number = value => value === undefined || value === null ? null : Number(value);
    const items = rows.map((row, index) => ({ key:row.id || row.offerId || String(index), label:name(row), sub:row.brand || '', facet:String(row.effectiveness || ''),
      values:{ clicks:number(row.predictedClicksChangeFraction), price:merchantMoney(row.price), suggested:merchantMoney(row.suggestedPrice), conversions:number(row.predictedConversionsChangeFraction), effect:merchantWords(row.effectiveness) } }));
    const tally = key => items.filter(item => item.facet === key).length;
    const signed = value => `${value > 0 ? '+' : ''}${percent(value)}`;
    return {
      insight: { tone:'neutral', text: tally('HIGH') ? `${count(tally('HIGH'))} products are likely to gain the most from Google's suggested price.` : `Google suggests a new price for ${count(items.length)} products.` },
      tiles: [{ key:'all', label:'Suggestions', value:count(items.length) }, { key:'high', label:'High effect', value:count(tally('HIGH')) }, { key:'medium', label:'Medium effect', value:count(tally('MEDIUM')) }, { key:'low', label:'Low effect', value:count(tally('LOW')) }],
      split: { title:'Expected effect', note:'Select a group to list it.', tab:'products', parts:[['HIGH', 'High', '#6fdc98', '#062a14'], ['MEDIUM', 'Medium', '#39b86a', '#062a14'], ['LOW', 'Low', '#1c6b3e', '#fff']].map(([key, label, shade, ink]) => ({ key, label, colour:shade, ink, value:tally(key) })) },
      explorer: { tabs:[products(items, [{ key:'clicks', label:'Clicks', format:signed, sum:false, bar:false }, { key:'price', label:'Price now', format:money, sum:false }, { key:'suggested', label:'Suggested', format:money, sum:false }, { key:'conversions', label:'Conversions', format:signed, sum:false, bar:false }], 'clicks', { note:'Clicks and conversions are the change Google predicts.' })] }, note: cut
    };
  }
  if (preset === 'best_sellers'){
    const rows = view('bestSellersProductClusterView');
    if (!rows.length) return null;
    const owned = row => /IN_STOCK/i.test(row.inventoryStatus || '') ? 'stocked' : /OUT_OF_STOCK/i.test(row.inventoryStatus || '') ? 'out' : 'missing';
    const items = rows.map((row, index) => ({ key:`${row.rank}-${index}`, label:row.title || 'Untitled product', sub:row.brand || '', facet:owned(row),
      values:{ rank:Number(row.rank) || null, demand:merchantWords(row.relativeDemand), stock:{ stocked:'In stock', out:'Out of stock', missing:'Not sold by you' }[owned(row)] },
      prev: Number(row.previousRank) ? { rank:Number(row.previousRank) } : null }));
    const tally = key => items.filter(item => item.facet === key).length;
    return {
      insight: { tone: tally('missing') ? 'neutral' : 'good', text:`You stock ${count(tally('stocked'))} of the ${count(items.length)} best sellers in this category.` },
      tiles: [{ key:'all', label:'Best sellers', value:count(items.length) }, { key:'in', label:'You stock', value:count(tally('stocked')) }, { key:'out', label:'Out of stock', value:count(tally('out')) }, { key:'gap', label:'Not sold by you', value:count(tally('missing')) }],
      split: { title:'Do you sell them?', note:'Select a group to list it.', tab:'products', parts:[{ key:'stocked', label:'In stock', colour:'#1fae5c', value:tally('stocked') }, { key:'out', label:'Out of stock', colour:'#fbb315', ink:'#2b1d00', value:tally('out') }, { key:'missing', label:'Not sold by you', colour:'#7d8f85', value:tally('missing') }] },
      explorer: { tabs:[products(items.map(item => Object.assign(item, { prev:item.prev })), [{ key:'rank', label:'Rank', format:count, sum:false, bar:false, delta:{ type:'absolute', digits:0, better:'down' } }, text('demand', 'Demand'), text('stock', 'Your stock')], '', { limit:12 })] }, note: cut
    };
  }
  if (preset === 'competitive_visibility'){
    const rows = view('competitiveVisibilityCompetitorView');
    if (!rows.length) return null;
    const rate = value => value === undefined || value === null ? null : Number(value);
    const mine = rows.find(row => row.isYourDomain);
    const items = rows.map((row, index) => ({ key:`${row.domain}-${index}`, label:row.domain || '(not set)', sub:row.isYourDomain ? 'Your domain' : '',
      values:{ visibility:rate(row.relativeVisibility), overlap:rate(row.pageOverlapRate), higher:rate(row.higherPositionRate), rank:Number(row.rank) || null } }));
    return {
      insight: { tone:'neutral', text: mine?.rank ? `You rank ${count(mine.rank)} for visibility among ${count(rows.length)} stores.` : `${count(rows.length)} stores compete with you in this category.` },
      tiles: [{ key:'rank', label:'Your rank', value:mine?.rank ? count(mine.rank) : '—' }, { key:'visibility', label:'Your visibility', value:mine && rate(mine.relativeVisibility) !== null ? percent(mine.relativeVisibility) : '—' }, { key:'stores', label:'Stores compared', value:count(rows.length) }],
      explorer: { tabs:[{ key:'stores', label:'Stores', heading:'Store', noun:'stores', primary:'visibility', count:rows.length, colour, limit:12, rows:items,
        columns:[{ key:'visibility', label:'Visibility', format:percent, sum:false }, { key:'overlap', label:'Page overlap', format:percent, sum:false }, { key:'higher', label:'Above you', format:percent, sum:false }, { key:'rank', label:'Rank', format:count, sum:false, bar:false }],
        note:'Visibility is relative to your own. Page overlap is how often both stores appeared together.' }] }, note: cut
    };
  }
  return null;
}
function merchantRender(rows, title, preset, dates){
  const host = $('merchantReport');
  const spec = rows?.length ? merchantSpec(preset, rows) : null;
  if (!spec){ host.innerHTML = ''; return directMarketingRender('merchantResult', rows, title); }
  renderHtml('merchantResult', '');
  spec.tiles.forEach(tile => { tile.colour = SRC_COLOUR.gsc; });
  if (spec.note) spec.explorer.tabs[0].note = [spec.explorer.tabs[0].note, spec.note].filter(Boolean).join(' ');
  const account = $('merchantAccount')?.selectedOptions?.[0]?.textContent || '';
  KIT.render(host, Object.assign({ id:`merchant-${preset}`, file:`merchant-${preset}`,
    context:[title, account, dates ? dateSpan({ start:dates.startDate, end:dates.endDate }) : ''].filter(Boolean).join(' · ') }, spec));
}
const adsDigits = value => String(value || '').replace(/\D/g, '');
let ADS_MANAGER_ID = '';
function renderAdsSetting(error = ''){
  const input = $('adsLoginCustomerId');
  if (!input) return;
  const typed = adsDigits(input.value);
  $('adsDisconnect').hidden = !ADS_MANAGER_ID;
  $('adsSaveConfig').disabled = typed === ADS_MANAGER_ID;
  const note = $('adsApiStatus');
  note.textContent = error || (ADS_MANAGER_ID
    ? 'Client accounts open through this manager account. Kept until you close the browser.'
    : 'Only for opening client accounts through a manager (MCC).');
  note.classList.toggle('is-bad', !!error);
}
async function directMarketingHydrateAdsConfig(){
  const response = await send({ type:'googleAdsGetConfig' }).catch(() => null);
  ADS_MANAGER_ID = adsDigits(response?.data?.loginCustomerId);
  if ($('adsLoginCustomerId')) $('adsLoginCustomerId').value = ADS_MANAGER_ID.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3');
  renderAdsSetting();
}
function mountDirectMarketing(){
  ADS_UI.mount();
  GBP_UI.mount();
  document.addEventListener('gbp-map-client', async event => {
    const client = WS.list.find(item => item.id === event.detail.clientId);
    if (!client) return;
    client.gbpLocationNames = event.detail.names;
    client.gbpGoogleIdentity = DIRECT_MARKETING.googleIdentity;
    await wsPersist();
    wsRender();
    GBP_UI.applyClient(client);
  });
  on('adsRefreshAccounts','click', () => { DIRECT_MARKETING.loaded.ads = false; void directMarketingEnsureAccounts('ads', true); });
  on('merchantRefreshAccounts','click', () => { DIRECT_MARKETING.loaded.merchant = false; void directMarketingEnsureAccounts('merchant', true); });
  on('adsRun','click', () => { void directMarketingRunAds(); });
  on('merchantRun','click', () => { void directMarketingRunMerchant(); });
  on('merchantRange','change', () => setDateRangeMode('merchantRange', 'merchantStart', $('merchantRange')?.value === 'custom', { open:$('merchantRange')?.value === 'custom' }));
  on('merchantPreset','change', directMarketingUpdateMerchantFields);
  directMarketingUpdateMerchantFields();
  on('adsLoginCustomerId','input', () => renderAdsSetting());
  on('adsConfigForm','submit', async event => {
    event.preventDefault();
    if ($('adsSaveConfig').disabled) return;
    const loginCustomerId = $('adsLoginCustomerId').value.trim();
    if (loginCustomerId && adsDigits(loginCustomerId).length !== 10) return renderAdsSetting('A manager account ID has 10 digits, such as 123-456-7890.');
    const response = await send({ type:'googleAdsSetConfig', loginCustomerId });
    if (!response?.ok) return renderAdsSetting(response?.error || 'Could not save the manager account.');
    DIRECT_MARKETING.loaded.ads = false;
    await directMarketingHydrateAdsConfig();
    notify(ADS_MANAGER_ID ? 'Manager account saved.' : 'Manager account cleared.');
    void directMarketingEnsureAccounts('ads', true);
  });
  on('adsDisconnect','click', async () => {
    await send({ type:'googleAdsSetConfig', loginCustomerId:'' });
    DIRECT_MARKETING.loaded.ads = false;
    ADS_UI.reset();
    if ($('adsCustomer')) $('adsCustomer').innerHTML = '<option value="">Load accessible accounts</option>';
    await directMarketingHydrateAdsConfig();
  });
  void directMarketingHydrateAdsConfig();
}

/* ========================================================================== 
   SIDE PANEL
   ========================================================================== */
function mountSidePanel(){
  const button = $('openSidePanel');
  if (!button) return;
  if (!chrome.sidePanel){
    button.hidden = true;
    return;
  }
  if (document.documentElement.dataset.mode === 'panel'){
    button.hidden = true;
    return;
  }
  button.addEventListener('click', async () => {
    try{
      const [tab] = await chrome.tabs.query({ active:true, currentWindow:true });
      await chrome.sidePanel.open({ windowId: tab.windowId });
      window.close();
    }catch(e){
      notify('Could not open the side panel: ' + (e?.message || e), { error:true });
    }
  });
}

/* ---------- INIT ---------- */
async function init(){
  const savedNav = sessionGet(SESSION_KEYS.nav);
  // The web font must not hold up the first paint, so it is applied from here.
  const font = $('webFont');
  if (font) font.media = 'all';
  await initSidebarUX();
  await gaHydrateState();
  await hydrateGscDataState();
  const retryTargets = new Set(['refreshSites', 'inspect', 'refreshPerf', 'blendRefresh', 'crRefreshData', 'gaRefreshData', 'gaRefreshProps', 'crRefreshLists', 'adsRefreshAccounts', 'merchantRefreshAccounts', 'adsRun', 'merchantRun']);
  document.addEventListener('click', event => {
    const nav = event.target?.closest?.('[data-status-nav]')?.getAttribute('data-status-nav');
    if (nav === 'navSettings'){
      event.preventDefault();
      $('navSettings')?.click();
      return;
    }
    const retry = event.target?.closest?.('[data-status-retry]')?.getAttribute('data-status-retry');
    if (retry && retryTargets.has(retry)){
      event.preventDefault();
      $(retry)?.click();
    }
  });
  const manifest = chrome.runtime.getManifest();
  const versionText = (manifest.version_name || manifest.version || '0').replace(/\s+-\s+/g, ' · ');
  $('version').textContent = versionText;

  clearResult('Pick a property.', 'perfResult');
  mountControlBars();
  const loadLandingTab = mountNav(await savedNav);
  void mountPanelEmptyStates();
  void mountSessionSelections();
  mountBlendSegment();
  void blendHydrateSegment();
  mountWorkspaces();
  mountAccountSwitcher();
  mountPerf();
  mountCallRail();
  mountDirectMarketing();
  mountBlend();
  mountDateRanges();
  mountSidePanel();
  let googleSyncTimer = null;
  chrome.storage?.onChanged?.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (!['googleAccounts', 'activeGoogleEmail', 'accountProfile', 'googleAuthProvider', 'chromeGoogleProfile'].some(key => Object.prototype.hasOwnProperty.call(changes, key))) return;
    clearTimeout(googleSyncTimer);
    googleSyncTimer = setTimeout(() => {
      void Promise.all([syncGoogleAccount(), renderAccountSwitcher()]);
    }, 25);
  });
  // input enables
  $('inspectUrl').addEventListener('input', autoSelectPropertyForUrl);
  $('sites').addEventListener('change', ()=>{ updatePropertyMeta('manual'); setEnabled(); });
  $('sitePickerToggle').addEventListener('click', (e)=>{
    e.preventDefault();
    $('sitePickerMenu')?.classList.contains('hidden') ? openSitePicker() : closeSitePicker();
  });
  $('sitePickerSearch').addEventListener('input', (e)=>{
    state.ui.siteFilter = e.target.value || '';
    renderSitePicker(state.ui.siteFilter);
  });
  $('sitePickerSearch').addEventListener('keydown', (e)=>{
    if (e.key === 'Escape') closeSitePicker();
  });
  document.addEventListener('click', (e)=>{
    const shell = e.target?.closest?.('.property-shell');
    if (!shell) closeSitePicker();
  });

  // Buttons
  const refreshSites = async ()=>{
    setReportBusy(['refreshSites'], true);
    try{
      await loadSites({ forceRefresh:true });
      showSitesNotice('');
      blendRenderSelectors();
      notify('Properties refreshed.');
    }catch(e){
      showSitesNotice(statusCardForError(e, { retryTarget:'refreshSites' }));
      notify(normalizeApiError(e).message, { error:true });
    }finally{
      setReportBusy(['refreshSites'], false);
    }
  };
  $('refreshSites').onclick = refreshSites;
  $('settingsRefreshSites').onclick = async () => {
    if ($('settingsRefreshSites').hasAttribute('aria-busy')) return;
    setReportBusy(['settingsRefreshSites'], true);
    const [sites, properties] = await Promise.allSettled([loadSites({ forceRefresh:true }), loadGaPropsOnce({ forceRefresh:true })]);
    setReportBusy(['settingsRefreshSites'], false);
    if (sites.status === 'fulfilled') showSitesNotice('');
    blendRenderSelectors();
    renderSettingsSummary();
    const failed = [sites, properties].find(result => result.status === 'rejected');
    notify(failed ? normalizeApiError(failed.reason).message : 'Properties reloaded.', { error: !!failed });
  };

  $('connectGoogle').onclick = ()=> runGoogleAccountChoice('connectGoogle', 'connectGoogle');
  $('switchGoogle').onclick = ()=> runGoogleAccountChoice('switchGoogleAccount', 'switchGoogle');
  $('useChromeGoogle').onclick = ()=> runGoogleAccountChoice('useChromeGoogleAccount', 'useChromeGoogle');

  $('useActiveUrl').onclick = async ()=>{
    const url = await getActiveTabUrl().catch(()=> '');
    const normalized = url ? normalizeUrl(url) : '';
    if (!normalized) return notify('Open a public page first.', { error:true });
    $('inspectUrl').value = normalized;
    autoSelectPropertyForUrl();
  };

  $('inspect').onclick = async ()=>{
    const siteUrl = $('sites')?.value?.trim(); const url = normalizeUrl($('inspectUrl')?.value?.trim() || '');
    if(!url) return clearResult('Enter a valid URL.', 'indexResult');
    if(!propertyCoversUrl(siteUrl, url)) return clearResult(`Property doesn't cover this URL.`, 'indexResult');
    const token = state.ui.inspectToken = (state.ui.inspectToken || 0) + 1;
    const epoch = REPORT_EPOCH;
    setReportBusy(['inspect'], true);
    renderReportLoading('indexResult', 'Checking URL indexing…');
    try{
      const [r, livePage] = await Promise.all([
        send({ type:'inspect', siteUrl, url }),
        withTimeout(collectIndexingSupplement(url), 8000, '').catch(() => null)
      ]);
      if (token !== state.ui.inspectToken || epoch !== REPORT_EPOCH) return;
      if (r.ok) renderIndexing({ ...(r.data || {}), livePage });
      else renderApiError('indexResult', apiErrorFromResponse(r, 'Search Console inspection failed.'), 'inspect');
    }finally{
      if (token === state.ui.inspectToken) setReportBusy(['inspect'], false);
    }
  };

  $('openGSC').onclick = ()=>{
    const siteUrl = $('sites')?.value?.trim(); const url = normalizeUrl($('inspectUrl')?.value?.trim() || '');
    if(siteUrl && url) openGSCInspect(siteUrl, url);
  };

  $('runOnPage').onclick = ()=>{ runOnPageAudit({ reason:'button' }); };


  $('runStructuredData').onclick = ()=>{ runStructuredDataScan({ reason:'button' }); };

  $('openSchemaValidator').onclick = async ()=>{
    const url = normalizeUrl($('inspectUrl')?.value?.trim() || '') || normalizeUrl(await getActiveTabUrl().catch(()=> ''));
    openSchemaValidator(url || '');
  };

  $('openRichResults').onclick = async ()=>{
    const url = normalizeUrl($('inspectUrl')?.value?.trim() || '') || normalizeUrl(await getActiveTabUrl().catch(()=> ''));
    openRichResultsTest(url || '');
  };

  $('logoutSettings').onclick = async ()=>{
    setReportBusy(['logoutSettings'], true);
    const response = await send({ type:'logout' });
    setReportBusy(['logoutSettings'], false);
    if (!response.ok) return notify(response.error || 'Could not sign out.', { error:true });
    await resetGoogleUiState({ clearSelections:true });
    await setAccountLabel();
    await renderAccountSwitcher();
    notify('Signed out.');
  };

  // Every control above works from here on. What follows waits on the network.
  loadLandingTab();
  void consumeGoogleAuthEvent();
  const googleEmail = await setAccountLabel();

  // prefill active tab url
  const tabUrlRaw = await getActiveTabUrl().catch(()=> '');
  const tabUrl = tabUrlRaw ? normalizeUrl(tabUrlRaw) : '';
  if (tabUrl && $('inspectUrl') && !$('inspectUrl').value) $('inspectUrl').value = tabUrl;

  // load sites
  if (googleEmail){
    try{
      await loadSites();
      showSitesNotice('');
      blendRenderSelectors();
    }catch(e){
      showSitesNotice(statusCardForError(e, { retryTarget:'refreshSites' }));
    }
  } else {
    showSitesNotice(statusCard('Connect Google in Settings to load Search Console data.', { actionLabel:'Open Settings', actionType:'nav', actionTarget:'navSettings' }));
  }

}


/* ==========================================================================
   PANEL EMPTY STATE · 0.8.1
   Every panel gets a card in place of its blank result area: what the panel
   would return, when it last returned it, and the button to run it. Once a
   result renders, the card gets out of the way.

   Nothing else about the panels changes - the card drives each panel's own
   existing Run and refresh buttons.

   TO REVERT: delete this block, delete the "PANEL EMPTY STATE" block in
   popup.html and panel.html, and remove the mountPanelEmptyStates() call in
   init().
   ========================================================================== */
const EMPTY_STATE_KEY = 'panelLastRun';

const EMPTY_STATE_PANELS = {
  navBlend: {
    run: 'blendRun', refresh: 'blendRefresh',
    results: ['blendResult', 'blendSections'],
    desc: 'Search Console, GA4 and CallRail in one place.',
    blocked: 'Pick your sources above, then run the report.'
  },
  navPerf: {
    run: 'loadPerf', refresh: 'refreshPerf',
    results: ['perfResult', 'perfSections'],
    desc: 'Clicks, impressions, CTR and position by query, page, country or device.',
    blocked: 'Select a Search Console property above to enable this panel.'
  },
  navAnalytics: {
    run: 'gaLoad', refresh: 'gaRefreshData',
    results: ['gaResult', 'gaReport'],
    desc: 'Users, sessions and key events for the selected property.',
    blocked: 'Select a GA4 property above to enable this panel.'
  },
  navCallRail: {
    run: 'crLoad', refresh: 'crRefreshData',
    results: ['crResult', 'crSections'],
    desc: 'Attribution, volume and individual call detail.',
    blocked: 'Add your CallRail API key in Settings, then pick an account.'
  },
  navGoogleAds: {
    run: 'adsRun', refresh: null,
    results: ['adsResult'],
    desc: 'Campaign, ad group, keyword, search-term and asset performance.',
    blocked: 'Connect Google and load a Google Ads account.'
  },
  navMerchant: {
    run: 'merchantRun', refresh: null,
    results: ['merchantResult', 'merchantReport'],
    desc: 'Product performance, product status and market insights.',
    blocked: 'Connect Google and load a Merchant Center account.'
  },
  navIndex: {
    run: 'inspect', refresh: null,
    results: ['indexResult'],
    desc: 'Coverage, canonical and rich-results state for the selected URL.',
    blocked: 'Enter a URL above to inspect it.'
  }
  // On-Page and Structured Data are deliberately absent: both scan the active
  // tab the moment you open them, so a card telling you to run them would be
  // gone before it could be read.
};

const EMPTY_STATE = { lastRun: {}, ready: false };

function emptyStateRelTime(ts){
  const seconds = Math.max(0, Math.round((Date.now() - Number(ts || 0)) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

// A panel counts as empty when its result containers hold nothing, or hold
// only a status card - "Pick a property" is a message, not a report, and a
// panel showing one has still not run.
function emptyStateIsEmpty(cfg){
  return (cfg.results || []).every(id => {
    const el = $(id);
    if (!el) return true;
    if (el.classList.contains('hidden')) return true;
    const children = Array.from(el.children);
    if (!children.length) return !el.textContent.trim();
    return children.every(child => child.classList.contains('status-card'));
  });
}

function emptyStateEnsure(navId, cfg){
  const existing = $(`emptyState_${navId}`);
  if (existing) return existing;
  const anchor = $(cfg.results[0]);
  if (!anchor?.parentNode) return null;
  const box = document.createElement('div');
  box.id = `emptyState_${navId}`;
  box.className = 'l2-empty';
  box.innerHTML = `
    <p class="l2-empty__title"></p>
    <p class="l2-empty__desc"></p>
    <div class="l2-empty__actions">
      <button type="button" class="btn-top" data-empty-cached>Show cached</button>
      <button type="button" class="btn-top l2-primary" data-empty-run>Run</button>
    </div>`;
  anchor.parentNode.insertBefore(box, anchor);
  // Cached reads through the panel's normal load path; fresh forces a refetch
  // where the panel has a refresh button of its own.
  box.querySelector('[data-empty-cached]').addEventListener('click', () => $(cfg.run)?.click());
  box.querySelector('[data-empty-run]').addEventListener('click', () => {
    const target = (EMPTY_STATE.lastRun[navId] && cfg.refresh) ? $(cfg.refresh) : $(cfg.run);
    target?.click();
  });
  return box;
}

function emptyStateRefresh(navId){
  const cfg = EMPTY_STATE_PANELS[navId];
  if (!cfg) return;
  const box = emptyStateEnsure(navId, cfg);
  if (!box) return;

  const empty = emptyStateIsEmpty(cfg);
  const hasStatus = (cfg.results || []).some(id => !!$(id)?.querySelector('.status-card'));
  box.classList.toggle('l2-hide', !empty || hasStatus);
  if (!empty) return;

  const last = EMPTY_STATE.lastRun[navId];
  const runButton = $(cfg.run);
  const blocked = !!runButton?.disabled;
  box.querySelector('.l2-empty__title').textContent = last
    ? `Last run ${emptyStateRelTime(last)}`
    : 'Nothing loaded yet';
  box.querySelector('.l2-empty__desc').textContent = (blocked && cfg.blocked) ? cfg.blocked : cfg.desc;

  const cached = box.querySelector('[data-empty-cached]');
  const run = box.querySelector('[data-empty-run]');
  cached.classList.toggle('l2-hide', !(last && cfg.refresh));
  run.textContent = (last && cfg.refresh) ? 'Run fresh' : 'Run';
  cached.disabled = blocked;
  run.disabled = blocked;
}

function emptyStateRefreshAll(){
  Object.keys(EMPTY_STATE_PANELS).forEach(emptyStateRefresh);
}

async function mountPanelEmptyStates(){
  const stored = await chrome.storage.local.get(EMPTY_STATE_KEY).catch(() => ({}));
  EMPTY_STATE.lastRun = stored?.[EMPTY_STATE_KEY] || {};

  // Results are rendered from a dozen code paths, so watch the output
  // containers rather than hooking every one of them.
  const seen = {};
  const observer = new MutationObserver(records => {
    if (!EMPTY_STATE.ready) return;
    // Exploring a report redraws parts of it and says nothing about a run.
    if (records.every(record => (record.target.nodeType === 1 ? record.target : record.target.parentElement)?.closest('.rk'))) return;
    let changed = false;
    Object.entries(EMPTY_STATE_PANELS).forEach(([navId, cfg]) => {
      // A run is recorded once, when a result replaces an empty or loading panel.
      const loading = cfg.results.some(id => $(id)?.querySelector('.report-loading'));
      const now = loading ? 'loading' : emptyStateIsEmpty(cfg) ? 'empty' : 'ready';
      const before = seen[navId];
      seen[navId] = now;
      if (now !== 'ready' || before === 'ready') return;
      EMPTY_STATE.lastRun[navId] = Date.now();
      changed = true;
    });
    if (changed) chrome.storage.local.set({ [EMPTY_STATE_KEY]: EMPTY_STATE.lastRun }).catch(() => {});
    emptyStateRefreshAll();
  });
  Object.values(EMPTY_STATE_PANELS).forEach(cfg => cfg.results.forEach(id => {
    const el = $(id);
    if (el) observer.observe(el, { childList: true, subtree: true, characterData: true });
  }));

  // A panel can become runnable long after it was drawn, so re-read the button
  // state whenever the user lands on it.
  Object.keys(EMPTY_STATE_PANELS).forEach(navId => {
    $(navId)?.addEventListener('click', () => setTimeout(() => emptyStateRefresh(navId), 80));
  });

  EMPTY_STATE.ready = true;
  emptyStateRefreshAll();
  setInterval(emptyStateRefreshAll, 60000);
}
/* ===== end PANEL EMPTY STATE ============================================= */


/* ==========================================================================
   SESSION SELECTIONS · 0.8.1
   The property, GA4 property and CallRail account/company you pick stay put
   for as long as the browser is open, then reset. chrome.storage.session is
   cleared when the browser closes, which is exactly the requested lifetime.

   These lists load asynchronously. Assigning select.value before its options
   exist silently falls back to the first entry, which is why reopening the
   popup landed on a different account each time. Re-applying on every
   repopulation is what makes the choice stick.
   ========================================================================== */
const SESSION_SELECTION_KEY = 'sessionSelections';
const SESSION_SELECTION_IDS = ['sites', 'gaProps', 'crAccount', 'crCompany', 'adsCustomer', 'merchantAccount'];
// "All companies" is a deliberate choice whose value is the empty string, so an
// empty value has to be storable for that one select.
const SESSION_SELECTION_ALLOW_EMPTY = new Set(['crCompany']);
let SESSION_SELECTION = {};

// The GA4 picker assigns gaProps.value directly without firing a change event,
// so nothing observes it. It records itself here instead. Dispatching change
// would double-fire gaHandlePropertyChange, which already runs in the setter.
function sessionSelectionRecord(id, value){
  if (!value && !SESSION_SELECTION_ALLOW_EMPTY.has(id)) return;
  if (SESSION_SELECTION[id] === value) return;
  SESSION_SELECTION[id] = value;
  void sessionSet(SESSION_SELECTION_KEY, SESSION_SELECTION);
}
function sessionSelectionApply(id){
  const el = $(id);
  const wanted = SESSION_SELECTION[id];
  if (!el || wanted === undefined || wanted === null || el.value === wanted) return false;
  if (!wanted && !SESSION_SELECTION_ALLOW_EMPTY.has(id)) return false;
  if (!Array.from(el.options).some(option => option.value === wanted)) return false;
  // A GA4 property is more than a select value: the picker label and the key
  // event list follow it, so restore it the same way a click would.
  if (id === 'gaProps' && typeof gaSetSelectedProperty === 'function'){
    void gaSetSelectedProperty(wanted).then(() => {
      try { blendRenderConnectors?.(); blendRenderSelectors?.(); } catch(_){}
    });
    return true;
  }
  el.value = wanted;
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

async function mountSessionSelections(){
  SESSION_SELECTION = (await sessionGet(SESSION_SELECTION_KEY)) || {};

  SESSION_SELECTION_IDS.forEach(id => {
    const el = $(id);
    if (!el) return;

    el.addEventListener('change', () => {
      // An empty value usually means the list was cleared or reset rather than
      // chosen - except for the company select, where empty is "All companies".
      if (!el.value && !SESSION_SELECTION_ALLOW_EMPTY.has(id)) return;
      if (SESSION_SELECTION[id] === el.value) return;
      SESSION_SELECTION[id] = el.value;
      void sessionSet(SESSION_SELECTION_KEY, SESSION_SELECTION);
    });

    // Options arrive later, and CallRail companies are rebuilt whenever the
    // account changes, so watch for both.
    new MutationObserver(() => sessionSelectionApply(id)).observe(el, { childList: true });
    sessionSelectionApply(id);
  });
}
/* ===== end SESSION SELECTIONS ============================================ */

/* ---------- Kick off ---------- */
const start = () => { init().catch(surfaceError); };
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start, { once:true });
} else {
  start();
}
