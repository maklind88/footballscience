export const recordButton = mic => `<button type="button" data-dictate>${mic}<span>Record</span></button>`;

export const voiceStatus = `<div class="sr-speech-info" hidden>
  <small role="status" data-speech-status></small>
  <button type="button" class="sr-link" data-speech-setup hidden>Download</button>
</div>`;

export const voiceClip = `<div data-speech-live hidden>
  <div><small>Live draft</small>
    <button type="button" class="sr-link" data-speech-toggle aria-expanded="true">Hide</button>
  </div>
  <p data-speech-text dir="auto" tabindex="0" aria-label="Live draft"></p>
</div>
<div class="sr-tools sr-clip" hidden>
  <select aria-label="Recording part" data-speech-part hidden></select>
  <audio controls preload="metadata" controlslist="nodownload noplaybackrate" aria-label="Temporary recording"></audio>
  <button type="button" class="sr-link" data-speech-retry hidden>Retry</button>
  <button type="button" class="sr-link" data-speech-clear>Remove audio</button>
</div>`;
