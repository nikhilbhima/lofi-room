// Sounds, weather and moods: the data the room is set up from.

// every sound in the mixer; files load the first time a sound is turned up
export const SOUNDS = [
  { id: 'rain', label: 'rain', file: 'audio/rain.mp3', loop: 30, extra: 'audio/heavyrain.mp3', extraLoop: 20 },
  { id: 'thunder', label: 'thunder' },                                   // one-shots, scheduled
  { id: 'wind', label: 'wind', file: 'audio/wind.mp3', loop: 20 },
  { id: 'nature', label: 'birds', night: 'crickets', file: 'audio/birds.mp3', loop: 30, nightFile: 'audio/crickets.mp3', nightLoop: 20 },
  { id: 'city', label: 'city', file: 'audio/city.mp3', loop: 20 },
  { id: 'cafe', label: 'café', file: 'audio/cafe.mp3', loop: 20 },
  { id: 'fire', label: 'fire', file: 'audio/fire.mp3', loop: 20 },
  { id: 'keys', label: 'typing', file: 'audio/keys.mp3', loop: 20 },
  { id: 'purr', label: 'purring', file: 'audio/purr.mp3', loop: 20 },
  { id: 'vinyl', label: 'vinyl' },                                       // crackle, made in the music engine
  { id: 'noise', label: 'brown noise' },                                 // made on the fly
];
// how loud each sound is at full slider, so 100% of each sits well in the mix
export const SOUND_GAIN = { rain: 0.9, thunder: 1, wind: 0.75, nature: 0.75, city: 0.7, cafe: 0.75, fire: 0.85, keys: 0.6, purr: 0.8, vinyl: 1, noise: 0.35 };

export const WEATHERS = ['clear', 'rain', 'storm', 'snow', 'fog'];
// picking a weather sets the weather sounds; the rest of the mix stays as it is
export const WEATHER_SOUND = {
  clear: { rain: 0, thunder: 0, wind: 0.08, nature: 0.55 },
  rain: { rain: 0.62, thunder: 0, wind: 0.12, nature: 0 },
  storm: { rain: 0.95, thunder: 0.7, wind: 0.42, nature: 0 },
  snow: { rain: 0, thunder: 0, wind: 0.32, nature: 0 },
  fog: { rain: 0, thunder: 0, wind: 0.14, nature: 0.18 },
};

const BASE = { music: 0.7, rain: 0, thunder: 0, wind: 0, nature: 0, city: 0, cafe: 0, fire: 0, keys: 0, purr: 0, vinyl: 0.3, noise: 0 };
export const MOODS = [
  { id: 'focus', label: 'deep focus', theme: 'night', weather: 'rain', group: 'focus', levels: { music: 0.55, rain: 0.6, wind: 0.1, keys: 0.12, vinyl: 0.35 } },
  { id: 'morning', label: 'morning coffee', theme: 'day', weather: 'clear', group: 'focus', levels: { music: 0.68, wind: 0.05, nature: 0.55, city: 0.12, vinyl: 0.28 } },
  { id: 'rainy', label: 'rainy day', theme: 'day', weather: 'rain', group: 'rainy', levels: { music: 0.58, rain: 0.68, thunder: 0.22, wind: 0.18, vinyl: 0.3 } },
  { id: 'snow', label: 'snow night', theme: 'night', weather: 'snow', group: 'late', levels: { music: 0.58, wind: 0.32, fire: 0.55, purr: 0.18, vinyl: 0.35 } },
  { id: 'cafe', label: 'café', theme: 'day', weather: 'clear', group: 'jazz', levels: { music: 0.5, cafe: 0.62, nature: 0.15, city: 0.18, vinyl: 0.25 } },
  { id: 'sleep', label: 'sleep', theme: 'night', weather: 'rain', soft: true, group: 'sleep', levels: { music: 0.32, rain: 0.55, wind: 0.08, noise: 0.15, vinyl: 0.2 } },
  // every sound off, crackle too; the picture and the music volume stay as they are
  { id: 'music', label: 'just music', keep: true, levels: { vinyl: 0 } },
].map((m) => ({ ...m, levels: { ...BASE, ...m.levels } }));

