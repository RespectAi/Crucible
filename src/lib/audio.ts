export type SoundCue =
  | "tick"
  | "redzone"
  | "confirm"
  | "error"
  | "shift"
  | "alert"
  | "vault_unlock"
  | "verdict"
  | "comms"
  | "dossier_reveal";

let hasUserGesture = false;
let gestureListenerRegistered = false;

function ensureGestureListeners(): void {
  if (gestureListenerRegistered || typeof window === "undefined") return;
  gestureListenerRegistered = true;

  const markGesture = () => {
    hasUserGesture = true;
    window.removeEventListener("pointerdown", markGesture);
    window.removeEventListener("keydown", markGesture);
  };

  window.addEventListener("pointerdown", markGesture, { passive: true });
  window.addEventListener("keydown", markGesture, { passive: true });
}

function canAutoplayDossierReveal(): boolean {
  if (hasUserGesture) return true;
  if (typeof navigator !== "undefined") {
    return Boolean(
      (navigator as { userActivation?: { hasBeenActive?: boolean } }).userActivation
        ?.hasBeenActive
    );
  }
  return false;
}

class StudioAudioEngine {
  private ctx: AudioContext | null = null;
  private masterBus: AudioNode | null = null;
  private enabled = true;

  public setEnabled(enabled: boolean): void {
    ensureGestureListeners();
    this.enabled = enabled;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  private getBus(): { ctx: AudioContext; destination: AudioNode } | null {
    if (typeof window === "undefined" || !this.enabled) return null;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
        const lowpass = this.ctx.createBiquadFilter();
        lowpass.type = "lowpass";
        lowpass.frequency.setValueAtTime(5500, this.ctx.currentTime);
        lowpass.Q.setValueAtTime(0.7, this.ctx.currentTime);

        const compressor = this.ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-16, this.ctx.currentTime);
        compressor.knee.setValueAtTime(14, this.ctx.currentTime);
        compressor.ratio.setValueAtTime(4, this.ctx.currentTime);
        compressor.attack.setValueAtTime(0.005, this.ctx.currentTime);
        compressor.release.setValueAtTime(0.12, this.ctx.currentTime);

        lowpass.connect(compressor);
        compressor.connect(this.ctx.destination);
        this.masterBus = lowpass;
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      if (!this.masterBus) return null;
      return { ctx: this.ctx, destination: this.masterBus };
    } catch {
      return null;
    }
  }

  private tone(params: {
    ctx: AudioContext;
    dest: AudioNode;
    type: OscillatorType;
    startFreq: number;
    endFreq?: number;
    startAt: number;
    duration: number;
    peakGain: number;
    attackSec?: number;
    lowpassHz?: number;
  }): void {
    const osc = params.ctx.createOscillator();
    const gain = params.ctx.createGain();
    osc.type = params.type;
    osc.frequency.setValueAtTime(params.startFreq, params.startAt);
    if (typeof params.endFreq === "number" && params.endFreq !== params.startFreq) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, params.endFreq),
        params.startAt + params.duration
      );
    }

    const attack = Math.min(params.attackSec ?? 0.006, params.duration * 0.4);
    gain.gain.setValueAtTime(0.0001, params.startAt);
    gain.gain.linearRampToValueAtTime(params.peakGain, params.startAt + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, params.startAt + params.duration);

    let lastNode: AudioNode = gain;
    if (typeof params.lowpassHz === "number") {
      const filter = params.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(params.lowpassHz, params.startAt);
      osc.connect(filter);
      filter.connect(gain);
      lastNode = gain;
    } else {
      osc.connect(gain);
    }

    lastNode.connect(params.dest);
    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {
        // Ignore cleanup errors
      }
    };

    osc.start(params.startAt);
    osc.stop(params.startAt + params.duration + 0.015);
  }

  public play(cue: SoundCue): void {
    ensureGestureListeners();
    if (cue === "dossier_reveal" && !this.ctx && !canAutoplayDossierReveal()) {
      return;
    }
    const bus = this.getBus();
    if (!bus) return;

    try {
      const { ctx, destination: dest } = bus;
      const now = ctx.currentTime;

      switch (cue) {
        case "tick":
          // Tactile 18ms damped brass mechanical detent
          this.tone({
            ctx,
            dest,
            type: "sine",
            startFreq: 760,
            endFreq: 420,
            startAt: now,
            duration: 0.022,
            peakGain: 0.032,
            attackSec: 0.002,
          });
          break;

        case "confirm":
          // Warm harmonic fifth lock (D4 + A4)
          this.tone({
            ctx,
            dest,
            type: "triangle",
            startFreq: 293.66,
            startAt: now,
            duration: 0.19,
            peakGain: 0.048,
            attackSec: 0.008,
          });
          this.tone({
            ctx,
            dest,
            type: "sine",
            startFreq: 440,
            startAt: now + 0.035,
            duration: 0.21,
            peakGain: 0.042,
            attackSec: 0.008,
          });
          break;

        case "error":
          // Authoritative damped studio thud (no harsh sawtooth)
          this.tone({
            ctx,
            dest,
            type: "triangle",
            startFreq: 155,
            endFreq: 108,
            startAt: now,
            duration: 0.16,
            peakGain: 0.065,
            attackSec: 0.004,
            lowpassHz: 420,
          });
          break;

        case "alert":
          // Soft FM-style studio desk bell ping (D5 + A5)
          this.tone({
            ctx,
            dest,
            type: "sine",
            startFreq: 880,
            startAt: now,
            duration: 0.11,
            peakGain: 0.028,
            attackSec: 0.004,
          });
          this.tone({
            ctx,
            dest,
            type: "sine",
            startFreq: 1318.5,
            startAt: now + 0.012,
            duration: 0.09,
            peakGain: 0.016,
            attackSec: 0.004,
          });
          break;

        case "redzone":
          // Authentic lub-dub studio heartbeat pulse through 180Hz lowpass
          this.tone({
            ctx,
            dest,
            type: "sine",
            startFreq: 66,
            endFreq: 44,
            startAt: now,
            duration: 0.11,
            peakGain: 0.095,
            attackSec: 0.008,
            lowpassHz: 180,
          });
          this.tone({
            ctx,
            dest,
            type: "sine",
            startFreq: 54,
            endFreq: 36,
            startAt: now + 0.14,
            duration: 0.12,
            peakGain: 0.072,
            attackSec: 0.008,
            lowpassHz: 180,
          });
          break;

        case "shift":
          // Filtered harmonic sweep for silent shifts & stage entries
          this.tone({
            ctx,
            dest,
            type: "triangle",
            startFreq: 220,
            endFreq: 440,
            startAt: now,
            duration: 0.22,
            peakGain: 0.036,
            attackSec: 0.02,
            lowpassHz: 1200,
          });
          break;

        case "vault_unlock":
          // Arpeggiated brass major-9th chime (D4, A4, E5, F#5)
          [293.66, 440, 659.25, 739.99].forEach((freq, idx) => {
            this.tone({
              ctx,
              dest,
              type: idx === 0 ? "triangle" : "sine",
              startFreq: freq,
              startAt: now + idx * 0.065,
              duration: 0.34,
              peakGain: 0.038,
              attackSec: 0.008,
            });
          });
          break;

        case "verdict":
          // Deep cinematic sub-gavel impact + warm brass tail
          this.tone({
            ctx,
            dest,
            type: "sine",
            startFreq: 62,
            endFreq: 38,
            startAt: now,
            duration: 0.28,
            peakGain: 0.1,
            attackSec: 0.004,
            lowpassHz: 160,
          });
          this.tone({
            ctx,
            dest,
            type: "triangle",
            startFreq: 293.66,
            startAt: now + 0.02,
            duration: 0.36,
            peakGain: 0.032,
            attackSec: 0.015,
            lowpassHz: 900,
          });
          break;

        case "comms":
          // Subtle intercom double-chime for incoming castmate replies
          this.tone({
            ctx,
            dest,
            type: "sine",
            startFreq: 620,
            startAt: now,
            duration: 0.065,
            peakGain: 0.022,
            attackSec: 0.004,
          });
          this.tone({
            ctx,
            dest,
            type: "sine",
            startFreq: 784,
            startAt: now + 0.055,
            duration: 0.085,
            peakGain: 0.024,
            attackSec: 0.004,
          });
          break;

        case "dossier_reveal":
          // Restrained 1.1s dark brass chord swell (D2 + A2 + F#3 + A3)
          [73.42, 110, 185, 220].forEach((freq, idx) => {
            this.tone({
              ctx,
              dest,
              type: idx < 2 ? "triangle" : "sine",
              startFreq: freq,
              startAt: now + idx * 0.04,
              duration: 1.05,
              peakGain: idx === 0 ? 0.045 : 0.026,
              attackSec: 0.18,
              lowpassHz: 1100,
            });
          });
          break;
      }
    } catch {
      // Never allow audio failures to interrupt gameplay
    }
  }
}

export const studioAudio = new StudioAudioEngine();
