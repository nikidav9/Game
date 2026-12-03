/**
 * Optional game feedback. Construction and configuration never start an
 * AudioContext; call prime() from a genuine user gesture, then play() only
 * after a confirmed game event. Missing/blocked audio is entirely optional.
 */

/** @typedef {'turn'|'level'|'achievement'} GameCue */
/** @typedef {{at:number, hertz:number, length:number, volume:number, type:OscillatorType}} Note */
/** @typedef {{levelBefore?:number,levelAfter?:number,achievementUnlocked?:boolean,achievementsBefore?:readonly string[],achievementsAfter?:readonly string[]}} CueProgress */

const silence = 0.0001;
/** @type {Record<GameCue, readonly Note[]>} */
const cues = {
  turn: [
    {at:0, hertz:587.33, length:0.096, volume:0.041, type:'sine'},
    {at:0.068, hertz:783.99, length:0.115, volume:0.038, type:'sine'},
  ],
  level: [
    {at:0, hertz:440, length:0.105, volume:0.044, type:'triangle'},
    {at:0.083, hertz:554.37, length:0.115, volume:0.037, type:'sine'},
    {at:0.169, hertz:659.25, length:0.13, volume:0.043, type:'triangle'},
    {at:0.257, hertz:880, length:0.146, volume:0.04, type:'sine'},
  ],
  achievement: [
    {at:0, hertz:523.25, length:0.18, volume:0.043, type:'triangle'},
    {at:0.082, hertz:784, length:0.16, volume:0.036, type:'sine'},
    {at:0.178, hertz:1046.5, length:0.215, volume:0.042, type:'sine'},
    {at:0.239, hertz:659.25, length:0.196, volume:0.024, type:'triangle'},
  ],
};

/** @param {CueProgress} [progress] @returns {GameCue} */
export function chooseGameCue(progress = {}) {
  const {levelBefore,levelAfter,achievementUnlocked,achievementsBefore,achievementsAfter} = progress;
  if (achievementUnlocked===true) return 'achievement';
  if (Array.isArray(achievementsBefore)&&Array.isArray(achievementsAfter)) {
    const earlier = new Set(achievementsBefore);
    if (achievementsAfter.some(id=>typeof id==='string'&&id.length>0&&!earlier.has(id))) return 'achievement';
  }
  if (typeof levelBefore==='number'&&typeof levelAfter==='number'&&Number.isFinite(levelBefore)&&Number.isFinite(levelAfter)&&levelAfter>levelBefore) return 'level';
  return 'turn';
}

/** @returns {AudioContext | null} */
function browserContext() {
  const Audio = globalThis.AudioContext ??
    /** @type {typeof globalThis & {webkitAudioContext?: typeof AudioContext}} */ (globalThis).webkitAudioContext;
  return typeof Audio==='function'?new Audio():null;
}
function bestEffort(operation) {
  try {return operation()} catch {return undefined}
}
function quietPromise(result) {
  void Promise.resolve(result).catch(()=>undefined);
}

/**
 * @param {{contextFactory?:()=>AudioContext|null}} [options]
 */
export function createGameAudio({contextFactory=browserContext}={}) {
  let enabled = false;
  /** @type {AudioContext|null} */
  let context = null;
  /** @type {Set<{oscillator:OscillatorNode,gain:GainNode}>} */
  const voices = new Set();

  function remove(voice, stop=false) {
    voices.delete(voice);
    voice.oscillator.onended=null;
    if (stop) bestEffort(()=>voice.oscillator.stop());
    bestEffort(()=>voice.oscillator.disconnect());
    bestEffort(()=>voice.gain.disconnect());
  }
  function stopVoices() {
    for (const voice of voices) remove(voice,true);
  }
  function shutDown() {
    stopVoices();
    const previous=context;
    context=null;
    if (previous&&previous.state!=='closed') quietPromise(bestEffort(()=>previous.close()));
  }
  function dispose() {
    enabled=false;
    shutDown();
  }
  /** @param {boolean} value */
  function setEnabled(value) {
    enabled=value===true;
    if (!enabled) shutDown();
  }
  /** Must be called from a user gesture, not a render/load/effect. */
  function prime() {
    if (!enabled) return false;
    try {
      if (!context||context.state==='closed') context=contextFactory();
      if (!context) return false;
      if (context.state!=='running') quietPromise(context.resume());
      return true;
    } catch {return false}
  }
  /** @param {GameCue} cue */
  function play(cue) {
    if (!enabled||!context||context.state!=='running'||!Object.hasOwn(cues,cue)) return false;
    stopVoices();
    const audio=context;
    try {
      const first=audio.currentTime+0.006;
      for (const note of cues[cue]) {
        const oscillator=audio.createOscillator(),gain=audio.createGain();
        const voice={oscillator,gain};
        voices.add(voice);
        const start=first+note.at,end=start+note.length;
        oscillator.type=note.type;
        oscillator.frequency.setValueAtTime(note.hertz,start);
        gain.gain.setValueAtTime(silence,start);
        gain.gain.exponentialRampToValueAtTime(note.volume,start+0.018);
        gain.gain.exponentialRampToValueAtTime(silence,end-0.007);
        oscillator.onended=()=>remove(voice);
        oscillator.connect(gain);
        gain.connect(audio.destination);
        oscillator.start(start);
        oscillator.stop(end);
      }
      return true;
    } catch {
      stopVoices();
      return false;
    }
  }
  return {setEnabled,prime,play,dispose};
}
