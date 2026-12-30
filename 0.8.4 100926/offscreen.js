// Hidden page that keeps a call recording playing after the popup closes.
// The service worker opens it; Chrome closes it once it has been silent a while.
import { createCallAudio } from './call-audio.js';

const audio = createCallAudio({
  load: async call => {
    const response = await chrome.runtime.sendMessage({ type: 'callrailRecording', accountId: call.accountId, callId: call.id });
    if (!response?.ok) throw new Error(response?.error || 'The recording could not be loaded.');
    return response.data.url;
  },
  announce: state => { chrome.runtime.sendMessage({ type: 'callAudioState', state }).catch(() => {}); }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.target === 'call-audio') sendResponse(audio.command(msg));
});

// Chrome's own media controls and the keyboard's media keys work too. They can
// appear on a lock screen, so they never name the caller.
if (navigator.mediaSession) {
  navigator.mediaSession.metadata = new MediaMetadata({ title: 'Call recording', artist: 'Marketer Companion' });
  navigator.mediaSession.setActionHandler('play', audio.resume);
  navigator.mediaSession.setActionHandler('pause', audio.pause);
}
