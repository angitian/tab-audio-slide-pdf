/* pcm-worklet.js — AudioWorkletProcessor that captures raw PCM frames from the
 * captured tab stream and posts them to the main thread (for lamejs MP3
 * encoding). Buffers ~8192 samples before posting to keep message rates sane.
 * Loaded via `audioContext.audioWorklet.addModule('pcm-worklet.js')`. */

class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = [];
    this.len = 0;
    this.cap = 8192; // samples per posted frame (~170ms at 48kHz)
  }

  process(inputs) {
    const input = inputs[0];
    if (input && input.length && input[0].length) {
      // copy: the input arrays are reused by the engine after process() returns
      this.buf.push(input.map((ch) => Float32Array.from(ch)));
      this.len += input[0].length;
      if (this.len >= this.cap) {
        this.port.postMessage(this.buf);
        this.buf = [];
        this.len = 0;
      }
    }
    return true; // keep processing while the node is connected
  }
}

registerProcessor('pcm-capture', PcmCaptureProcessor);