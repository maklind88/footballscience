import { readFileSync } from "node:fs";

export async function installMedicalVideoFixture(page) {
  const config = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url)));
  const csp = config.headers.flatMap(entry => entry.headers).find(header => header.key === "Content-Security-Policy").value;
  await page.route(/^http:\/\/127\.0\.0\.1:\d+\//, async route => {
    if (route.request().resourceType() !== "document") return route.continue();
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": csp } });
  });
  await page.route("https://www.youtube-nocookie.com/embed/**", route => route.fulfill({ contentType: "text/html", body: "<title>Isolated player fixture</title><body>Video fixture</body>" }));
  await page.route("https://www.youtube.com/iframe_api", route => route.fulfill({
    contentType: "application/javascript",
    body: `window.medicalVideoFixtures = [];
window.YT = { Player: class {
  constructor(frame, options) {
    this.frame = frame; this.events = options.events; this.state = -1; this.muted = false; this.calls = [];
    window.medicalVideoFixtures.push(this);
    setTimeout(() => this.events.onReady({ target: this }), 0);
  }
  getPlayerState() { return this.state; }
  isMuted() { return this.muted; }
  playVideo() { this.calls.push('play'); this.state = 1; this.events.onStateChange({ data: 1 }); }
  pauseVideo() { this.calls.push('pause'); this.state = 2; this.events.onStateChange({ data: 2 }); }
  seekTo(time) { this.calls.push('seek:' + time); }
  mute() { this.calls.push('mute'); this.muted = true; }
  unMute() { this.calls.push('unmute'); this.muted = false; }
  destroy() { this.calls.push('destroy'); this.frame.remove(); }
} };
window.onYouTubeIframeAPIReady();`,
  }));
}
