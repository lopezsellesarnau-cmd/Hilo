import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

/**
 * Interface sounds: taps, pops, ticks. The StackD sounds, rendered to WAV in assets/sounds
 * (WAV, not AAC: AAC starts with a short silence and a tap would feel late).
 *
 * They follow the iPhone's silent switch and mix with the user's music.
 * Hilo's voice (talk, stories) sets its own mode right before it plays (heard in silent mode too);
 * until the app restarts, these sounds then follow that mode as well. Accepted: rare and harmless.
 */
const FILES = {
  tap: require('../../assets/sounds/tap.wav'),
  tick: require('../../assets/sounds/tick.wav'),
  type: require('../../assets/sounds/type.wav'),
  pop: require('../../assets/sounds/pop.wav'),
  toggleOn: require('../../assets/sounds/toggle-on.wav'),
  toggleOff: require('../../assets/sounds/toggle-off.wav'),
  swoosh: require('../../assets/sounds/swoosh.wav'),
  send: require('../../assets/sounds/send.wav'),
  success: require('../../assets/sounds/success.wav'),
  notify: require('../../assets/sounds/notify.wav'),
} as const;

export type SoundName = keyof typeof FILES;

const players: Partial<Record<SoundName, AudioPlayer>> = {};
let modeSet = false;

export function playSound(name: SoundName, volume = 1) {
  try {
    if (!modeSet) {
      modeSet = true;
      setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' }).catch(() => {});
    }
    const fresh = !players[name];
    const player = (players[name] ??= createAudioPlayer(FILES[name]));
    player.volume = volume;
    // a new player starts at 0; a used one is at its end and has to go back first
    // on the web play() returns a promise that rejects before the first tap on the page: swallow it
    const go = () => Promise.resolve(player.play() as unknown).catch(() => {});
    if (fresh) go();
    else player.seekTo(0).then(go).catch(() => {});
  } catch {
    // a sound must never break a button
  }
}
