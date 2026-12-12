/**
 * AudioWorkletProcessor that resamples browser microphone input to 16kHz Int16 PCM
 * and calculates RMS amplitude for the HUD orb and Voice Activity Detection.
 */
class AtlasPcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.buffer = [];
    this.chunkSamples = 640; // 40ms at 16kHz for lower latency
    this.resampleOffset = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || input[0].length === 0) return true;

    const channel = input[0];
    const ratio = sampleRate / this.targetRate;

    // RMS calculation on raw frame
    let sumSq = 0;
    for (let i = 0; i < channel.length; i++) {
      sumSq += channel[i] * channel[i];
    }
    const rms = Math.sqrt(sumSq / channel.length);

    // Linear resampling from native sampleRate to 16kHz
    while (this.resampleOffset < channel.length) {
      const idx = Math.floor(this.resampleOffset);
      const frac = this.resampleOffset - idx;
      const s0 = channel[idx];
      const s1 = idx + 1 < channel.length ? channel[idx + 1] : s0;
      const sample = s0 + (s1 - s0) * frac;
      const clamped = Math.max(-1, Math.min(1, sample));
      this.buffer.push(clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff);
      this.resampleOffset += ratio;
    }
    this.resampleOffset -= channel.length;

    while (this.buffer.length >= this.chunkSamples) {
      const slice = this.buffer.splice(0, this.chunkSamples);
      const pcm16 = new Int16Array(slice);
      this.port.postMessage({ pcm16: pcm16.buffer, rms }, [pcm16.buffer]);
    }

    return true;
  }
}

registerProcessor('atlas-pcm-processor', AtlasPcmProcessor);
