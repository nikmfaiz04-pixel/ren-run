(function () {
  'use strict';

  class RenAudio {
    constructor() {
      this.ctx = null;
      this.enabled = true;
      this.stepToggle = false;
    }

    init() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    setEnabled(flag) {
      this.enabled = Boolean(flag);
      if (this.enabled) this.init();
    }

    toggle() {
      this.setEnabled(!this.enabled);
      return this.enabled;
    }

    _tone(freqStart, freqEnd, duration, type = 'sine', gainPeak = 0.14, delay = 0) {
      if (!this.enabled) return;
      this.init();
      if (!this.ctx) return;

      const t0 = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, t0);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
      }

      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(gainPeak, t0 + Math.min(0.015, duration * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + duration + 0.01);
    }

    _noise(duration, filterFreq = 900, gainPeak = 0.12) {
      if (!this.enabled) return;
      this.init();
      if (!this.ctx) return;

      const sampleRate = this.ctx.sampleRate;
      const frameCount = Math.max(1, Math.floor(sampleRate * duration));
      const buffer = this.ctx.createBuffer(1, frameCount, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < frameCount; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / frameCount);
      }

      const src = this.ctx.createBufferSource();
      src.buffer = buffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = filterFreq;
      filter.Q.value = 1.1;

      const gain = this.ctx.createGain();
      const t0 = this.ctx.currentTime;
      gain.gain.setValueAtTime(gainPeak, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(t0);
    }

    playLaneSwitch(dir) {
      const base = dir < 0 ? 310 : 350;
      this._tone(base, base * 1.45, 0.09, 'triangle', 0.12);
      this._noise(0.06, 1400, 0.05);
    }

    playJump() {
      this._tone(210, 540, 0.18, 'sine', 0.16);
      this._tone(320, 680, 0.14, 'triangle', 0.08, 0.02);
    }

    playSlide() {
      this._noise(0.22, 680, 0.14);
      this._tone(280, 120, 0.16, 'sawtooth', 0.07);
    }

    playFastDrop() {
      this._tone(360, 95, 0.12, 'triangle', 0.16);
    }

    playCoin() {
      this._tone(987.77, 987.77, 0.07, 'sine', 0.11, 0);
      this._tone(1318.51, 1318.51, 0.14, 'sine', 0.13, 0.055);
    }

    playStep() {
      this.stepToggle = !this.stepToggle;
      const f = this.stepToggle ? 115 : 132;
      this._tone(f, 65, 0.045, 'triangle', 0.045);
    }

    playSpeedUp(tier) {
      const mul = Math.min(1.35, 1 + (tier - 1) * 0.05);
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, idx) => {
        this._tone(n * mul, n * mul * 1.02, 0.14, 'triangle', 0.14, idx * 0.065);
      });
    }

    playCrash() {
      this._noise(0.32, 320, 0.24);
      this._tone(190, 48, 0.34, 'sawtooth', 0.18);
      this._tone(135, 42, 0.38, 'square', 0.1, 0.04);
    }
  }

  window.RenAudio = RenAudio;
})();
