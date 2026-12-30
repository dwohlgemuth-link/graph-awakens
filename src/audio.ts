export interface AwakeningAudio {
  /** Resolves when the soundtrack is ready to play. */
  ready: Promise<void>;
  /** Plays the whole intro on the audio clock, so it never drifts. */
  start(lead: number): void;
  tick(): void;
  land(strength: number): void;
  /** Both take a time on the show's clock, the same one that position() reports. */
  roar(at: number): void;
  slam(at: number): void;
  /**
   * How many seconds of the show the listener has heard at the given performance time,
   * including the delay of the speakers or headphones. Null while no sound is running.
   */
  position(now: number): number | null;
  stop(): void;
}

type Param = AudioParam;

const RATE = 48000;

// ---- shared material --------------------------------------------------------
function createMaterial() {
  const noise = new AudioBuffer({ numberOfChannels: 1, length: RATE * 4, sampleRate: RATE });
  const white = noise.getChannelData(0);
  for (let i = 0; i < white.length; i += 1) white[i] = Math.random() * 2 - 1;

  const impulse = new AudioBuffer({ numberOfChannels: 2, length: Math.floor(RATE * 3.4), sampleRate: RATE });
  for (let channel = 0; channel < 2; channel += 1) {
    const data = impulse.getChannelData(channel);
    let low = 0;
    for (let i = 0; i < data.length; i += 1) {
      const t = i / data.length;
      // The tail gets darker over time, like a large stone hall.
      const smoothing = 0.55 - 0.47 * Math.min(1, t * 2.2);
      low += (Math.random() * 2 - 1 - low) * smoothing;
      data[i] = low * Math.pow(1 - t, 3.2) * Math.min(1, i / (RATE * 0.012));
    }
  }
  return { noise, impulse };
}
type Material = ReturnType<typeof createMaterial>;

