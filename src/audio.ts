export interface AwakeningAudio {
  /** Schedules the whole intro on the audio clock, so it never drifts or stutters. */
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

export interface Soundscape {
  tick(at: number): void;
  land(at: number, strength: number): void;
  timeline(at: number): void;
  roar(at: number): void;
  slam(at: number): void;
}

type Param = AudioParam;

export function createSoundscape(context: BaseAudioContext, output: AudioNode): Soundscape {
  const rate = context.sampleRate;

  // ---- shared material ----------------------------------------------------
  const noise = context.createBuffer(1, rate * 4, rate);
  const white = noise.getChannelData(0);
  for (let i = 0; i < white.length; i += 1) white[i] = Math.random() * 2 - 1;

  const impulse = context.createBuffer(2, Math.floor(rate * 3.4), rate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = impulse.getChannelData(channel);
    let low = 0;
    for (let i = 0; i < data.length; i += 1) {
      const t = i / data.length;
      // The tail gets darker over time, like a large stone hall.
      const smoothing = 0.55 - 0.47 * Math.min(1, t * 2.2);
      low += (Math.random() * 2 - 1 - low) * smoothing;
      data[i] = low * Math.pow(1 - t, 3.2) * Math.min(1, i / (rate * 0.012));
    }
  }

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

  // ---- mix bus --------------------------------------------------------------
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -9;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.16;
  limiter.connect(output);
  const dry = context.createGain();
  dry.connect(limiter);
  const wet = context.createGain();
  wet.gain.value = 0.85;
  const reverb = context.createConvolver();
  reverb.buffer = impulse;
  reverb.connect(wet).connect(limiter);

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

  // ---- building blocks --------------------------------------------------------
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

  const tick = (at: number) => stone(at, 0.35, 1900, 0, 0.12);

  const land = (at: number, strength: number) => {
    const force = Math.max(0.1, Math.min(1, strength));
    stone(at, 0.2 + force * 0.4, 500 + Math.random() * 900, Math.random() * 1.4 - 0.7, 0.22);
  };

  const roar = (at: number) => {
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

    const contour = (voice: OscillatorNode, base: number) => {
      const pitch = voice.frequency;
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
      const voice = osc("sawtooth", base, at, length + 0.2);
      contour(voice, base);
      wobble.connect(voice.detune);
      const gain = context.createGain();
      gain.gain.value = volume;
      voice.connect(gain).connect(throat);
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
    boom(at + 0.02, 0.85, 95, 27, 1.5, 0.4);
    // The squares it spits out rattle past the listener.
    for (let i = 0; i < 44; i += 1) {
      stone(at + 0.12 + (i / 44) * 1.5, 0.07 + Math.random() * 0.1, 900 + Math.random() * 1900, Math.random() * 1.8 - 0.9, 0.2);
    }
  };

  /** Both fists: air rushes, impact, then rubble rains down and the screen cracks. */
  const slam = (at: number) => {
    sweep(at - 0.62, 0.62, 0.4, 170, 1300, 1.3, 0.94);
    boom(at, 1.0, 130, 24, 2.0, 0.5);
    boom(at + 0.035, 0.7, 210, 48, 0.5, 0.3);
    for (let i = 0; i < 16; i += 1) {
      snap(at + 0.01 + Math.pow(Math.random(), 2) * 0.4, 0.14 + Math.random() * 0.2, Math.random() * 1.8 - 0.9);
    }
    for (let i = 0; i < 18; i += 1) shard(at + 0.02 + Math.random() * 0.7, 0.07, Math.random() * 1.8 - 0.9);
    for (let i = 0; i < 38; i += 1) {
      stone(at + 0.5 + Math.random() * 1.2, 0.08 + Math.random() * 0.2, 300 + Math.random() * 900, Math.random() * 1.8 - 0.9, 0.3);
    }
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

  const timeline = (at: number) => {
    // 0-4 s: something is wrong with the page.
    drone(at + 0.7, 3.3, 0.18, 36.7);
    for (let t = 1.05; t < 2.45; ) {
      const tension = (t - 1.05) / 1.4;
      stone(at + t, 0.035 + tension * 0.11, 1500 + Math.random() * 1700, Math.random() - 0.5, 0.1);
      t += 0.12 - tension * 0.075 + Math.random() * 0.03;
    }
    stone(at + 2.5, 0.5, 1250, 0, 0.3);

    // 3.4-5.5 s: cracks run through the page, tension rises.
    for (let i = 0; i < 26; i += 1) {
      const t = 3.44 + Math.pow(i / 26, 0.8) * 1.15 + Math.random() * 0.05;
      snap(at + t, 0.07 + Math.random() * 0.13, Math.random() * 1.6 - 0.8);
    }
    boom(at + 4.0, 0.42, 82, 34, 0.9);
    sweep(at + 4.3, 1.2, 0.2, 180, 2600, 1.1, 0.97);
    drone(at + 4.2, 1.3, 0.18, 41.2);

    // 5.5 s: the page shatters.
    boom(at + 5.5, 1.0, 120, 26, 2.1, 0.5);
    const blast = context.createGain();
    decay(blast.gain, at + 5.5, 0.6, 0.002, 0.8);
    const blastTone = filter("lowpass", 9000);
    blastTone.frequency.setValueAtTime(9000, at + 5.5);
    blastTone.frequency.exponentialRampToValueAtTime(350, at + 6.3);
    hiss(at + 5.5, 1.5).connect(blastTone).connect(blast).connect(channel(0.55));
    for (let i = 0; i < 46; i += 1) {
      const t = Math.pow(Math.random(), 1.9) * 1.35;
      shard(at + 5.51 + t, 0.11 * (1 - t * 0.5), Math.random() * 1.8 - 0.9);
    }

    // 7-9.4 s: thousands of cubes rush together.
    sweep(at + 6.7, 2.5, 0.13, 130, 1100, 0.8, 0.8);
    drone(at + 6.6, 3.0, 0.2, 32.7);
    for (let i = 0; i < 120; i += 1) {
      const u = i / 120;
      const t = 7.1 + 2.15 * (0.5 - Math.cos(Math.PI * (0.12 + u * 0.8)) * 0.5);
      stone(at + t + Math.random() * 0.03, 0.04 + Math.random() * 0.09, 320 + Math.random() * 1200, Math.random() * 1.6 - 0.8, 0.24);
    }
    [8.0, 8.55, 9.1, 9.45].forEach((t, i) => boom(at + t, 0.22 + i * 0.05, 74 - i * 4, 31, 0.6, 0.4));

    for (let t = 7.55; t < 9.8; t += 0.09 + Math.random() * 0.14) zap(at + t, 0.16, Math.random() * 1.6 - 0.8);

    // 9.95 s: the eyes open.
    const braam = context.createGain();
    envelope(braam.gain, at + 9.92, [
      [0, 0],
      [0.05, 0.5],
      [0.35, 0.3],
      [1.0, 0],
    ]);
    const braamTone = filter("lowpass", 260, 2);
    envelope(braamTone.frequency, at + 9.92, [
      [0, 160],
      [0.12, 1100],
      [0.9, 180],
    ]);
    for (const frequency of [36.7, 55, 73.6, 110.4]) {
      osc("sawtooth", frequency, at + 9.92, 1.1).connect(braamTone);
    }
    braamTone.connect(saturate(1.8)).connect(braam).connect(channel(0.6));

    // Inhale, then the roar.
    sweep(at + 10.42, 0.5, 0.42, 260, 1500, 1.6, 0.92);
    roar(at + 10.95);

    // 14 s: the fists come down. Afterwards a slow heartbeat remains.
    slam(at + 14);
    for (let i = 0; i < 12; i += 1) {
      const beat = Math.ceil((15.6 + i / 1.15) * 1.15) / 1.15;
      boom(at + beat, 0.16, 62, 38, 0.22, 0.15);
      boom(at + beat + 0.21, 0.1, 56, 36, 0.2, 0.15);
    }
  };

  return { tick, land, timeline, roar, slam };
}

export function createAwakeningAudio(): AwakeningAudio | null {
  if (!window.AudioContext) return null;
  const context = new AudioContext({ latencyHint: "interactive" });
  const master = context.createGain();
  master.gain.value = 1;
  master.connect(context.destination);
  void context.resume();
  const sound = createSoundscape(context, master);
  let lastLanding = 0;
  let startedAt: number | null = null;

  return {
    start: (lead) => {
      startedAt = context.currentTime + lead;
      sound.timeline(startedAt);
    },
    tick: () => sound.tick(context.currentTime + 0.01),
    land: (strength) => {
      const now = context.currentTime;
      if (now - lastLanding < 0.018) return;
      lastLanding = now;
      sound.land(now + 0.005, strength);
    },
    roar: (at) => sound.roar(Math.max(context.currentTime, (startedAt ?? 0) + at)),
    slam: (at) => sound.slam(Math.max(context.currentTime, (startedAt ?? 0) + at)),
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
      master.gain.setTargetAtTime(0, context.currentTime, 0.04);
      window.setTimeout(() => void context.close(), 250);
    },
  };
}
