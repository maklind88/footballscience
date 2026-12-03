export function createClipPresentationFullscreen(stage, onExit) {
  const doc = stage.ownerDocument;
  let requested = false;
  let wasFullscreen = false;
  const ownsFullscreen = () => doc.fullscreenElement === stage;
  const exitFullscreen = () => {
    if (ownsFullscreen()) doc.exitFullscreen().catch(() => {});
  };

  stage.addEventListener("fullscreenchange", () => {
    if (ownsFullscreen()) {
      wasFullscreen = true;
      if (!requested) exitFullscreen();
    } else if (wasFullscreen) {
      wasFullscreen = false;
      if (requested) onExit();
    }
  });

  return {
    enter() {
      requested = true;
      if (!doc.fullscreenElement && stage.requestFullscreen) {
        // The stage is stable across clip changes; the modal dialog cannot enter fullscreen itself.
        stage.requestFullscreen({ navigationUI: "hide" }).then(() => {
          if (!requested) exitFullscreen();
        }).catch(() => { /* The in-window presentation remains usable. */ });
      }
    },
    exit() {
      requested = false;
      exitFullscreen();
    },
  };
}
