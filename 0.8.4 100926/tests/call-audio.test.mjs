// The recording player: the engine that plays, and the clock the bar shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCallAudio } from '../call-audio.js';
import { clock, positionAt } from '../call-player.js';

class FakeAudio extends EventTarget {
  paused = true; currentTime = 0; duration = NaN; readyState = 4; playbackRate = 1; src = '';
  fire(name) { this.dispatchEvent(new Event(name)); }
  async play() { if (this.src === 'broken') throw new Error('NotSupported'); this.paused = false; this.fire('play'); }
  pause() { if (!this.paused) { this.paused = true; this.fire('pause'); } }
  removeAttribute() { this.src = ''; }
  load() {}
}
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
function setup(load = async call => `https://media.example/${call.id}`) {
  const states = [], audio = new FakeAudio();
  const engine = createCallAudio({ load, announce: state => states.push(state), createAudio: () => audio });
  return { engine, audio, states, last: () => states.at(-1) };
}

test('play, pause, resume and stop report what they did', async () => {
  const { engine, audio, last } = setup();
  assert.equal(engine.command({ action: 'state' }).call, null);
  assert.equal(engine.command({ action: 'play', call: { id: 'A', seconds: 90 } }).status, 'loading');
  await tick();
  assert.equal(last().status, 'playing');
  assert.equal(last().duration, 90, 'the length from CallRail stands in until the audio knows its own');
  assert.equal(engine.command({ action: 'pause' }).status, 'paused');
  assert.equal(engine.command({ action: 'resume' }).status, 'playing');
  engine.command({ action: 'stop' });
  assert.equal(last().call, null);
  assert.equal(audio.paused, true);
});

test('picking another call while one loads plays only the last one', async () => {
  const release = {};
  const { engine, audio, last } = setup(call => new Promise(resolve => { release[call.id] = () => resolve(`https://media.example/${call.id}`); }));
  engine.command({ action: 'play', call: { id: 'A' } });
  engine.command({ action: 'play', call: { id: 'B' } });
  release.B(); await tick();
  release.A(); await tick();
  assert.equal(audio.src, 'https://media.example/B');
  assert.equal(last().call.id, 'B');
  assert.equal(last().status, 'playing');
});

test('stopping while a recording loads keeps it silent', async () => {
  let release;
  const { engine, audio, last } = setup(() => new Promise(resolve => { release = () => resolve('https://media.example/A'); }));
  engine.command({ action: 'play', call: { id: 'A' } });
  engine.command({ action: 'stop' });
  release(); await tick();
  assert.equal(audio.paused, true);
  assert.equal(last().status, 'idle');
});

test('a recording that cannot be loaded or played ends in an error, not in silence', async () => {
  const refused = setup(async () => { throw new Error('CallRail: There is no recording for this call.'); });
  refused.engine.command({ action: 'play', call: { id: 'A' } });
  await tick();
  assert.deepEqual([refused.last().status, refused.last().error], ['error', 'CallRail: There is no recording for this call.']);
  const broken = setup(async () => 'broken');
  broken.engine.command({ action: 'play', call: { id: 'A', link: 'https://app.callrail.com/x' } });
  await tick();
  assert.equal(broken.last().status, 'error');
  assert.match(broken.last().error, /Open it in CallRail/);
});

test('a paused recording restarts where it was, at the chosen speed', async () => {
  const { engine, audio } = setup();
  engine.command({ action: 'play', call: { id: 'A', seconds: 90 }, position: 42, rate: 1.5 });
  await tick();
  assert.equal(audio.currentTime, 42);
  assert.equal(audio.playbackRate, 1.5);
  assert.equal(engine.command({ action: 'seek', position: 500 }).position, 90, 'seeking stops at the end');
});

test('the bar works out the time between announcements', () => {
  const state = { position: 10, at: 1000, rate: 2, duration: 30, moving: true };
  assert.equal(positionAt(state, 4000), 16);
  assert.equal(positionAt(state, 60000), 30, 'never past the end');
  assert.equal(positionAt({ ...state, moving: false }, 60000), 10, 'a paused recording stands still');
  assert.equal(clock(16.9), '0:16');
  assert.equal(clock(3725), '1:02:05');
});

// Chrome's toolbar media button moves the open popup; a stream does not show it.
class StreamingAudio extends FakeAudio {
  static refuse = false;
  crossOrigin = null; muted = false; srcObject = null;
  captureStream() { return { getAudioTracks: () => [{ readyState: 'live' }] }; }
  removeAttribute(name) { if (name === 'crossorigin') this.crossOrigin = null; else this.src = ''; }
  async play() {
    if (this.crossOrigin && StreamingAudio.refuse) throw new Error('NotSupported');
    await super.play();
    this.fire('playing');
  }
}
function streaming() {
  const made = [], states = [];
  const engine = createCallAudio({ load: async call => call.id, announce: state => states.push(state), createAudio: () => { made.push(new StreamingAudio()); return made.at(-1); } });
  return { engine, states, made };
}

test('sound goes through a stream when the server allows it, and pauses with the recording', async () => {
  StreamingAudio.refuse = false;
  const { engine, states, made } = streaming();
  engine.command({ action: 'play', call: { id: 'A' } });
  await tick();
  const [file, speaker] = made;
  assert.equal(states.at(-1).status, 'playing');
  assert.deepEqual([file.muted, !!speaker.srcObject, speaker.paused], [true, true, false]);
  engine.command({ action: 'pause' });
  assert.equal(speaker.paused, true);
});

test('a server that refuses is played directly, and not asked again', async () => {
  StreamingAudio.refuse = true;
  const { engine, states, made } = streaming();
  engine.command({ action: 'play', call: { id: 'A' }, position: 12 });
  await tick();
  const [file, speaker] = made;
  assert.equal(states.at(-1).status, 'playing');
  assert.deepEqual([file.muted, file.crossOrigin, file.currentTime, speaker.srcObject], [false, null, 12, null]);
  engine.command({ action: 'play', call: { id: 'B' } });
  await tick();
  assert.deepEqual([states.at(-1).call.id, states.at(-1).status, file.muted], ['B', 'playing', false]);
});
