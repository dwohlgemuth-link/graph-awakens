export interface AwakeningAudio {
  tick(): void;
  rumble(duration?: number): void;
  impact(): void;
  crack(): void;
  assemble(): void;
  roar(): void;
  stop(): void;
}

export function createAwakeningAudio(): AwakeningAudio | null {
  const AudioContextClass = window.AudioContext;
  if (!AudioContextClass) return null;

  const context = new AudioContextClass();
  const master = context.createGain();
  master.gain.value = 0.48;
  master.connect(context.destination);
  void context.resume();

  const tone = (
    frequency: number,
    duration: number,
    volume: number,
    type: OscillatorType = "sine",
    endFrequency = frequency,
  ) => {
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, now);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, endFrequency), now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + Math.min(0.025, duration / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(gain);
    gain.connect(master);
    oscillator.start(now);
    oscillator.stop(now + duration + 0.02);
  };

  const noise = (duration: number, volume: number, cutoff: number) => {
    const length = Math.max(1, Math.floor(context.sampleRate * duration));
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      channel[i] = (Math.random() * 2 - 1) * (1 - i / length);
    }
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    filter.type = "lowpass";
    filter.frequency.value = cutoff;
    gain.gain.value = volume;
    source.buffer = buffer;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start();
  };

  return {
    tick: () => {
      tone(860, 0.045, 0.075, "triangle", 520);
      tone(1450, 0.024, 0.025, "sine", 900);
    },
    rumble: (duration = 1.4) => {
      tone(72, duration, 0.17, "sawtooth", 42);
      tone(51, duration * 0.82, 0.12, "sine", 35);
      noise(duration, 0.065, 180);
    },
    impact: () => {
      tone(118, 0.34, 0.25, "triangle", 35);
      noise(0.25, 0.14, 650);
    },
    crack: () => {
      noise(0.42, 0.16, 1100);
      tone(190, 0.36, 0.14, "sawtooth", 52);
      tone(44, 0.62, 0.2, "sine", 28);
    },
    assemble: () => {
      tone(580, 0.08, 0.055, "square", 210);
      tone(310, 0.11, 0.085, "triangle", 90);
    },
    roar: () => {
      tone(92, 1.15, 0.2, "sawtooth", 42);
      tone(63, 1.5, 0.18, "triangle", 31);
      tone(146, 0.72, 0.105, "sawtooth", 74);
      noise(1.05, 0.14, 900);
    },
    stop: () => {
      const now = context.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setTargetAtTime(0, now, 0.025);
      window.setTimeout(() => void context.close(), 120);
    },
  };
}
