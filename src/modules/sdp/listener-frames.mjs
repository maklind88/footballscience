// The audio thread supplies mono PCM in small blocks. Its output stays silent.
registerProcessor("sdp-listener", class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(2048);
    this.at = 0;
    this.port.onmessage = ({ data }) => {
      if (data !== "stop" || !this.block) return;
      if (this.at) this.port.postMessage(this.block.subarray(0, this.at), [this.block.buffer]);
      this.block = null;
      this.port.postMessage(null);
    };
  }

  process(inputs) {
    if (!this.block) return false;
    const pcm = inputs[0]?.[0];
    for (let i = 0; pcm && i < pcm.length; i++) {
      this.block[this.at++] = pcm[i];
      if (this.at === this.block.length) {
        this.port.postMessage(this.block, [this.block.buffer]);
        this.block = new Float32Array(2048);
        this.at = 0;
      }
    }
    return true;
  }
});
