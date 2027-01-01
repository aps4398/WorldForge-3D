import { AudioSettings, SoundConfig } from '../types/world';

class WorldAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private ambienceSource: AudioBufferSourceNode | null = null;
  private musicInterval: number | null = null;
  private settings: AudioSettings = {
    master: 0.65,
    ambience: 0.4,
    sfx: 0.7,
    music: 0.28,
    muted: false,
  };
  private currentAmbience: SoundConfig['ambience'] = 'forest';
  private started = false;

  public unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.ambienceGain = this.ctx.createGain();
    this.sfxGain = this.ctx.createGain();
    this.musicGain = this.ctx.createGain();

    this.ambienceGain.connect(this.masterGain);
    this.sfxGain.connect(this.masterGain);
    this.musicGain.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);
    this.applySettings(this.settings);
  }

  public applySettings(next: AudioSettings) {
    this.settings = next;
    if (!this.ctx || !this.masterGain || !this.ambienceGain || !this.sfxGain || !this.musicGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(next.muted ? 0 : next.master, now, 0.05);
    this.ambienceGain.gain.setTargetAtTime(next.ambience * 0.22, now, 0.08);
    this.sfxGain.gain.setTargetAtTime(next.sfx * 0.5, now, 0.05);
    this.musicGain.gain.setTargetAtTime(next.music * 0.16, now, 0.1);
  }

  public startAmbience(type: SoundConfig['ambience'], mood: SoundConfig['musicMood'] = 'heroic') {
    this.unlock();
    if (!this.ctx || !this.ambienceGain) return;
    if (this.started && this.currentAmbience === type) return;
    this.stopAmbience();
    this.started = true;
    this.currentAmbience = type;

    // Synthesize filtered noise buffer for wind / rain / forest / cyber hum
    const length = this.ctx.sampleRate * 3;
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.02 * white) / 1.02;
      data[i] = type === 'rain' ? white * 0.45 : lastOut * 3.2;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = type === 'rain' ? 'bandpass' : 'lowpass';
    filter.frequency.value = type === 'rain' ? 1400 : type === 'cyber' ? 220 : type === 'wind' ? 420 : 520;
    filter.Q.value = type === 'rain' ? 0.8 : 1.5;

    src.connect(filter);
    filter.connect(this.ambienceGain);
    src.start();
    this.ambienceSource = src;

    // Gentle procedural ambient chord pulse
    const chords: Record<SoundConfig['musicMood'], number[][]> = {
      heroic: [[196, 293.66, 392], [220, 329.63, 440], [174.61, 261.63, 349.23], [196, 246.94, 392]],
      calm: [[174.61, 220, 261.63], [196, 246.94, 293.66], [164.81, 246.94, 329.63], [146.83, 220, 293.66]],
      mysterious: [[146.83, 220, 261.63], [130.81, 196, 246.94], [138.59, 207.65, 246.94], [146.83, 174.61, 220]],
      tense: [[110, 164.81, 207.65], [103.83, 155.56, 196], [116.54, 174.61, 220]],
      synth: [[130.81, 196, 261.63], [146.83, 220, 293.66], [164.81, 246.94, 329.63]],
    };
    const prog = chords[mood] || chords.heroic;
    let step = 0;

    const playChord = () => {
      if (!this.ctx || !this.musicGain || this.settings.muted || this.settings.music <= 0.01) return;
      const notes = prog[step % prog.length];
      step++;
      const now = this.ctx.currentTime;
      notes.forEach((freq) => {
        const osc = this.ctx!.createOscillator();
        const g = this.ctx!.createGain();
        osc.type = mood === 'synth' ? 'sawtooth' : 'triangle';
        const lp = this.ctx!.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = mood === 'synth' ? 680 : 540;
        osc.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.28, now + 1.1);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 4.4);
        osc.connect(lp);
        lp.connect(g);
        g.connect(this.musicGain!);
        osc.start(now);
        osc.stop(now + 4.6);
      });
    };

    playChord();
    this.musicInterval = window.setInterval(playChord, 4800);
  }

  public stopAmbience() {
    this.started = false;
    if (this.ambienceSource) {
      try {
        this.ambienceSource.stop();
        this.ambienceSource.disconnect();
      } catch {
        // ignore stopped source
      }
      this.ambienceSource = null;
    }
    if (this.musicInterval !== null) {
      clearInterval(this.musicInterval);
      this.musicInterval = null;
    }
  }

  public playFootstep(sprinting = false) {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    const base = sprinting ? 135 : 108;
    osc.frequency.setValueAtTime(base + Math.random() * 28, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.065);
    g.gain.setValueAtTime(sprinting ? 0.2 : 0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  public playJump() {
    this.unlock();
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(360, now + 0.14);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playLand() {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(92, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.1);
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playAttack(hit = false) {
    this.unlock();
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = hit ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(hit ? 240 : 320, now);
    osc.frequency.exponentialRampToValueAtTime(hit ? 65 : 110, now + (hit ? 0.16 : 0.11));
    g.gain.setValueAtTime(hit ? 0.35 : 0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (hit ? 0.18 : 0.12));
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playChime(type: 'pickup' | 'chest' | 'quest' | 'portal' | 'talk' = 'pickup') {
    this.unlock();
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const sequences: Record<string, number[]> = {
      pickup: [523.25, 659.25],
      chest: [392, 523.25, 659.25, 783.99],
      quest: [440, 554.37, 659.25, 880],
      portal: [261.63, 392, 523.25],
      talk: [340, 390],
    };
    const notes = sequences[type];
    const now = this.ctx.currentTime;
    notes.forEach((f, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = type === 'portal' ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.085);
      g.gain.setValueAtTime(0.001, now + i * 0.085);
      g.gain.linearRampToValueAtTime(0.24, now + i * 0.085 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.085 + 0.32);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(now + i * 0.085);
      osc.stop(now + i * 0.085 + 0.35);
    });
  }
}

export const soundEngine = new WorldAudioEngine();
