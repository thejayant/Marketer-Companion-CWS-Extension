// One report layout for every tab: a sentence that says what happened, figures
// that choose what the chart shows, one chart, and one explorer for the rows.
//
// A tab describes its data (see `render`) and the kit owns the interaction:
// chosen metric, open tab, search, sort, expanded row, tooltip and keyboard use.
// Nothing here talks to the network, so no click in a report spends quota.

const NUMBER = value => Number(value || 0).toLocaleString();
const isNum = value => value !== null && value !== undefined && Number.isFinite(Number(value));
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function shortDate(iso, { weekday = false } = {}) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!match) return String(iso || '');
  const text = `${Number(match[3])} ${MONTH[Number(match[2]) - 1]}`;
  if (!weekday) return text;
  return `${WEEKDAY[new Date(Date.UTC(+match[1], +match[2] - 1, +match[3])).getUTCDay()]} ${text}`;
}
export function dateSpan(range) {
  return range?.start ? `${shortDate(range.start)} – ${shortDate(range.end)}` : '';
}

// Change between two values, worded for people and coloured by whether it is
// good news. `better: 'down'` is for ranks and missed calls.
export function change(current, previous, { better = 'up', type = 'ratio', digits = 1 } = {}) {
  if (!isNum(current) || !isNum(previous)) return null;
  const now = Number(current), before = Number(previous);
  const diff = now - before;
  let text;
  if (type === 'points') text = `${Math.abs(diff * 100).toFixed(digits)} pt`;
  else if (type === 'absolute') text = Math.abs(diff).toFixed(digits);
  else if (before === 0) return now === 0 ? null : { text: 'New', direction: 1, tone: '' };
  else {
    const percent = Math.abs(diff / before) * 100;
    text = `${percent >= 100 ? Math.round(percent).toLocaleString() : percent.toFixed(digits)}%`;
  }
  if (Number.parseFloat(text) === 0) return { text: 'No change', direction: 0, tone: '' };
  const good = better === 'none' ? '' : (diff > 0) === (better === 'up') ? 'good' : 'bad';
  return { text, direction: diff > 0 ? 1 : -1, tone: good };
}

// Round axis steps: 1, 2, 2.5 or 5 times a power of ten.
export function axisTicks(low, high, count = 4) {
  const span = Math.max(high - low, 1e-9);
  const rough = span / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map(n => n * power).find(n => n >= rough - 1e-12) || 10 * power;
  const first = Math.floor(low / step) * step;
  const ticks = [];
  for (let value = first; ticks.length < 12; value += step) {
    ticks.push(Number(value.toFixed(10)));
    if (value >= high - 1e-9) break;
  }
  return ticks;
}

// Weeks run Monday to Sunday. Rates are averaged by their weight (CTR by
// impressions), never as a plain mean of daily rates.
export function groupWeeks(axis, series) {
  const buckets = [];
  axis.forEach((date, index) => {
    const day = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (!buckets.length || day === 1) buckets.push([]);
    buckets[buckets.length - 1].push(index);
  });
  const fold = (values, weights) => buckets.map(bucket => {
    const present = bucket.filter(index => isNum(values?.[index]));
    if (!present.length) return null;
    if (!weights) return present.reduce((sum, index) => sum + Number(values[index]), 0);
    const weight = present.reduce((sum, index) => sum + Number(weights[index] || 0), 0);
    return weight ? present.reduce((sum, index) => sum + Number(values[index]) * Number(weights[index] || 0), 0) / weight : null;
  });
  return {
    axis: buckets.map(bucket => axis[bucket[0]]),
    ends: buckets.map(bucket => axis[bucket[bucket.length - 1]]),
    values: fold(series.values, series.weight),
    prev: series.prev ? fold(series.prev, series.prevWeight || series.weight) : null
  };
}