// ---- instruments ------------------------------------------------------------
function createBlocks(context: BaseAudioContext, { noise, impulse }: Material) {
  const saturate = (amount: number) => {
    const curve = new Float32Array(2048);
    for (let i = 0; i < curve.length; i += 1) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
    }
    const shaper = context.createWaveShaper();
    shaper.curve = curve;
    shaper.oversample = "4x";
    return shaper;
  };

  const dry = context.createGain();
  dry.connect(context.destination);
  const wet = context.createGain();
  wet.gain.value = 0.85;
  const reverb = context.createConvolver();
  reverb.buffer = impulse;
  reverb.connect(wet).connect(context.destination);

  const channel = (send: number, pan = 0): GainNode => {
    const input = context.createGain();
    const panner = context.createStereoPanner();
    panner.pan.value = pan;
    const toReverb = context.createGain();
    toReverb.gain.value = send;
    input.connect(panner);
    panner.connect(dry);
    panner.connect(toReverb).connect(reverb);
    return input;
  };

  const envelope = (param: Param, at: number, points: Array<[number, number]>) => {
    param.setValueAtTime(points[0][1], at + points[0][0]);
    for (const [time, value] of points.slice(1)) param.linearRampToValueAtTime(value, at + time);
  };
  const decay = (param: Param, at: number, peak: number, attack: number, length: number) => {
    param.setValueAtTime(0, at);
    param.linearRampToValueAtTime(peak, at + attack);
    param.setTargetAtTime(0, at + attack, length / 4.5);
  };

  const hiss = (at: number, length: number, rateFactor = 1) => {
    const source = context.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    source.playbackRate.value = rateFactor;
    source.start(at, Math.random() * 3);
    source.stop(at + length);
    return source;
  };
  const osc = (type: OscillatorType, frequency: number, at: number, length: number) => {
    const oscillator = context.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, at);
    oscillator.start(at);
    oscillator.stop(at + length);
    return oscillator;
  };
  const filter = (type: BiquadFilterType, frequency: number, q = 0.7) => {
    const node = context.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    return node;
  };

  /** Short filtered click: the sound of one stone cube touching something. */
  const stone = (at: number, volume: number, pitch: number, pan = 0, send = 0.18) => {
    const gain = context.createGain();
    decay(gain.gain, at, volume, 0.0015, 0.05 + 40 / pitch);
    const body = filter("bandpass", pitch, 3.2);
    hiss(at, 0.3).connect(body).connect(gain);
    const knock = osc("sine", pitch * 0.42, at, 0.3);
    knock.frequency.exponentialRampToValueAtTime(pitch * 0.2, at + 0.09);
    const knockGain = context.createGain();
    decay(knockGain.gain, at, volume * 0.6, 0.001, 0.09);
    knock.connect(knockGain);
    const out = channel(send, pan);
    gain.connect(out);
    knockGain.connect(out);
  };

  /** Deep cinematic hit: pitch-dropping sub with a soft transient. */
  const boom = (at: number, volume: number, from: number, to: number, length: number, send = 0.3) => {
    const sub = osc("sine", from, at, length + 0.3);
    sub.frequency.exponentialRampToValueAtTime(to, at + length * 0.45);
    const subGain = context.createGain();
    decay(subGain.gain, at, volume, 0.006, length);
    const drive = saturate(2.4); // adds overtones so it is audible on phone speakers
    sub.connect(subGain).connect(drive);
    const thud = filter("lowpass", 420);
    const thudGain = context.createGain();
    decay(thudGain.gain, at, volume * 0.8, 0.003, 0.22);
    hiss(at, 0.5).connect(thud).connect(thudGain);
    const out = channel(send);
    drive.connect(out);
    thudGain.connect(out);
  };

  /** Brittle snap used for the spreading cracks. */
  const snap = (at: number, volume: number, pan: number) => {
    const gain = context.createGain();
    decay(gain.gain, at, volume, 0.0008, 0.07);
    hiss(at, 0.25, 1.4)
      .connect(filter("highpass", 1400 + Math.random() * 1800))
      .connect(gain)
      .connect(channel(0.4, pan));
    stone(at, volume * 0.6, 900 + Math.random() * 900, pan, 0.35);
  };

  const shard = (at: number, volume: number, pan: number) => {
    const base = 1700 + Math.random() * 3800;
    const out = channel(0.5, pan);
    [1, 1.47, 2.09].forEach((ratio, index) => {
      const partial = osc("sine", base * ratio, at, 0.6);
      const gain = context.createGain();
      decay(gain.gain, at, (volume * 0.5) / (index + 1), 0.001, 0.3 / (index + 1));
      partial.connect(gain).connect(out);
    });
  };

  const sweep = (
    at: number,
    length: number,
    volume: number,
    from: number,
    to: number,
    q: number,
    peakAt = 0.9,
  ) => {
    const band = filter("bandpass", from, q);
    band.frequency.setValueAtTime(from, at);
    band.frequency.exponentialRampToValueAtTime(to, at + length);
    const gain = context.createGain();
    envelope(gain.gain, at, [
      [0, 0],
      [length * peakAt, volume],
      [length, 0],
    ]);
    hiss(at, length + 0.05).connect(band).connect(gain).connect(channel(0.35));
  };

  const drone = (at: number, length: number, volume: number, frequency: number) => {
    const low = filter("lowpass", 90, 1.2);
    low.frequency.setValueAtTime(90, at);
    low.frequency.linearRampToValueAtTime(320, at + length);
    const gain = context.createGain();
    envelope(gain.gain, at, [
      [0, 0],
      [length * 0.85, volume],
      [length, 0],
    ]);
    for (const detune of [-9, 0, 11]) {
      const voice = osc("sawtooth", frequency, at, length + 0.05);
      voice.detune.value = detune;
      voice.connect(low);
    }
    low.connect(gain).connect(channel(0.3));
  };

  /** The voice of the monster: growling throat with a moving mouth. */
  const voice = (at: number) => {
    const length = 2.0;
    const out = channel(0.42);
    const drive = saturate(3.2);
    const throat = context.createGain();
    throat.gain.value = 1;

    // Growl: two chaotic tremolos chop the voice, like loose vocal folds.
    const chop = context.createGain();
    chop.gain.setValueAtTime(0.62, at);
    for (const [frequency, depth] of [
      [27, 0.3],
      [41, 0.2],
    ]) {
      const lfo = osc("sawtooth", frequency, at, length + 0.3);
      lfo.frequency.linearRampToValueAtTime(frequency * 0.62, at + length);
      const amount = context.createGain();
      amount.gain.value = depth;
      lfo.connect(amount).connect(chop.gain);
    }

    const contour = (string: OscillatorNode, base: number) => {
      const pitch = string.frequency;
      pitch.setValueAtTime(base * 0.75, at);
      pitch.linearRampToValueAtTime(base * 1.55, at + 0.2);
      pitch.linearRampToValueAtTime(base * 1.3, at + 0.85);
      pitch.exponentialRampToValueAtTime(base * 0.52, at + length);
    };
    const wobble = context.createGain();
    wobble.gain.value = 260;
    hiss(at, length + 0.2, 0.02).connect(wobble);
    for (const [base, volume] of [
      [46, 0.5],
      [69.5, 0.34],
      [93, 0.26],
      [141, 0.12],
    ]) {
      const string = osc("sawtooth", base, at, length + 0.2);
      contour(string, base);
      wobble.connect(string.detune);
      const gain = context.createGain();
      gain.gain.value = volume;
      string.connect(gain).connect(throat);
    }
    const breath = context.createGain();
    breath.gain.value = 0.55;
    hiss(at, length + 0.2, 0.8).connect(filter("lowpass", 3200)).connect(breath).connect(throat);
    throat.connect(chop);

    // Moving mouth formants: closed -> wide open -> closing.
    for (const [start, open, end, q, volume] of [
      [260, 620, 300, 4, 1.5],
      [620, 1180, 700, 5, 1.0],
      [1900, 2600, 2000, 5, 0.42],
    ]) {
      const formant = filter("bandpass", start, q);
      envelope(formant.frequency, at, [
        [0, start],
        [0.24, open],
        [1.1, open * 0.92],
        [length, end],
      ]);
      const gain = context.createGain();
      gain.gain.value = volume;
      chop.connect(formant).connect(gain).connect(drive);
    }
    const chest = context.createGain();
    chest.gain.value = 0.55;
    chop.connect(filter("lowpass", 170)).connect(chest).connect(drive);

    const amp = context.createGain();
    envelope(amp.gain, at, [
      [0, 0],
      [0.09, 0.85],
      [0.24, 1],
      [1.05, 0.88],
      [1.55, 0.42],
      [length, 0],
    ]);
    drive.connect(amp).connect(out);
  };

  /** Electric crackle for the lightning. */
  const zap = (at: number, volume: number, pan: number) => {
    const length = 0.07 + Math.random() * 0.12;
    const buzz = osc("sawtooth", 95 + Math.random() * 70, at, length + 0.05);
    const gate = context.createGain();
    gate.gain.setValueAtTime(0, at);
    for (let t = 0; t < length; t += 0.011) gate.gain.setValueAtTime(Math.random() < 0.55 ? volume : volume * 0.1, at + t);
    gate.gain.setValueAtTime(0, at + length);
    const band = filter("bandpass", 1800 + Math.random() * 2400, 0.8);
    buzz.connect(band);
    hiss(at, length + 0.05).connect(band);
    band.connect(gate).connect(channel(0.4, pan));
  };

  /** The page bursts. */
  const blast = (at: number) => {
    const blast = context.createGain();
    decay(blast.gain, at, 0.6, 0.002, 0.8);
    const blastTone = filter("lowpass", 9000);
    blastTone.frequency.setValueAtTime(9000, at);
    blastTone.frequency.exponentialRampToValueAtTime(350, at + 0.8);
    hiss(at, 1.5).connect(blastTone).connect(blast).connect(channel(0.55));
  };

  /** The low brass hit when the eyes open. */
  const braam = (at: number) => {
    const swell = context.createGain();
    envelope(swell.gain, at, [
      [0, 0],
      [0.05, 0.5],
      [0.35, 0.3],
      [1.0, 0],
    ]);
    const braamTone = filter("lowpass", 260, 2);
    envelope(braamTone.frequency, at, [
      [0, 160],
      [0.12, 1100],
      [0.9, 180],
    ]);
    for (const frequency of [36.7, 55, 73.6, 110.4]) {
      osc("sawtooth", frequency, at, 1.1).connect(braamTone);
    }
    braamTone.connect(saturate(1.8)).connect(swell).connect(channel(0.6));
  };

  return { stone, boom, snap, shard, sweep, drone, voice, zap, blast, braam };
}
type Blocks = ReturnType<typeof createBlocks>;

