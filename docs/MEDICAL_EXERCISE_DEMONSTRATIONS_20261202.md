# Medical Exercise Demonstrations

## Scope

The 72 existing catalogue identities and all saved clinical data are preserved.
36 movement references supplement the existing 10 mappings. The other 26 entries
are individual clinical/exposure pathways, deliberately without a generic video
following the product owner's explicit agreement. They are not missing-video errors.
Some entries share a relevant component video; 46 mappings does not mean 46 unique videos.

The registry in `src/modules/medical/medical-exercise-demonstration-additions.mjs`
records the publisher, source URL, video ID and precise variant/component note.
The existing mappings remain in `medical-rtp-exercise-media.mjs`.

## Content Review

Publisher indexes and descriptions were compared with catalogue movements:

- UCSF: https://sportsrehab.ucsf.edu/hip, /spine, /footankle, /knee and /hamstring.
- Northamptonshire Healthcare NHS: https://www.nhft.nhs.uk/physiotherapy.
- South Tees NHS: https://www.southtees.nhs.uk/services/physiotherapy/hand-therapy/hand-therapy-exercise-videos/.
- The Physios: https://thephysios.com/videos/level-1-isometric-hamstring-bridge/.
- Other primary publisher videos are linked directly in the registry, not search pages.

Public YouTube oEmbed metadata returned HTTP 200 for the selected mappings and
was compared with publisher/title. This is a metadata availability check, not a
guarantee of embeddability in every region or an independent clinical validation.
Visual spot checks supplement source review; this is not an assertion that every
video was watched end to end. The flying-sprint reference was replaced with
PLT4M's instructional demonstration after rejecting a record-attempt clip.

Specific caveats are visible beside the demonstration, including WBAT-only gait,
static Copenhagen variants, a seated hip-flexion variant and partial arch/grip
components. Videos never prescribe dose, clear a player or replace the clinical plan.
No media files are copied or rehosted.

## Playback And Safety

- Explicit click loads a native YouTube privacy-enhanced iframe in the exercise detail.
- No autoplay, YouTube JS API, player names, injury records or other clinical data.
- `strict-origin-when-cross-origin` supplies the origin required by YouTube, not the
  page's path/query. Privacy-enhanced mode does not mean zero third-party processing.
- CSP adds only `https://www.youtube-nocookie.com` to `frame-src`; all other
  directives are preserved.
- Back/close removes the iframe. An optional external source link is retained
  for videos whose owner/region prevents embedded playback.
- Protocol entries cannot create a player. Read-only users cannot assign exercises.

References: https://developers.google.com/youtube/player_parameters,
https://developers.google.com/youtube/terms/required-minimum-functionality,
https://support.google.com/youtube/answer/171780.

## Validation

Contract coverage checks complete/disjoint classification, IDs, provenance,
escaping, fixed embed origin, no patient data, no autoplay, CSP host allowlist,
read-only assignment and preservation of board/exercise identity.
Browser tests cover in-place playback, back/close cleanup, protocol filtering,
unchanged clinical storage and 1418/390/320px layouts. Automated player responses
are isolated fixtures; actual provider playback requires separate live verification.
Release evidence is reported in the owning chat after publication.
