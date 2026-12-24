// Keep the microphone silent at the output. The original MediaRecorder
// supplies the complete final clip, including the last partial audio block.
registerProcessor("season-review-speech", class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(1600);
    this.length = 0;
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel?.length) return true;
    if (this.nextFrame !== undefined && this.nextFrame !== currentFrame) {
      // Browsers can reset their audio clock while connecting the input.
      // Only discard an all-zero startup buffer, never a spoken sample.
      if (this.sent || this.block.some(value => value !== 0)) {
        this.port.postMessage(null);
        return false;
      }
      this.length = 0;
    }
    this.nextFrame = currentFrame + channel.length;
    let start = 0;
    while (start < channel.length) {
      const count = Math.min(channel.length - start, this.block.length - this.length);
      this.block.set(channel.subarray(start, start + count), this.length);
      this.length += count;
      start += count;
      if (this.length === this.block.length) {
        this.sent = true;
        this.port.postMessage(this.block, [this.block.buffer]);
        this.block = new Float32Array(1600);
        this.length = 0;
      }
    }
    return true;
  }
});