// ---- score --------------------------------------------------------------------
const roar = (b: Blocks, at: number) => {
  b.voice(at);
  b.boom(at + 0.02, 0.85, 95, 27, 1.5, 0.4);
  // The squares it spits out rattle past the listener.
  for (let i = 0; i < 44; i += 1) {
    b.stone(at + 0.12 + (i / 44) * 1.5, 0.07 + Math.random() * 0.1, 900 + Math.random() * 1900, Math.random() * 1.8 - 0.9, 0.2);
  }
};

/** Both fists: air rushes, impact, then rubble rains down and the screen cracks. */
const slam = (b: Blocks, at: number) => {
  b.sweep(at - 0.62, 0.62, 0.4, 170, 1300, 1.3, 0.94);
  b.boom(at, 1.0, 130, 24, 2.0, 0.5);
  b.boom(at + 0.035, 0.7, 210, 48, 0.5, 0.3);
  for (let i = 0; i < 16; i += 1) {
    b.snap(at + 0.01 + Math.pow(Math.random(), 2) * 0.4, 0.14 + Math.random() * 0.2, Math.random() * 1.8 - 0.9);
  }
  for (let i = 0; i < 18; i += 1) b.shard(at + 0.02 + Math.random() * 0.7, 0.07, Math.random() * 1.8 - 0.9);
  for (let i = 0; i < 38; i += 1) {
    b.stone(at + 0.5 + Math.random() * 1.2, 0.08 + Math.random() * 0.2, 300 + Math.random() * 900, Math.random() * 1.8 - 0.9, 0.3);
  }
};