// the dice: every roll is a room that goes together (a time of day, a weather, sounds that belong in it and
// a group of songs), never thunder with typing and a bossa; levels get a little jitter so no two rolls match
export const ROLLS = [
  { name: 'a rainy night', theme: 'night', weather: 'rain', group: 'late', levels: { music: 0.6, rain: 0.62, wind: 0.1, vinyl: 0.3 } },
  { name: 'a storm at 2am', theme: 'night', weather: 'storm', group: 'late', levels: { music: 0.55, rain: 0.8, thunder: 0.6, wind: 0.35, vinyl: 0.25 } },
  { name: 'snowed in', theme: 'night', weather: 'snow', group: 'sleep', levels: { music: 0.55, wind: 0.3, fire: 0.6, purr: 0.25, vinyl: 0.35 } },
  { name: 'a foggy morning', theme: 'day', weather: 'fog', group: 'focus', levels: { music: 0.6, wind: 0.12, nature: 0.2, keys: 0.1, vinyl: 0.25 } },
  { name: 'a sunny café', theme: 'day', weather: 'clear', group: 'jazz', levels: { music: 0.5, cafe: 0.6, city: 0.15, vinyl: 0.25 } },
  { name: 'birdsong', theme: 'day', weather: 'clear', group: 'focus', levels: { music: 0.65, nature: 0.55, wind: 0.06, vinyl: 0.25 } },
  { name: 'a rainy afternoon', theme: 'day', weather: 'rain', group: 'rainy', levels: { music: 0.58, rain: 0.6, thunder: 0.15, cafe: 0.18, vinyl: 0.3 } },
  { name: 'the city at night', theme: 'night', weather: 'clear', group: 'late', levels: { music: 0.6, city: 0.35, nature: 0.3, vinyl: 0.3 } },
  { name: 'the late shift', theme: 'night', weather: 'clear', group: 'focus', levels: { music: 0.55, keys: 0.25, purr: 0.15, noise: 0.1, vinyl: 0.3 } },
  { name: 'jazz in the rain', theme: 'night', weather: 'rain', group: 'jazz', levels: { music: 0.6, rain: 0.5, fire: 0.25, vinyl: 0.4 } },
  { name: 'a cat nap', theme: 'day', weather: 'clear', group: 'sleep', levels: { music: 0.45, purr: 0.6, nature: 0.2, vinyl: 0.2 } },
  { name: 'a snow day', theme: 'day', weather: 'snow', group: 'rainy', levels: { music: 0.55, wind: 0.25, fire: 0.45, vinyl: 0.3 } },
  { name: 'fog and keys', theme: 'night', weather: 'fog', group: 'focus', levels: { music: 0.55, keys: 0.2, wind: 0.15, noise: 0.12 } },
  { name: 'thunder by the fire', theme: 'night', weather: 'storm', group: 'sleep', levels: { music: 0.45, rain: 0.7, thunder: 0.5, fire: 0.5 } },
  { name: 'a slow sunday', theme: 'day', weather: 'clear', group: 'jazz', levels: { music: 0.6, city: 0.2, nature: 0.25, purr: 0.15, vinyl: 0.35 } },
  { name: 'the radio hour', theme: 'night', weather: 'rain', group: 'radio', levels: { music: 0.6, rain: 0.45, fire: 0.2, vinyl: 0.45 } },
].map((r) => ({ ...r, levels: { ...BASE, ...r.levels } }));

// what a first visit sounds like: the original pairing of a clear day with birds and a rainy night
export const FIRST = {
  day: { weather: 'clear', levels: { ...BASE, ...WEATHER_SOUND.clear } },
  night: { weather: 'rain', levels: { ...BASE, ...WEATHER_SOUND.rain } },
};
