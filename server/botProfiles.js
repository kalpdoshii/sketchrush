export const BOT_PERSONALITIES = ['artist', 'speedster', 'beginner', 'chaotic', 'master'];

export const BOT_PROFILES = {
  beginner: {
    id: 'beginner',
    label: 'Beginner',
    namePool: ['TinyBot', 'NoobBot', 'DoodleKid'],
    stepMs: 80,
    gapMs: 380,
    completeness: 0.72, // skips final detail strokes
    jitter: 0.012,
    guessChance: 0.25,
    guessDelayRange: [28000, 42000],
    reactChance: 0.4,
    quips: ['Wait... is that a blob?', 'Hmm hard one!', 'Maybe a circle?', 'Uh... potato?'],
  },
  artist: {
    id: 'artist',
    label: 'Artist',
    namePool: ['SketchBot', 'VanBot', 'DaVinciBot'],
    stepMs: 55,
    gapMs: 280,
    completeness: 1.0,
    jitter: 0.002,
    guessChance: 0.48,
    guessDelayRange: [20000, 34000],
    reactChance: 0.7,
    quips: ['Nice composition!', 'Ooh lovely lines!', 'Hmm, interesting shading...', 'Classic silhouette!'],
  },
  speedster: {
    id: 'speedster',
    label: 'Speedster',
    namePool: ['TurboBot', 'FlashBot', 'ZipBot'],
    stepMs: 22,
    gapMs: 120,
    completeness: 0.8,
    jitter: 0.006,
    guessChance: 0.5,
    guessDelayRange: [9000, 18000],
    reactChance: 0.55,
    quips: ['GO GO GO!', 'Too slow!', 'Is it a rocket?!', 'SPEED!'],
  },
  chaotic: {
    id: 'chaotic',
    label: 'Chaotic',
    namePool: ['ChaosBot', 'GlitchBot', 'PixelBot'],
    stepMs: 42,
    gapMs: 200,
    completeness: 0.9,
    jitter: 0.02, // playful wobble
    randomColors: true,
    guessChance: 0.55,
    guessDelayRange: [12000, 30000],
    reactChance: 0.85,
    quips: ['DEFINITELY A BANANA!', 'Abstract masterpiece!', 'Is it screaming?', 'UFO! Wait no, cheese!'],
  },
  master: {
    id: 'master',
    label: 'Master',
    namePool: ['MasterBot', 'GrandBot', 'OracleBot'],
    stepMs: 38,
    gapMs: 180,
    completeness: 1.0,
    jitter: 0,
    guessChance: 0.72,
    guessDelayRange: [11000, 22000],
    reactChance: 0.6,
    quips: ['I see the pattern.', 'Almost got it...', 'Elegant stroke work.', 'Aha, interesting choice!'],
  },
};

export function getBotProfile(id) {
  return BOT_PROFILES[id] || BOT_PROFILES.artist;
}
