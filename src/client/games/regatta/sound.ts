import { audioBus, isAudioMuted, loadAudio } from "../../audio";

const samples = {
  ready: ["bell", 0.72, 0.19, 330],
  go: ["bell", 1.13, 0.3, 660],
  gate: ["tick", 0.85, 0.18, 280],
  beat: ["tick", 1.25, 0.29, 510],
  surge: ["surge", 1, 0.25, 570],
  splash: ["splash", 0.9, 0.25, 180],
  heat: ["bell", 0.93, 0.26, 440],
  finish: ["bell", 1, 0.34, 560],
  hit: ["tick", 1.55, 0.15, 700],
  miss: ["splash", 1.2, 0.14, 190],
  vote: ["tick", 0.9, 0.16, 380],
} as const;

type RegattaCue = keyof typeof samples;
export type RegattaSound = ReturnType<typeof createRegattaSound>;

/** Preload once through the shared cache. A late sample never delays a beat. */
export function createRegattaSound(surface: "host" | "phone" = "host") {
  let bus: ReturnType<typeof audioBus>;
  try {
    bus = audioBus();
  } catch {
    return { play: (_cue: RegattaCue) => {}, destroy: () => {} };
  }

  const { context, gain: output } = bus;
  const names = surface === "host" ? ["bell", "tick", "surge", "splash"] : ["tick", "splash"];
  const buffers = new Map<string, AudioBuffer>();
  const voices = new Map<AudioScheduledSourceNode, GainNode>();
  let destroyed = false;
  for (const name of names) {
    void loadAudio(`/audio/regatta/${name}.mp3`).then((sample) => {
      if (!destroyed) buffers.set(name, sample);
    }).catch(() => {});
  }

  function removeVoice(source: AudioScheduledSourceNode, gain: GainNode) {
    source.disconnect();
    gain.disconnect();
    voices.delete(source);
  }

  function fadeVoices() {
    const now = context.currentTime;
    for (const [source, gain] of voices) {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0, now, 0.005);
      source.stop(now + 0.025);
      voices.delete(source);
    }
  }

  return {
    play(cue: RegattaCue) {
      if (destroyed || isAudioMuted() || context.state !== "running") return;
      if (cue === "go" || cue === "finish" || cue === "beat") fadeVoices();
      if (voices.size >= (surface === "host" ? 2 : 1)) return;

      const [name, rate, level, pitch] = samples[cue];
      const now = context.currentTime;
      const sample = buffers.get(name);
      const offset = sample && name === "surge" ? 0.12 : 0;
      const gain = context.createGain();
      let source: AudioScheduledSourceNode;
      let duration: number;
      if (sample) {
        const player = context.createBufferSource();
        player.buffer = sample;
        player.playbackRate.value = rate;
        duration = (sample.duration - offset) / rate;
        source = player;
      } else {
        const tone = context.createOscillator();
        tone.type = "sine";
        tone.frequency.setValueAtTime(pitch, now);
        tone.frequency.exponentialRampToValueAtTime(pitch * (cue === "splash" || cue === "miss" ? 0.52 : 1.25), now + 0.12);
        duration = 0.145;
        source = tone;
      }
      source.connect(gain).connect(output);
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(sample ? level : level * 0.42, now + 0.006);
      gain.gain.setTargetAtTime(0, now + Math.max(0.006, duration - 0.045), 0.012);
      voices.set(source, gain);
      source.onended = () => removeVoice(source, gain);
      if (sample) (source as AudioBufferSourceNode).start(now, offset);
      else source.start(now);
      source.stop(now + duration);
    },
    destroy() {
      destroyed = true;
      for (const [source, gain] of voices) {
        source.stop();
        removeVoice(source, gain);
      }
      output.disconnect();
    },
  };
}