const timeline = (b: Blocks, at: number) => {
  // 0-4 s: something is wrong with the page.
  b.drone(at + 0.7, 3.3, 0.18, 36.7);
  for (let t = 1.05; t < 2.45; ) {
    const tension = (t - 1.05) / 1.4;
    b.stone(at + t, 0.035 + tension * 0.11, 1500 + Math.random() * 1700, Math.random() - 0.5, 0.1);
    t += 0.12 - tension * 0.075 + Math.random() * 0.03;
  }
  b.stone(at + 2.5, 0.5, 1250, 0, 0.3);

  // 3.4-5.5 s: cracks run through the page, tension rises.
  for (let i = 0; i < 26; i += 1) {
    const t = 3.44 + Math.pow(i / 26, 0.8) * 1.15 + Math.random() * 0.05;
    b.snap(at + t, 0.07 + Math.random() * 0.13, Math.random() * 1.6 - 0.8);
  }
  b.boom(at + 4.0, 0.42, 82, 34, 0.9);
  b.sweep(at + 4.3, 1.2, 0.2, 180, 2600, 1.1, 0.97);
  b.drone(at + 4.2, 1.3, 0.18, 41.2);

  // 5.5 s: the page shatters.
  b.boom(at + 5.5, 1.0, 120, 26, 2.1, 0.5);
  b.blast(at + 5.5);
  for (let i = 0; i < 46; i += 1) {
    const t = Math.pow(Math.random(), 1.9) * 1.35;
    b.shard(at + 5.51 + t, 0.11 * (1 - t * 0.5), Math.random() * 1.8 - 0.9);
  }

  // 7-9.4 s: thousands of cubes rush together.
  b.sweep(at + 6.7, 2.5, 0.13, 130, 1100, 0.8, 0.8);
  b.drone(at + 6.6, 3.0, 0.2, 32.7);
  for (let i = 0; i < 120; i += 1) {
    const u = i / 120;
    const t = 7.1 + 2.15 * (0.5 - Math.cos(Math.PI * (0.12 + u * 0.8)) * 0.5);
    b.stone(at + t + Math.random() * 0.03, 0.04 + Math.random() * 0.09, 320 + Math.random() * 1200, Math.random() * 1.6 - 0.8, 0.24);
  }
  [8.0, 8.55, 9.1, 9.45].forEach((t, i) => b.boom(at + t, 0.22 + i * 0.05, 74 - i * 4, 31, 0.6, 0.4));

  for (let t = 7.55; t < 9.8; t += 0.09 + Math.random() * 0.14) b.zap(at + t, 0.16, Math.random() * 1.6 - 0.8);

  // 9.95 s: the eyes open.
  b.braam(at + 9.92);

  // Inhale, then the roar.
  b.sweep(at + 10.42, 0.5, 0.42, 260, 1500, 1.6, 0.92);
  roar(b, at + 10.95);

  // 14 s: the fists come down. Afterwards a slow heartbeat remains.
  slam(b, at + 14);
  for (let i = 0; i < 12; i += 1) {
    const beat = Math.ceil((15.6 + i / 1.15) * 1.15) / 1.15;
    b.boom(at + beat, 0.16, 62, 38, 0.22, 0.15);
    b.boom(at + beat + 0.21, 0.1, 56, 36, 0.2, 0.15);
  }
};