export function createReportKit({ escape, csvCell }) {
  const e = value => escape(String(value ?? ''));
  const reports = new WeakMap(); // host -> { spec, id }
  const views = {};              // id -> what the reader chose
  let viewChanged = () => {};

  const view = id => (views[id] ??= { metric: '', tab: '', grain: 'day', table: false, tabs: {} });
  function tabView(id, tab) {
    const all = view(id).tabs;
    return (all[tab.key] ??= { search: '', sort: null, move: 'all', limit: 0, open: '', facet: '' });
  }
  const save = () => viewChanged(views);

  /* ---------- small pieces ---------- */
  const arrow = direction => direction > 0 ? '▲' : direction < 0 ? '▼' : '';
  function deltaTag(delta, title = '') {
    if (!delta) return '';
    const spoken = delta.direction > 0 ? 'up ' : delta.direction < 0 ? 'down ' : '';
    return `<span class="rk-delta ${delta.tone ? `is-${delta.tone}` : ''}"${title ? ` title="${e(title)}"` : ''}>${arrow(delta.direction) ? `<i aria-hidden="true">${arrow(delta.direction)}</i>` : ''}<span class="rk-sr">${spoken}</span>${e(delta.text)}</span>`;
  }
  function sparkline(values) {
    const points = (values || []).map(value => isNum(value) ? Number(value) : null);
    const real = points.filter(value => value !== null);
    if (real.length < 3) return '';
    const max = Math.max(...real), min = Math.min(...real, max > 0 ? 0 : max);
    const span = max - min || 1;
    let path = '', pen = false;
    points.forEach((value, index) => {
      if (value === null) { pen = false; return; }
      path += `${pen ? 'L' : 'M'}${(index / (points.length - 1) * 100).toFixed(1)} ${(22 - (value - min) / span * 20).toFixed(1)}`;
      pen = true;
    });
    return `<svg class="rk-spark" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true"><path d="${path}"/></svg>`;
  }

  /* ---------- headline and figures ---------- */
  function headHtml(spec) {
    const insight = spec.insight;
    const highlights = (spec.highlights || []).slice(0, 3);
    return `
      <div class="rk-head">
        ${insight ? `<p class="rk-insight is-${e(insight.tone || 'neutral')}">${e(insight.text)}</p>` : ''}
        ${spec.context ? `<p class="rk-context">${e(spec.context)}</p>` : ''}
        ${highlights.length ? `<div class="rk-highlights" role="group" aria-label="Biggest changes">${highlights.map((item, index) => `
          <button type="button" class="rk-highlight" data-rk-highlight="${index}" title="${e(item.title || `Show ${item.label}`)}">
            <span>${e(item.label)}</span>${deltaTag(item.delta)}
          </button>`).join('')}</div>` : ''}
      </div>${(spec.notices || []).map(text => `<p class="rk-callout">${e(text)}</p>`).join('')}`;
  }
  function tilesHtml(spec, metric) {
    if (!spec.tiles?.length) return '';
    const lead = spec.tiles.filter(tile => !tile.mini), minis = spec.tiles.filter(tile => tile.mini);
    const miniHtml = tile => {
      const on = metric === tile.key;
      return `<button type="button" class="rk-mini${on ? ' is-on' : ''}" data-rk-metric="${e(tile.key)}" aria-pressed="${on}" style="--c:${e(tile.colour || 'var(--rk-1)')}"><span>${e(tile.label)}</span><b>${e(tile.value)}</b>${tile.delta?.direction ? deltaTag(tile.delta, tile.was ? `Previously ${tile.was}` : '') : ''}</button>`;
    };
    return `<div class="rk-tiles${spec.flow ? ' is-flow' : ''}" role="group" aria-label="Key figures" style="--n:${lead.length}">${lead.map(tile => {
      const charted = !!spec.chart?.series?.[tile.key];
      const on = charted && metric === tile.key;
      const body = `
        <span class="rk-tile__label">${tile.colour ? `<i style="background:${e(tile.colour)}" aria-hidden="true"></i>` : ''}<span>${e(tile.label)}</span></span>
        <span class="rk-tile__value"><strong>${e(tile.value)}</strong>${deltaTag(tile.delta, tile.was ? `Previously ${tile.was}` : '')}</span>
        ${tile.sub ? `<span class="rk-tile__sub">${e(tile.sub)}</span>` : ''}
        ${sparkline(tile.spark)}`;
      if (tile.nav) return `<button type="button" class="rk-tile is-off" data-status-nav="${e(tile.nav)}" style="--c:${e(tile.colour || 'var(--rk-1)')}">${body}</button>`;
      return charted
        ? `<button type="button" class="rk-tile${on ? ' is-on' : ''}" data-rk-metric="${e(tile.key)}" aria-pressed="${on}" style="--c:${e(tile.colour || 'var(--rk-1)')}">${body}</button>`
        : `<div class="rk-tile${tile.off ? ' is-off' : ''}" style="--c:${e(tile.colour || 'var(--rk-1)')}">${body}</div>`;
    }).join('')}</div>${minis.length ? `<div class="rk-minis" role="group" aria-label="More figures">${minis.map(miniHtml).join('')}</div>` : ''}`;
  }

  /* ---------- chart ---------- */
  function chartData(spec, state) {
    const series = spec.chart.series[state.metric];
    const axis = spec.chart.axis;
    const canGroup = axis.length >= 21 && spec.chart.weeks !== false;
    if (canGroup && state.grain === 'week') return { ...groupWeeks(axis, series), series, canGroup, week: true };
    return { axis, ends: axis, values: series.values, prev: series.prev || null, series, canGroup, week: false };
  }
  const hasPrevious = data => !!data.prev?.some(value => isNum(value) && Number(value) !== 0);
  function chartHtml(spec, state) {
    const data = chartData(spec, state);
    const { series } = data;
    const seg = (name, value, label, on) => `<button type="button" data-rk-${name}="${value}" aria-pressed="${on}" class="${on ? 'is-on' : ''}">${label}</button>`;
    return `
      <div class="rk-card__head">
        <h4>${e(series.label)} <span>per ${data.week ? 'week' : 'day'}</span></h4>
        ${hasPrevious(data) ? `<div class="rk-legend"><span><i style="background:${e(series.colour)}"></i>This period</span><span><i class="is-prev"></i>Previous</span></div>` : ''}
        <div class="rk-card__tools">
          ${data.canGroup ? `<div class="rk-seg" role="group" aria-label="Group by">${seg('grain', 'day', 'Day', !data.week)}${seg('grain', 'week', 'Week', data.week)}</div>` : ''}
          <div class="rk-seg" role="group" aria-label="Show as">${seg('view', 'chart', 'Chart', !state.table)}${seg('view', 'table', 'Table', state.table)}</div>
        </div>
      </div>
      ${state.table ? chartTable(data, spec) : `<div class="rk-plot" tabindex="0" role="group" aria-label="${e(`${series.label} per ${data.week ? 'week' : 'day'}. Use the left and right arrow keys to read each value.`)}"></div>`}
      ${spec.chart.note ? `<p class="rk-note">${e(spec.chart.note)}</p>` : ''}`;
  }
  const periodName = (data, index) => data.week && data.axis[index] !== data.ends[index]
    ? `${shortDate(data.axis[index])} – ${shortDate(data.ends[index])}`
    : shortDate(data.axis[index], { weekday: true });
  function chartTable(data, spec) {
    const { series } = data, compare = hasPrevious(data);
    return `<div class="rk-scroll is-tall" tabindex="0" role="region" aria-label="${e(series.label)} values"><table class="rk-table"><thead><tr><th scope="col">${data.week ? 'Week' : 'Day'}</th><th scope="col" class="num">${e(series.label)}</th>${compare ? '<th scope="col" class="num">Previous</th><th scope="col" class="num">Change</th>' : ''}</tr></thead><tbody>${data.axis.map((_, index) => `<tr><td>${e(periodName(data, index))}</td><td class="num">${isNum(data.values[index]) ? e(series.format(data.values[index])) : '—'}</td>${compare ? `<td class="num">${isNum(data.prev[index]) ? e(series.format(data.prev[index])) : '—'}</td><td class="num">${deltaTag(change(data.values[index], data.prev[index], series.delta)) || '—'}</td>` : ''}</tr>`).join('')}</tbody></table></div>`;
  }
  function drawChart(root, { animate = false } = {}) {
    const report = reports.get(root.parentElement);
    const plot = root.querySelector('.rk-plot');
    if (!report || !plot) return;
    const state = view(report.id);
    const data = chartData(report.spec, state);
    const { series } = data;
    const width = Math.round(plot.clientWidth);
    if (!width) return; // hidden tab; the resize observer draws it when shown
    const compare = hasPrevious(data);
    const height = width < 460 ? 176 : 204, top = 16, bottom = height - 24, right = width - 10;
    const known = [...data.values, ...(compare ? data.prev : [])].filter(isNum).map(Number);
    if (!known.length) { plot.innerHTML = '<p class="rk-empty">No daily values were returned for this range.</p>'; return; }
    const high = Math.max(...known), low = Math.min(...known);
    // Counts start at zero. A rank is drawn best-at-top, over the range it covers.
    const ticks = series.invert ? axisTicks(Math.max(0, low - (high - low) * 0.15), high || 1, 3) : axisTicks(Math.min(0, low), high || 1, 3);
    const from = ticks[0], to = ticks[ticks.length - 1];
    const labels = ticks.map(tick => series.axisFormat ? series.axisFormat(tick) : series.format(tick));
    const left = Math.min(74, 14 + Math.max(...labels.map(label => label.length)) * 6.4);
    const count = data.values.length;
    const x = index => count === 1 ? (left + right) / 2 : left + index / (count - 1) * (right - left);
    const y = value => { const share = (value - from) / (to - from || 1); return series.invert ? top + share * (bottom - top) : bottom - share * (bottom - top); };
    // A missing day is a gap, not a zero.
    const runs = values => {
      const out = []; let run = [];
      for (let index = 0; index < count; index++) {
        if (isNum(values[index])) run.push([x(index), y(Number(values[index]))]);
        else if (run.length) { out.push(run); run = []; }
      }
      if (run.length) out.push(run);
      return out;
    };
    const line = run => run.map(([px, py], index) => `${index ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`).join('');
    const current = runs(data.values);
    const base = series.invert ? null : y(Math.max(0, from));
    const area = base === null ? '' : current.filter(run => run.length > 1).map(run => `${line(run)}L${run[run.length - 1][0].toFixed(1)} ${base}L${run[0][0].toFixed(1)} ${base}Z`).join('');
    const singles = current.filter(run => run.length === 1).map(([[px, py]]) => `<circle class="rk-dot" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4"/>`).join('');
    const every = Math.max(1, Math.ceil(count / Math.max(2, Math.floor((right - left) / 74))));
    const dates = data.axis.map((date, index) => index % every === 0 && (index === 0 || right - x(index) > 20)
      ? `<text x="${x(index).toFixed(1)}" y="${height - 6}" text-anchor="${index === 0 ? 'start' : 'middle'}">${e(shortDate(date))}</text>` : '').join('');
    const best = data.values.reduce((pick, value, index) => !isNum(value) ? pick : pick < 0 || (series.invert ? value < data.values[pick] : value > data.values[pick]) ? index : pick, -1);
    const bestX = x(best), bestY = y(Number(data.values[best]));
    const showBest = count > 6 && high !== low;
    plot.style.setProperty('--c', series.colour);
    plot.innerHTML = `
      <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true" class="${animate ? 'is-new' : ''}">
        ${ticks.map((tick, index) => `<line class="rk-grid" x1="${left}" x2="${right}" y1="${y(tick).toFixed(1)}" y2="${y(tick).toFixed(1)}"/><text x="${left - 8}" y="${(y(tick) + 3.5).toFixed(1)}" text-anchor="end">${e(labels[index])}</text>`).join('')}
        ${dates}
        ${area ? `<path class="rk-area" d="${area}"/>` : ''}
        ${compare ? `<path class="rk-prev" d="${runs(data.prev).map(line).join('')}"/>` : ''}
        <path class="rk-line" pathLength="1" d="${current.map(line).join('')}"/>${singles}
        ${showBest ? `<g class="rk-peak"><circle cx="${bestX.toFixed(1)}" cy="${bestY.toFixed(1)}" r="4"/><text x="${clamp(bestX, left + 26, right - 26).toFixed(1)}" y="${(bestY - 9 < 10 ? bestY + 18 : bestY - 9).toFixed(1)}" text-anchor="middle">${series.invert ? 'Best' : 'Peak'} ${e(series.format(data.values[best]))}</text></g>` : ''}
        <g class="rk-cursor" visibility="hidden"><line y1="${top}" y2="${bottom}"/><circle class="is-prev" r="4"/><circle class="is-now" r="4.5"/></g>
      </svg>
      <div class="rk-tip" hidden></div><div class="rk-sr" aria-live="polite"></div>`;
    plot.rkGeometry = { data, x, y, left, right, count, width };
  }
  function pointAt(plot, index, { speak = false } = {}) {
    const geo = plot.rkGeometry;
    const tip = plot.querySelector('.rk-tip'), cursor = plot.querySelector('.rk-cursor');
    if (!geo || !tip || !cursor) return;
    if (index === null) { tip.hidden = true; cursor.setAttribute('visibility', 'hidden'); plot.rkIndex = null; return; }
    index = clamp(index, 0, geo.count - 1);
    if (plot.rkIndex === index && !tip.hidden) return;
    plot.rkIndex = index;
    const { data } = geo, { series } = data;
    const now = data.values[index], before = data.prev?.[index];
    const compare = hasPrevious(data) && isNum(before);
    const px = geo.x(index);
    cursor.setAttribute('visibility', 'visible');
    cursor.querySelector('line').setAttribute('x1', px); cursor.querySelector('line').setAttribute('x2', px);
    const mark = (circle, value) => {
      circle.setAttribute('visibility', isNum(value) ? 'inherit' : 'hidden');
      if (isNum(value)) { circle.setAttribute('cx', px); circle.setAttribute('cy', geo.y(Number(value))); }
    };
    mark(cursor.querySelector('.is-now'), now);
    mark(cursor.querySelector('.is-prev'), compare ? before : null);
    const text = isNum(now) ? series.format(now) : 'No data';
    tip.innerHTML = `<b>${e(periodName(data, index))}</b>
      <span><i style="background:${e(series.colour)}"></i>${e(series.label)}<strong>${e(text)}</strong></span>
      ${compare ? `<span><i class="is-prev"></i>Previous<strong>${e(series.format(before))}</strong></span>${deltaTag(change(now, before, series.delta))}` : ''}`;
    tip.hidden = false;
    const gap = 14, wide = tip.offsetWidth;
    tip.style.left = `${Math.round(px + gap + wide > geo.width ? Math.max(0, px - gap - wide) : px + gap)}px`;
    if (speak) plot.querySelector('[aria-live]').textContent = `${periodName(data, index)}: ${text}${compare ? `, previously ${series.format(before)}` : ''}`;
  }

  /* ---------- segmented bar ---------- */
  function splitHtml(spec, id) {
    const split = spec.split;
    const parts = (split?.parts || []).filter(part => part.value > 0);
    const total = parts.reduce((sum, part) => sum + part.value, 0);
    if (!total) return '';
    const tab = spec.explorer?.tabs?.find(item => item.key === split.tab);
    const facet = tab ? tabView(id, tab).facet : split.facet || '';
    const amount = split.format || NUMBER;
    const share = part => part.value / total * 100;
    const percent = part => share(part) > 0 && share(part) < 1 ? '<1%' : `${share(part).toFixed(0)}%`;
    return `<section class="rk-card rk-split">
      <div class="rk-card__head"><h4>${e(split.title)}</h4>${split.note ? `<p class="rk-note">${e(split.note)}</p>` : ''}</div>
      <div class="rk-stack" aria-hidden="true">${parts.map(part => `<button type="button" tabindex="-1" ${part.fixed ? 'disabled' : `data-rk-facet="${e(part.key)}"`} class="${facet && facet !== part.key ? 'is-dim' : ''}" style="flex-grow:${part.value};background:${e(part.colour)};color:${e(part.ink || '#fff')}" title="${e(`${part.label}: ${amount(part.value)} (${percent(part)})`)}">${share(part) >= 9 ? percent(part) : ''}</button>`).join('')}</div>
      <div class="rk-keys" role="group" aria-label="${e(split.title)}">${parts.map(part => `<button type="button" ${part.fixed ? 'disabled' : `data-rk-facet="${e(part.key)}"`} aria-pressed="${facet === part.key}" class="${facet === part.key ? 'is-on' : ''}"><i style="background:${e(part.colour)}" aria-hidden="true"></i><span>${e(part.label)}</span><b>${e(amount(part.value))}</b><small>${percent(part)}</small></button>`).join('')}</div>
    </section>`;
  }

  /* ---------- explorer ---------- */
  const activeTab = (spec, id) => {
    const tabs = spec.explorer?.tabs || [];
    return tabs.find(tab => tab.key === view(id).tab) || tabs[0];
  };
  const mainColumn = (tab, state) => {
    const numeric = tab.columns.filter(column => !column.text);
    return numeric.find(column => column.key === state.sort?.col) || numeric.find(column => column.key === tab.primary) || numeric[0];
  };
  const gain = (row, column) => {
    if (!row.prev || !isNum(row.values[column.key]) || !isNum(row.prev[column.key])) return 0;
    const diff = Number(row.values[column.key]) - Number(row.prev[column.key]);
    return column.delta?.better === 'down' ? -diff : diff;
  };
  function visibleRows(tab, state) {
    const column = mainColumn(tab, state);
    const search = state.search.trim().toLowerCase();
    let rows = tab.rows.filter(row => (!search || `${row.label} ${row.sub || ''}`.toLowerCase().includes(search)) && (!state.facet || row.facet === state.facet));
    if (state.move === 'all') rows = rows.filter(row => !row.gone);
    if (state.move !== 'all' && column) {
      const sign = state.move === 'up' ? 1 : -1;
      return rows.map(row => [gain(row, column) * sign, row]).filter(([size]) => size > 0).sort((a, b) => b[0] - a[0]).map(([, row]) => row);
    }
    const sort = state.sort || (tab.primary ? { col: tab.primary, dir: -1 } : null);
    if (!sort) return rows;
    const text = sort.col === 'label' || tab.columns.find(item => item.key === sort.col)?.text;
    const read = row => sort.col === 'label' ? row.label : row.values[sort.col];
    return rows.map((row, index) => [read(row), index, row]).sort((a, b) => {
      const missing = Number(!text && !isNum(a[0])) - Number(!text && !isNum(b[0]));
      if (missing) return missing; // rows without a value stay at the end either way
      return (text ? String(a[0] ?? '').localeCompare(String(b[0] ?? ''), undefined, { numeric: true }) : Number(a[0]) - Number(b[0])) * sort.dir || a[1] - b[1];
    }).map(([, , row]) => row);
  }
  function explorerHtml(spec, id) {
    if (!spec.explorer?.tabs?.length) return '';
    const tab = activeTab(spec, id);
    return `<section class="rk-card rk-explore">
      ${spec.explorer.tabs.length > 1 ? `<div class="rk-tabs" role="tablist" aria-label="${e(spec.explorer.label || 'Break down by')}">${spec.explorer.tabs.map(item => `<button type="button" role="tab" data-rk-tab="${e(item.key)}" aria-selected="${item === tab}" tabindex="${item === tab ? 0 : -1}" class="${item === tab ? 'is-on' : ''}">${e(item.label)}${isNum(item.count) ? `<small>${e(NUMBER(item.count))}</small>` : ''}</button>`).join('')}</div>` : `<div class="rk-card__head"><h4>${e(tab.label)}</h4></div>`}
      <div class="rk-tools">${toolsHtml(tab, tabView(id, tab))}</div>
      <div class="rk-body" role="${spec.explorer.tabs.length > 1 ? 'tabpanel' : 'group'}" aria-label="${e(tab.label)}">${bodyHtml(tab, tabView(id, tab), spec)}</div>
    </section>`;
  }
  function toolsHtml(tab, state) {
    if (tab.html !== undefined) return tab.controls || '';
    const compared = tab.rows.some(row => row.prev);
    return `${tab.controls || ''}
      ${tab.rows.length > 5 ? `<input type="search" class="rk-search" data-rk-search placeholder="Find ${e(tab.noun || 'rows')}" aria-label="Find ${e(tab.noun || 'rows')}" value="${e(state.search)}">` : ''}
      ${compared ? `<div class="rk-seg" role="group" aria-label="Show changes">${[['all', 'All'], ['up', '▲ Up'], ['down', '▼ Down']].map(([key, label]) => `<button type="button" data-rk-move="${key}" aria-pressed="${state.move === key}" class="${state.move === key ? 'is-on' : ''}">${label}</button>`).join('')}</div>` : ''}
      ${tab.rows.length ? `<button type="button" class="rk-icon" data-rk-csv title="Download these rows as CSV" aria-label="Download these rows as CSV"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="M7 11l5 5 5-5"/><path d="M5 20h14"/></svg></button>` : ''}`;
  }
  const show = (column, value) => column.text ? (value || '—') : isNum(value) ? column.format(value) : '—';
  function bodyHtml(tab, state, spec) {
    if (tab.html !== undefined) return tab.html;
    const notice = tab.note ? `<p class="rk-note">${e(tab.note)}</p>` : '';
    if (!tab.rows.length) return `${notice}<div class="rk-empty"><b>${e(tab.emptyTitle || 'Nothing to show')}</b>${e(tab.emptyText || 'No rows were returned for this range.')}</div>`;
    const rows = visibleRows(tab, state);
    const column = mainColumn(tab, state);
    const facet = state.facet && spec.split?.parts.find(part => part.key === state.facet);
    const facetChip = facet ? `<button type="button" class="rk-filter" data-rk-facet="${e(state.facet)}">${e(spec.split.title)}: ${e(facet.label)} <span aria-hidden="true">×</span><span class="rk-sr">Remove filter</span></button>` : '';
    if (!rows.length) {
      const why = state.move !== 'all' && !state.search ? `Nothing went ${state.move} compared with the previous period.` : 'Clear the search or filter to see every row.';
      return `${notice}${facetChip}<div class="rk-empty"><b>No matching ${e(tab.noun || 'rows')}</b>${e(why)}<button type="button" class="rk-link" data-rk-reset>Show all</button></div>`;
    }
    const limit = state.limit || tab.limit || 8;
    const shown = rows.slice(0, limit);
    const magnitude = row => Math.max(Number(row.values[column.key]) || 0, 0);
    // The scale is set by every matching row, so bars keep their length as more load.
    const max = Math.max(...rows.map(row => Math.max(magnitude(row), Number(row.prev?.[column.key]) || 0)), 0) || 1;
    const bars = column.bar !== false;
    const sort = state.sort || { col: tab.primary, dir: -1 };
    const head = (key, label, cls) => {
      const on = state.move === 'all' && sort.col === key;
      return `<th scope="col" class="${cls}${on ? ' is-on' : ''}" ${on ? `aria-sort="${sort.dir < 0 ? 'descending' : 'ascending'}"` : ''}><button type="button" data-rk-sort="${e(key)}">${e(label)}${on ? `<i aria-hidden="true">${sort.dir < 0 ? '↓' : '↑'}</i>` : ''}</button></th>`;
    };
    const summed = column.sum === false ? '' : ` · ${column.format(rows.reduce((sum, row) => sum + (Number(row.values[column.key]) || 0), 0))} ${column.label.toLowerCase()}`;
    return `${notice}${facetChip}
      <div class="rk-scroll"><table class="rk-table">
        <thead><tr>${head('label', tab.heading || tab.label, 'rk-name')}${tab.columns.map(item => head(item.key, item.label, item.text ? '' : 'num')).join('')}</tr></thead>
        <tbody>${shown.map(row => {
          const open = state.open === row.key;
          const before = Number(row.prev?.[column.key]);
          return `<tr class="${open ? 'is-open' : ''}${row.gone ? ' is-gone' : ''}">
            <td class="rk-name"><button type="button" data-rk-row="${e(row.key)}" aria-expanded="${open}" title="${e(row.label)}"><span>${e(row.label)}</span>${row.sub ? `<small>${e(row.sub)}</small>` : ''}</button>
              ${bars ? `<span class="rk-bar" aria-hidden="true" style="--c:${e(tab.colour || 'var(--rk-1)')}"><i style="width:${(magnitude(row) / max * 100).toFixed(1)}%"></i>${before > 0 ? `<b style="left:${(before / max * 100).toFixed(1)}%"></b>` : ''}</span>` : ''}</td>
            ${tab.columns.map(item => `<td class="${item.text ? '' : 'num'}">${e(show(item, row.values[item.key]))}${item === column && row.prev ? deltaTag(change(row.values[item.key], row.prev[item.key], item.delta)) : ''}</td>`).join('')}
          </tr>${open ? `<tr class="rk-detail"><td colspan="${tab.columns.length + 1}">${detailHtml(tab, row)}</td></tr>` : ''}`;
        }).join('')}</tbody>
      </table></div>
      <div class="rk-foot"><span>${shown.length < rows.length ? `${shown.length} of ` : ''}${e(NUMBER(rows.length))} ${e(tab.noun || 'rows')}${e(summed)}${bars && rows.some(row => row.prev) ? ' · tick marks the previous period' : ''}</span>
        ${rows.length > shown.length ? `<button type="button" class="rk-link" data-rk-more="${limit + 25}">Show ${Math.min(25, rows.length - shown.length)} more</button>` : limit > (tab.limit || 8) && rows.length > (tab.limit || 8) ? '<button type="button" class="rk-link" data-rk-more="0">Show fewer</button>' : ''}</div>`;
  }
  function detailHtml(tab, row) {
    const link = /^https?:\/\//i.test(row.link || '') ? row.link : '';
    return `${row.label.length > 40 ? `<div class="rk-detail__name">${e(row.label)}</div>` : ''}
      <dl>${tab.columns.filter(column => !column.text || row.values[column.key]).map(column => {
        const delta = row.prev && !column.text ? change(row.values[column.key], row.prev[column.key], column.delta) : null;
        return `<div><dt>${e(column.label)}</dt><dd><b>${e(show(column, row.values[column.key]))}</b>${deltaTag(delta)}${row.prev && !column.text && isNum(row.prev[column.key]) ? `<small>was ${e(show(column, row.prev[column.key]))}</small>` : ''}</dd></div>`;
      }).join('')}${(row.facts || []).filter(([, value]) => value).map(([label, value]) => `<div><dt>${e(label)}</dt><dd><b>${e(value)}</b></dd></div>`).join('')}</dl>
      <div class="rk-detail__actions">${tab.action && !row.gone ? `<button type="button" class="rk-link" ${tab.action.attribute}="${e(row.key)}">${e(tab.action.label)}</button>` : ''}<button type="button" class="rk-link" data-rk-copy="${e(row.link || row.label)}">Copy</button>${link ? `<a class="rk-link" href="${e(link)}" target="_blank" rel="noopener noreferrer">Open page ↗</a>` : ''}</div>`;
  }
  function exportCsv(report) {
    const tab = activeTab(report.spec, report.id);
    const rows = visibleRows(tab, tabView(report.id, tab));
    const compared = rows.some(row => row.prev);
    const lines = [
      [tab.heading || tab.label, ...tab.columns.flatMap(column => compared && !column.text ? [column.label, `Previous ${column.label.toLowerCase()}`] : [column.label])],
      ...rows.map(row => [row.label, ...tab.columns.flatMap(column => compared && !column.text ? [row.values[column.key] ?? '', row.prev?.[column.key] ?? ''] : [row.values[column.key] ?? ''])])
    ];
    const url = URL.createObjectURL(new Blob(['\uFEFF' + lines.map(line => line.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${report.spec.file || report.id}-${tab.key}.csv`.replace(/[^\w.-]+/g, '-');
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---------- drawing ---------- */
  // Keeps the reader's place when a report is drawn again.
  function keepFocus(host, draw) {
    const active = document.activeElement;
    let selector = '', caret = null;
    if (active && host.contains(active)) {
      selector = active.id ? `#${CSS.escape(active.id)}` : [...active.attributes].filter(item => item.name.startsWith('data-')).map(item => `[${item.name}="${CSS.escape(item.value)}"]`).join('');
      if (!selector && active.classList.contains('rk-plot')) selector = '.rk-plot';
      if (active.matches('input[type="search"],input[type="text"]')) caret = [active.selectionStart, active.selectionEnd];
    }
    const scrolled = [...host.querySelectorAll('.rk-scroll,.rk-tabs')].map(item => [item.className, item.scrollLeft, item.scrollTop]);
    draw();
    host.querySelectorAll('.rk-scroll,.rk-tabs').forEach((item, index) => {
      if (scrolled[index]?.[0] === item.className) { item.scrollLeft = scrolled[index][1]; item.scrollTop = scrolled[index][2]; }
    });
    const again = selector ? host.querySelector(selector) : null;
    again?.focus({ preventScroll: true });
    if (again && caret) again.setSelectionRange(...caret);
  }
  function drawExplorer(host) {
    const report = reports.get(host);
    const section = host.querySelector('.rk-explore');
    if (section) keepFocus(host, () => { section.outerHTML = explorerHtml(report.spec, report.id); });
  }
  function drawBody(host) {
    const report = reports.get(host);
    const tab = activeTab(report.spec, report.id);
    keepFocus(host, () => { host.querySelector('.rk-body').innerHTML = bodyHtml(tab, tabView(report.id, tab), report.spec); });
  }
  function drawSplit(host) {
    const report = reports.get(host);
    const section = host.querySelector('.rk-split');
    if (section) keepFocus(host, () => { section.outerHTML = splitHtml(report.spec, report.id); });
  }
  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => entries.forEach(({ target }) => {
    const width = Math.round(target.clientWidth);
    if (!width || width === target.rkWidth) return;
    target.rkWidth = width;
    // Next frame: redrawing here would change a size that is still being reported.
    requestAnimationFrame(() => drawChart(target));
  })) : null;

  /**
   * spec = {
   *   id, context, notices:[text], insight:{text,tone}, highlights:[{label,delta,tab,row}], file, flow,
   *   tiles:[{key,label,value,delta,was,sub,spark,colour,off,nav,mini}],
   *   chart:{axis:[iso], series:{[key]:{label,colour,values,prev,weight,prevWeight,format,invert,delta}}, note},
   *   split:{title,note,tab,format,parts:[{key,label,value,colour}]},
   *   explorer:{tabs:[{key,label,heading,noun,count,primary,columns,rows,controls,note,html,limit}]}
   * }
   */
  function render(host, spec) {
    if (!host) return;
    const first = !reports.has(host);
    const id = spec.id;
    const state = view(id);
    const metrics = Object.keys(spec.chart?.series || {});
    if (!metrics.includes(state.metric)) state.metric = metrics.includes(spec.metric) ? spec.metric : metrics[0] || '';
    for (const tab of spec.explorer?.tabs || []) {
      if (tab.html !== undefined) continue;
      const own = tabView(id, tab);
      if (own.sort && own.sort.col !== 'label' && !tab.columns.some(column => column.key === own.sort.col)) own.sort = null;
      if (own.move !== 'all' && !tab.rows.some(row => row.prev)) own.move = 'all';
      if (own.facet && !spec.split?.parts.some(part => part.key === own.facet && part.value > 0)) own.facet = '';
    }
    reports.set(host, { spec, id });
    keepFocus(host, () => {
      const old = host.querySelector(':scope > .rk');
      if (old) resize?.unobserve(old);
      host.innerHTML = `<div class="rk">${headHtml(spec)}${tilesHtml(spec, state.metric)}${metrics.length && spec.chart.axis.length > 1 ? `<section class="rk-card rk-chart">${chartHtml(spec, state)}</section>` : ''}${splitHtml(spec, id)}${explorerHtml(spec, id)}</div>`;
    });
    const root = host.firstElementChild;
    root.rkWidth = Math.round(root.clientWidth);
    drawChart(root, { animate: true });
    resize?.observe(root);
    if (first) bind(host);
  }
  function redrawChart(host, animate) {
    const report = reports.get(host);
    keepFocus(host, () => { host.querySelector('.rk-chart').innerHTML = chartHtml(report.spec, view(report.id)); });
    drawChart(host.firstElementChild, { animate });
  }
  function chooseMetric(host, key) {
    const report = reports.get(host);
    const state = view(report.id);
    state.metric = key;
    host.querySelectorAll('[data-rk-metric]').forEach(tile => {
      const on = tile.dataset.rkMetric === key;
      tile.classList.toggle('is-on', on);
      tile.setAttribute('aria-pressed', String(on));
    });
    if (host.querySelector('.rk-chart')) redrawChart(host, true);
    // The rows rank by the figure being looked at, where that tab has it.
    const tab = activeTab(report.spec, report.id);
    const column = tab?.columns?.find(item => item.key === key);
    if (column) { tabView(report.id, tab).sort = { col: key, dir: column.delta?.better === 'down' ? 1 : -1 }; drawBody(host); }
  }
  function chooseFacet(host, key) {
    const report = reports.get(host);
    const { split, explorer } = report.spec;
    const tab = explorer?.tabs.find(item => item.key === split.tab);
    if (tab) {
      const state = tabView(report.id, tab);
      state.facet = state.facet === key ? '' : key;
      state.limit = 0;
      if (state.facet) view(report.id).tab = tab.key;
    }
    drawSplit(host); drawExplorer(host);
    split.pick?.(key);
  }

  function bind(host) {
    host.addEventListener('click', event => {
      const target = event.target.closest('button');
      const report = reports.get(host);
      if (!target || !report || !host.contains(target)) return;
      const data = target.dataset, state = view(report.id);
      const tab = activeTab(report.spec, report.id);
      const own = tab && tabView(report.id, tab);
      if (data.rkMetric) chooseMetric(host, data.rkMetric);
      else if (data.rkGrain) { state.grain = data.rkGrain; redrawChart(host, true); }
      else if (data.rkView) { state.table = data.rkView === 'table'; redrawChart(host, false); }
      else if (data.rkTab) { state.tab = data.rkTab; drawExplorer(host); report.spec.explorer.tabs.find(item => item.key === data.rkTab)?.open?.(); }
      else if (data.rkFacet) chooseFacet(host, data.rkFacet);
      else if (data.rkMove) { own.move = data.rkMove; own.limit = 0; drawExplorer(host); }
      else if (data.rkSort) {
        const now = own.sort || { col: tab.primary, dir: -1 };
        own.sort = now.col === data.rkSort && own.move === 'all' ? { col: now.col, dir: -now.dir } : { col: data.rkSort, dir: data.rkSort === 'label' ? 1 : -1 };
        if (own.move !== 'all') { own.move = 'all'; drawExplorer(host); } else drawBody(host);
      }
      else if (data.rkRow !== undefined) { own.open = own.open === data.rkRow ? '' : data.rkRow; drawBody(host); }
      else if (data.rkMore !== undefined) { own.limit = Number(data.rkMore); drawBody(host); }
      else if (data.rkReset !== undefined) { own.search = ''; own.move = 'all'; own.facet = ''; drawSplit(host); drawExplorer(host); }
      else if (data.rkHighlight !== undefined) {
        const item = report.spec.highlights[Number(data.rkHighlight)];
        const to = report.spec.explorer.tabs.find(entry => entry.key === item.tab);
        if (!to) return;
        state.tab = to.key;
        Object.assign(tabView(report.id, to), { search: item.label, move: item.gone ? 'down' : 'all', facet: '', open: item.row, limit: 0 });
        drawSplit(host); drawExplorer(host);
        host.querySelector('.rk-explore').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      }
      else if (data.rkCopy !== undefined) {
        navigator.clipboard.writeText(data.rkCopy).then(() => { target.textContent = 'Copied'; }, () => { target.textContent = 'Could not copy'; });
        return;
      }
      else if (data.rkCsv !== undefined) { exportCsv(report); return; }
      else return;
      save();
    });
    host.addEventListener('input', event => {
      if (!event.target.matches('[data-rk-search]')) return;
      const report = reports.get(host);
      const own = tabView(report.id, activeTab(report.spec, report.id));
      own.search = event.target.value; own.limit = 0; own.open = '';
      drawBody(host);
      save();
    });
    host.addEventListener('pointermove', event => {
      const plot = event.target.closest('.rk-plot');
      const geo = plot?.rkGeometry;
      if (!geo) return;
      const at = event.clientX - plot.getBoundingClientRect().left;
      pointAt(plot, Math.round((at - geo.left) / Math.max(1, geo.right - geo.left) * (geo.count - 1)));
    });
    host.addEventListener('pointerout', event => {
      const plot = event.target.closest('.rk-plot');
      if (plot && !plot.contains(event.relatedTarget)) pointAt(plot, null);
    });
    host.addEventListener('focusout', event => { if (event.target.classList?.contains('rk-plot')) pointAt(event.target, null); });
    host.addEventListener('keydown', event => {
      if (event.target.classList?.contains('rk-plot')) {
        const plot = event.target, last = (plot.rkGeometry?.count || 1) - 1, now = plot.rkIndex ?? null;
        const next = { ArrowRight: now === null ? 0 : now + 1, ArrowLeft: now === null ? last : now - 1, Home: 0, End: last }[event.key];
        if (event.key === 'Escape') pointAt(plot, null);
        if (next === undefined) return;
        event.preventDefault();
        pointAt(plot, next, { speak: true });
        return;
      }
      if (event.target.getAttribute?.('role') === 'tab' && ['ArrowRight', 'ArrowLeft'].includes(event.key)) {
        const tabs = [...event.target.parentElement.children];
        const next = tabs[(tabs.indexOf(event.target) + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
        event.preventDefault();
        next.click();
        host.querySelector(`[data-rk-tab="${CSS.escape(next.dataset.rkTab)}"]`)?.focus();
      }
    });
  }

  return {
    render, change, deltaTag,
    // What the reader chose, so a reopened popup shows the same view.
    hydrate(saved) { for (const [id, value] of Object.entries(saved || {})) views[id] = { metric: '', tab: '', grain: 'day', table: false, ...value, tabs: value?.tabs || {} }; },
    onView(callback) { viewChanged = callback; },
    view,
    // A new client or account must not inherit the last one's search or open row.
    forget(id) { const state = views[id]; if (state) state.tabs = {}; }
  };
}
