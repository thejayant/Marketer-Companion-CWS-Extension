// The player bar for CallRail recordings: a remote control for call-audio.js,
// which does the playing in a page that outlives this one.
//
// It stays outside the report markup, because the call list is redrawn on every
// search, filter and expand.
import { PLAYBACK_RATES } from './call-audio.js';

const SKIP_SECONDS = 15;

export function clock(seconds) {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const rest = String(total % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

// Where a recording is now, given the last state that was announced.
export function positionAt(state, now = Date.now()) {
  const base = Number(state?.position) || 0;
  if (!state?.moving) return base;
  const position = base + Math.max(0, now - state.at) / 1000 * (state.rate || 1);
  return state.duration ? Math.min(position, state.duration) : position;
}

const ICONS = {
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"></path>',
  pause: '<path d="M8 5.5v13M16 5.5v13" stroke-width="3.4"></path>',
  close: '<path d="M6 6l12 12M18 6L6 18"></path>'
};
export const playerIcon = name => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">${ICONS[name]}</svg>`;

// `send(command)` resolves to the new state, or to null when nothing is there to
// answer. `open()` makes sure something is. `onChange` runs when playback
// starts, stops or moves to another call.
export function createCallPlayer({ host, escape, send, open, onChange = () => {} }) {
  let state = { call: null, status: 'idle', rate: 1, error: '', position: 0, duration: 0, moving: false, at: 0 };
  let dragging = false;
  let timer = 0;

  const part = name => host.querySelector(`[data-player="${name}"]`);
  const statusOf = id => state.call && state.call.id === String(id) ? state.status : 'idle';

  // States can overtake each other between pages; the older one is dropped.
  function receive(next) {
    if (!next || next.at < state.at) return;
    const changed = next.status !== state.status || next.call?.id !== state.call?.id;
    if (next.call?.id !== state.call?.id) dragging = false;
    state = next;
    draw();
    if (changed) onChange();
  }

  function draw() {
    host.hidden = !state.call;
    clearInterval(timer);
    if (!state.call) { host.innerHTML = ''; delete host.dataset.call; return; }
    const { title, detail, link } = state.call;
    if (host.dataset.call !== state.call.id || !host.firstChild) {
      host.dataset.call = state.call.id;
      host.innerHTML = `
        <button type="button" class="cp-main" data-player="toggle"></button>
        <div class="cp-text"><b>${escape(title)}</b><span data-player="note"></span></div>
        <div class="cp-track">
          <span data-player="now">0:00</span>
          <input type="range" data-player="seek" min="0" max="1000" value="0" step="1" aria-label="Position in the recording">
          <span data-player="end"></span>
        </div>
        <div class="cp-tools">
          <button type="button" data-player="back" aria-label="Back ${SKIP_SECONDS} seconds" title="Back ${SKIP_SECONDS} seconds">−${SKIP_SECONDS}s</button>
          <button type="button" data-player="rate" title="Playback speed"></button>
          ${link ? `<a href="${escape(link)}" target="_blank" rel="noopener">CallRail ↗</a>` : ''}
          <button type="button" data-player="close" aria-label="Stop and close the player" title="Stop and close">${playerIcon('close')}</button>
        </div>`;
    }
    const playing = state.status === 'playing', loading = state.status === 'loading', failed = state.status === 'error';
    host.classList.toggle('is-loading', loading);
    host.classList.toggle('is-error', failed);
    const toggleButton = part('toggle');
    toggleButton.innerHTML = playerIcon(playing ? 'pause' : 'play');
    toggleButton.setAttribute('aria-label', playing ? 'Pause' : failed ? 'Try again' : 'Play');
    toggleButton.disabled = loading;
    part('note').textContent = failed ? state.error : loading ? 'Loading the recording…' : detail;
    part('rate').textContent = `${state.rate}×`;
    part('rate').setAttribute('aria-label', `Playback speed ${state.rate} times`);
    part('seek').disabled = loading || failed;
    drawTime();
    if (state.moving) timer = setInterval(drawTime, 250);
  }

  function drawTime() {
    const seek = part('seek');
    if (!state.call || !seek) return;
    const total = state.duration;
    const now = dragging ? Number(seek.value) / 1000 * total : positionAt(state);
    if (!dragging) seek.value = String(total ? Math.min(1000, Math.round(now / total * 1000)) : 0);
    seek.style.setProperty('--done', `${Number(seek.value) / 10}%`);
    seek.setAttribute('aria-valuetext', `${clock(now)} of ${clock(total)}`);
    part('now').textContent = clock(now);
    part('end').textContent = total ? clock(total) : '';
  }

  async function play(call, position = 0) {
    // Shown at once; the page that plays may still have to open.
    receive({ ...state, call: { ...call, id: String(call.id) }, status: 'loading', error: '', position, duration: Number(call.seconds) || 0, moving: false, at: Date.now() });
    const wanted = state.call.id;
    try {
      await open();
      // Another call may have been picked, or the player closed, meanwhile.
      if (state.call?.id !== wanted || state.status !== 'loading') return;
      const reply = await send({ action: 'play', call, position, rate: state.rate });
      if (!reply) throw new Error();
      receive(reply);
    } catch {
      if (state.call?.id === wanted) receive({ ...state, status: 'error', error: 'The player could not start. Try again.', moving: false, at: Date.now() });
    }
  }

  async function toggle(call) {
    if (call && statusOf(call.id) === 'idle') return play(call);
    if (!state.call || state.status === 'loading') return undefined;
    if (state.status === 'error') return play(state.call);
    if (state.status === 'playing') return receive(await send({ action: 'pause' }));
    // Chrome closes the playing page after a silent spell. Start it again from
    // where it was paused.
    const reply = await send({ action: 'resume' });
    return reply?.call?.id === state.call?.id ? receive(reply) : play(state.call, positionAt(state));
  }

  async function seekTo(position) {
    state = { ...state, position, at: Date.now() };
    drawTime();
    receive(await send({ action: 'seek', position }));
  }

  function stop() {
    if (!state.call) return;
    receive({ ...state, call: null, status: 'idle', error: '', position: 0, duration: 0, moving: false, at: Date.now() });
    void send({ action: 'stop' });
  }

  host.addEventListener('click', event => {
    const name = event.target.closest('[data-player]')?.dataset.player;
    if (name === 'toggle') void toggle();
    if (name === 'close') stop();
    if (name === 'back') void seekTo(Math.max(0, positionAt(state) - SKIP_SECONDS));
    if (name === 'rate') {
      const rate = PLAYBACK_RATES[(PLAYBACK_RATES.indexOf(state.rate) + 1) % PLAYBACK_RATES.length];
      state = { ...state, position: positionAt(state), at: Date.now(), rate };
      draw();
      void send({ action: 'rate', rate }).then(receive);
    }
  });
  host.addEventListener('input', event => { if (event.target.dataset.player === 'seek') { dragging = true; drawTime(); } });
  host.addEventListener('change', event => {
    if (event.target.dataset.player !== 'seek') return;
    dragging = false;
    if (state.duration) void seekTo(Number(event.target.value) / 1000 * state.duration);
  });

  // Picks up a recording that was already playing when this page opened.
  const connect = async () => receive(await send({ action: 'state' }));

  return { toggle, stop, statusOf, receive, connect };
}