// ---- rendering ------------------------------------------------------------------
interface Cue {
  at: number;
  play(blocks: Blocks, offset: number): void;
}

/** Writes a score down as a list of cues instead of playing it. */
function writeDown(score: (blocks: Blocks) => void): Cue[] {
  const cues: Cue[] = [];
  const recorder = new Proxy({} as Blocks, {
    get: (_, name: string) => (at: number, ...rest: unknown[]) => {
      cues.push({
        at,
        play: (blocks, offset) =>
          (blocks as unknown as Record<string, (at: number, ...rest: unknown[]) => void>)[name](at - offset, ...rest),
      });
    },
  });
  score(recorder);
  return cues;
}

/** Longest instrument plus the reverb tail. */
const TAIL = 6.6;
const PART = 4;

/**
 * Renders a score ahead of time. Playing its thousands of voices live overloads the
 * browser's audio thread next to a 3D scene, which is audible as gaps and crackling.
 */
async function render(material: Material, seconds: number, score: (blocks: Blocks) => void): Promise<AudioBuffer> {
  const cues = writeDown(score);
  const result = new AudioBuffer({ numberOfChannels: 2, length: Math.ceil(seconds * RATE), sampleRate: RATE });
  const parts: Promise<void>[] = [];
  for (let from = 0; from < seconds; from += PART) {
    const own = cues.filter((cue) => cue.at >= from && cue.at < from + PART);
    if (own.length === 0) continue;
    // Hands control back to the page between the parts, so it never freezes.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const length = Math.ceil(Math.min(PART + TAIL, seconds - from) * RATE);
    const context = new OfflineAudioContext(2, length, RATE);
    const blocks = createBlocks(context, material);
    for (const cue of own) cue.play(blocks, from);
    parts.push(
      context.startRendering().then((part) => {
        const offset = Math.round(from * RATE);
        for (let channel = 0; channel < 2; channel += 1) {
          const target = result.getChannelData(channel);
          const source = part.getChannelData(channel);
          const end = Math.min(source.length, target.length - offset);
          for (let i = 0; i < end; i += 1) target[offset + i] += source[i];
        }
      }),
    );
  }
  await Promise.all(parts);
  return result;
}

