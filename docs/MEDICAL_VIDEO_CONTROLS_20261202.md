# Medical exercise video controls

## Scope

Medical owns the RTP catalogue and linked program demonstration view. All 46
verified demonstrations share the same renderer and controller. The 26 clinical
protocols remain without generic video. Recommendations, plans, writes, roster
order and percentage colours are unchanged.

## Interaction

- Explicit preview click loads the official YouTube IFrame API and player.
- Three keyboard-accessible controls: play/pause, stop (pause and return to zero),
  mute/unmute. Buttons have accessible names, hover titles and 44px targets.
- No autoplay. Closing, navigating back, switching exercises or rerendering the
  workspace destroys playback and removes its observer/timers/listeners.
- Errors stay in the platform with a retry action, not an external-link fallback.
- App-rendered publisher rows and external links are removed. Provenance remains
  in the verified catalogue data. Variant limitations and prescription cautions
  remain inside the closed load/progression reference. Hold rules stay visible.

## Provider boundary

Official parameters: controls=0, enablejsapi=1, playsinline=1, autoplay=0, rel=0,
and the page origin (never clinical data). The iframe keeps the origin-only
Referer. YouTube's own branding, links and overlays can still appear; they are
not masked, cropped or intercepted. Fully controlled presentation would need
owned/licensed media, not copied YouTube files.

The only cross-cutting dependency is the System/Security-owned CSP: allow exactly
`https://www.youtube.com/iframe_api` and `https://www.youtube.com/s/player/` in
script-src. The existing no-cookie frame allowlist and all other directives stay
unchanged. Medical is the task/release owner. The provider script is requested
only on an explicit watch action, not while browsing the catalogue.

## Verification

Contract coverage checks all mappings, no external links, preserved clinical
references, exact CSP paths and origin-only embed parameters. Browser fixtures
exercise controls, keyboard operation, error/retry, disposal, desktop/390px/320px
layouts and unchanged Medical storage. Real provider playback must also be
checked before release and on production; fixtures alone cannot prove it.

Official references:
- https://developers.google.com/youtube/player_parameters
- https://developers.google.com/youtube/iframe_api_reference
- https://developers.google.com/youtube/terms/required-minimum-functionality

This supersedes the native-control/external-fallback presentation described in
MEDICAL_EXERCISE_DEMONSTRATIONS_20261202.md; its source evidence is unchanged.

## Pre-release evidence

- 401 Medical and Video Analysis CSP contract tests passed.
- 8 focused browser tests passed with 11 workflow contracts in the same final run.
- Browser fixtures apply the production CSP and cover script failure/retry and
  closing while the API is still loading, in addition to player errors.
- Security and architecture guards passed (existing size warnings remain).
- Real Chrome playback: Spanish squat advanced to 18.2 seconds; pause worked;
  stop returned currentTime to 0 with paused=true; mute set muted=true; closing
  removed the iframe. No clinical data was changed.
- The iframe's autoplay permission delegates user-triggered API playback; the
  autoplay parameter stays 0 and onReady never calls playVideo. A blocked browser
  policy gets an inline recovery message. No forced mute or autoplay workaround.
