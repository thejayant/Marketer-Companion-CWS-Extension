// The sound behind the recording player.
//
// It runs in the offscreen document, not in the popup: Chrome destroys the popup
// the moment it closes, and any audio inside it stops. The player bar only sends
// commands here and draws the state that comes back, so the popup and the side
// panel can both control the same recording.
//
// Nothing is stored. The address of a recording is asked for when Play is
// pressed, because CallRail may hand out one that expires.

export const PLAYBACK_RATES = [1, 1.25, 1.5, 2];

// `load(call)` resolves to the address of the recording. `announce(state)` runs
// whenever something changes. The passing of time is not announced: a state says
// when it was taken, and the bar works out the rest.
export function createCallAudio({ load, announce, createAudio = () => new Audio() }) {
  const state = { call: null, status: 'idle', rate: 1, error: '' };
  let audio = null;
  // While a page plays a file, Chrome shows a media button in its toolbar. That
  // pushes the extension's icon aside, and the open popup moves with it. Sound
  // from a stream brings up no button, so the file plays muted and `speaker`
  // plays its stream. This needs the server's permission to read the audio;
  // without it, the file is played directly.
  let speaker = null;
  let viaStream = false;
  let token = 0;
  let settling = 0;

  const length = () => Number.isFinite(audio?.duration) && audio.duration > 0 ? audio.duration : Number(state.call?.seconds) || 0;
  const live = () => !!state.call && ['playing', 'paused'].includes(state.status);
  const unplayable = () => `This recording could not be played here.${state.call?.link ? ' Open it in CallRail instead.' : ''}`;

  function snapshot() {
    return {
      ...state,
      position: live() ? audio.currentTime : Number(state.call?.position) || 0,
      duration: length(),
      // False while the audio waits for more data, so the clock waits as well.
      moving: state.status === 'playing' && !audio.paused && audio.readyState > 2,
      at: Date.now()
    };
  }
  const tell = () => announce(snapshot());
  function setStatus(status, error = '') {
    state.status = status;
    state.error = error;
    tell();
  }

  function silence() {
    if (!audio) return;
    audio.pause();
    speaker?.pause();
    audio.removeAttribute('src');
    audio.load();
  }

  function ready() {
    if (audio) return;
    audio = createAudio();
    audio.preload = 'auto';
    if (audio.captureStream) {
      viaStream = true;
      speaker = createAudio();
      audio.addEventListener('playing', () => { if (viaStream) void speak(); });
      audio.addEventListener('pause', () => speaker.pause());
    }
    // Events of a recording that was replaced arrive while the status is
    // 'loading' or 'idle', and are ignored.
    audio.addEventListener('pause', () => { if (state.status === 'playing') setStatus('paused'); });
    audio.addEventListener('play', () => { if (state.status === 'paused') setStatus('playing'); });
    audio.addEventListener('ended', () => { if (live()) { audio.currentTime = 0; setStatus('paused'); } });
    audio.addEventListener('error', () => { if (live()) setStatus('error', unplayable()); });
    // Sound starts a moment after playback does. The first few ticks are
    // announced, so the bar's clock starts from the real position.
    for (const name of ['playing', 'seeked']) audio.addEventListener(name, () => { settling = 4; });
    audio.addEventListener('timeupdate', () => { if (settling > 0 && live()) { settling -= 1; tell(); } });
    for (const name of ['durationchange', 'waiting', 'playing', 'seeked']) audio.addEventListener(name, () => { if (live()) tell(); });
  }

  async function speak() {
    const source = speaker.srcObject;
    // A stream ends with the recording it came from.
    if (!source?.getAudioTracks().some(track => track.readyState === 'live')) speaker.srcObject = audio.captureStream();
    try { await speaker.play(); }
    // Heard directly rather than not at all. An abort is only a quick pause.
    catch (error) { if (error?.name !== 'AbortError') audio.muted = false; }
  }

  async function playFrom(address, position) {
    audio.muted = viaStream;
    if (viaStream) audio.crossOrigin = 'anonymous';
    else audio.removeAttribute('crossorigin');
    audio.src = address;
    audio.playbackRate = state.rate;
    if (position > 0) audio.currentTime = position;
    await audio.play();
  }

  async function start(call, position = 0) {
    const mine = ++token;
    state.call = { ...call, id: String(call.id), position };
    setStatus('loading');
    ready();
    silence();
    let address;
    try { address = await load(state.call); }
    catch (error) { if (mine === token) setStatus('error', error?.message || unplayable()); return; }
    if (mine !== token) return;
    try {
      try { await playFrom(address, position); }
      catch (error) {
        if (!viaStream || mine !== token) throw error;
        viaStream = false;
        // Keep trying the stream if the recording itself was the problem.
        try { await playFrom(address, position); }
        catch (failure) { if (mine === token) viaStream = true; throw failure; }
      }
      if (mine === token) setStatus('playing');
    } catch { if (mine === token) setStatus('error', unplayable()); }
  }

  function pause() { if (state.status === 'playing') audio.pause(); }
  function resume() {
    if (state.status !== 'paused') return;
    const mine = token;
    audio.play().catch(() => { if (mine === token) setStatus('error', unplayable()); });
  }
  function seek(position) {
    if (!live()) return;
    audio.currentTime = Math.max(0, Math.min(Number(position) || 0, length() || Infinity));
    tell();
  }
  function stop() {
    token += 1;
    if (!state.call) return;
    state.call = null;
    setStatus('idle');
    silence();
  }

  // Every command answers with the state it left behind.
  function command({ action, call, position, rate } = {}) {
    if (PLAYBACK_RATES.includes(rate)) {
      state.rate = rate;
      if (audio) audio.playbackRate = rate;
      if (action === 'rate') tell();
    }
    if (action === 'play' && call) void start(call, position);
    if (action === 'resume') resume();
    if (action === 'pause') pause();
    if (action === 'seek') seek(position);
    if (action === 'stop') stop();
    return snapshot();
  }

  return { command, pause, resume };
}