/** The slam's rushing air starts before the impact, so its recording does too. */
const SLAM_LEAD = 0.7;
const LANDINGS = 10;

async function renderSounds() {
  const material = createMaterial();
  const landing = (b: Blocks) => {
    for (let i = 0; i < LANDINGS; i += 1) b.stone(i * 0.5, 1, 500 + Math.random() * 900, Math.random() * 1.4 - 0.7, 0.22);
  };
  const [intro, tick, landings, roars, slams] = await Promise.all([
    render(material, 28, (b) => timeline(b, 0)),
    render(material, 1.5, (b) => b.stone(0, 0.35, 1900, 0, 0.12)),
    render(material, LANDINGS * 0.5, landing),
    render(material, 5.5, (b) => roar(b, 0)),
    render(material, 6.5, (b) => slam(b, SLAM_LEAD)),
  ]);
  return { intro, tick, landings, roars, slams };
}
type Sounds = Awaited<ReturnType<typeof renderSounds>>;

let prepared: Promise<Sounds> | undefined;

/** Starts rendering the soundtrack in the background; the work is done only once. */
export function prepareAudio(): Promise<Sounds> {
  prepared ??= renderSounds().catch((error) => {
    prepared = undefined;
    throw error;
  });
  return prepared;
}

export function createAwakeningAudio(): AwakeningAudio | null {
  if (!window.AudioContext || !window.OfflineAudioContext) return null;
  // Slightly larger blocks than "interactive": the picture follows the sound anyway.
  const context = new AudioContext({ latencyHint: "balanced" });
  const master = context.createGain();
  master.connect(context.destination);
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -9;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.16;
  limiter.connect(master);
  void context.resume();

  let sounds: Sounds | undefined;
  let stopped = false;
  const ready = prepareAudio().then(
    (result) => {
      sounds = result;
    },
    () => undefined, // Without sound the show still goes on.
  );
  let lastLanding = 0;
  let startedAt: number | null = null;

  const play = (buffer: AudioBuffer | undefined, at: number, offset = 0, length?: number, volume = 1) => {
    if (!buffer || stopped) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    const gain = context.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(limiter);
    // Whatever should already have been heard is skipped, so the rest stays in time.
    const late = Math.max(0, context.currentTime - at);
    source.start(at + late, offset + late, length);
    source.onended = () => gain.disconnect();
  };

  return {
    ready,
    start: (lead) => {
      startedAt = context.currentTime + lead;
      const at = startedAt;
      // On a slow device the sound may be ready later; it then joins in at the right place.
      if (sounds) play(sounds.intro, at);
      else void ready.then(() => play(sounds?.intro, at));
    },
    tick: () => {
      void ready.then(() => {
        if (startedAt === null) play(sounds?.tick, context.currentTime + 0.01);
      });
    },
    land: (strength) => {
      const now = context.currentTime;
      if (now - lastLanding < 0.018) return;
      lastLanding = now;
      const force = Math.max(0.1, Math.min(1, strength));
      play(sounds?.landings, now + 0.005, Math.floor(Math.random() * LANDINGS) * 0.5, 0.48, 0.2 + force * 0.4);
    },
    roar: (at) => play(sounds?.roars, (startedAt ?? 0) + at),
    slam: (at) => play(sounds?.slams, (startedAt ?? 0) + at - SLAM_LEAD),
    position: (now) => {
      if (startedAt === null || context.state !== "running") return null;
      const estimate = context.currentTime - (context.outputLatency || context.baseLatency || 0);
      const stamp = context.getOutputTimestamp?.();
      const measured = stamp?.performanceTime
        ? (stamp.contextTime ?? 0) + (now - stamp.performanceTime) / 1000
        : estimate;
      // Some browsers report nonsense right after the start.
      return (Math.abs(measured - estimate) < 0.5 ? measured : estimate) - startedAt;
    },
    stop: () => {
      stopped = true;
      master.gain.setTargetAtTime(0, context.currentTime, 0.04);
      window.setTimeout(() => void context.close(), 250);
    },
  };
}
