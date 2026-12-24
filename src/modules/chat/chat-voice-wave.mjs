// A bar represents a peak measured in the clip. Silence remains a dotted line.
export function voiceTime(seconds) {
  const whole = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export function drawVoiceWave(canvas, levels, progress = 1, live = false) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const scale = Math.min(window.devicePixelRatio || 1, 3);
  const context = canvas.getContext("2d");
  if (!context) return;
  if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
  }
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.clearRect(0, 0, width, height);
  const count = Math.max(1, Math.floor(width / 5));
  context.lineWidth = 2.8;
  context.lineCap = "round";
  context.strokeStyle = window.getComputedStyle(canvas).color;
  const step = levels.length / count;
  for (let i = 0; i < count; i++) {
    let value = 0;
    if (live) value = levels[levels.length - count + i] || 0;
    else {
      for (let j = Math.floor(i * step); j < (i + 1) * step && j < levels.length; j++) {
        value = Math.max(value, levels[j]);
      }
    }
    const x = (i + .5) * width / count;
    const half = Math.max(.08, Math.min(1, Math.sqrt(value) * 1.2) * (height - 4) / 2);
    context.globalAlpha = live ? (value > .003 ? 1 : .29) : (i < progress * count ? 1 : .32);
    context.beginPath();
    context.moveTo(x, height / 2 - half);
    context.lineTo(x, height / 2 + half);
    context.stroke();
  }
}

// The analyser has no connection to the speakers. Recording also works without Web Audio.
export function measureVoice(win, stream, canvas) {
  let context;
  let source;
  let interval;
  const levels = [];
  function stop() {
    win.clearInterval(interval);
    source?.disconnect();
    void context?.close().catch(() => {});
  }
  try {
    const AudioContext = win.AudioContext || win.webkitAudioContext;
    if (!AudioContext || !stream.getAudioTracks?.().length) return { levels, stop };
    context = new AudioContext();
    source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    source.connect(analyser);
    if (context.state === "suspended") void context.resume().catch(() => {});
    const samples = new Float32Array(analyser.fftSize);
    const sample = () => {
      analyser.getFloatTimeDomainData(samples);
      let peak = 0;
      for (const value of samples) peak = Math.max(peak, Math.abs(value));
      levels.push(peak);
      drawVoiceWave(canvas, levels, 1, true);
    };
    sample();
    interval = win.setInterval(sample, 50);
  } catch {
    stop();
    context = null;
    source = null;
  }
  return { levels, stop };
}

// Inspect only a short recording the listener explicitly opened. Live WebM recordings
// can have an infinite HTMLMediaElement duration until fully decoded.
export async function readVoiceClip(blob) {
  if (!window.OfflineAudioContext || blob.size > 5 * 1024 * 1024) return null;
  const decoder = new OfflineAudioContext(1, 1, 16000);
  const buffer = await decoder.decodeAudioData(await blob.arrayBuffer());
  const samples = buffer.getChannelData(0);
  const levels = [];
  const step = Math.max(1, Math.ceil(samples.length / 400));
  for (let i = 0; i < samples.length; i += step) {
    let peak = 0;
    for (let j = i; j < i + step && j < samples.length; j++) peak = Math.max(peak, Math.abs(samples[j]));
    levels.push(peak);
  }
  return { levels, duration: buffer.duration };
}
