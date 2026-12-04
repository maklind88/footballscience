# Presentation shape and symbol library — 3 December 2026

Owner: Presentation Mode. Scope: editor assets and menus; no source-module records or external media uploads.

## Research and decisions

Reviewed primary product documentation:

- [Apple Keynote: Add and edit a shape](https://support.apple.com/en-ke/guide/keynote/tanbbe3614e0/mac): categorized library, search, object names and editable shapes. Adopt categories and keyword search; retain existing drawing and resize interactions.
- [Microsoft 365: Edit SVG images](https://support.microsoft.com/en-us/office/graphics-visuals/edit-svg-images-in-microsoft-365): vector assets can scale and change fill/outline. Use local SVG geometry rendered from stable catalog IDs and the existing shape color/size model.
- [TacticalPad release notes](https://tacticalpad.com/update/info/en.php): drawing directions, training objects, round player representations and visual clarity. Prioritize football equipment, direction cues and briefing markers over an arbitrary giant emoji collection. Arrows are visual annotations, not a new tactical simulation model.
- [Lucide design language](https://lucide.dev/contribute/icons/design-principles): consistent optical weight, simple recognizable silhouettes, rounded joins and low detail. Apply a consistent vector style. Geometry in this change is locally authored; no third-party icon package or copied SVG files.
- [Lucide accessibility](https://lucide.dev/how-to/accessibility): meaningful controls need accessible names. Keep short visible object labels, descriptive button names, category pressed states, keyboard controls and a no-results status.

## Delivered scope

- 18 shapes: ten basics and eight directions; existing seven shapes retain their rendering and IDs.
- 16 vector symbols: ten football assets and six briefing markers.
- Existing 20 character symbols retained in Marks; saved text symbols remain text.
- Search labels and useful aliases (including ball/boll, jersey/väst, field/plan); category filtering; responsive four/three-column cards.
- Shared menu headers no longer print tutorial paragraphs. Insert content cards keep names and previews without description text.
- New symbol IDs use the existing shape storage, selection, movement, resize, fill/outline, deletion and undo mechanisms. Nothing imports arbitrary SVG strings from storage.
- Shape objects participate in the existing click-build animation timeline, including move destinations. Deleting removes their motion field; duplication copies it.

## Validation

Browser tests cover every new ID through save/reopen, category/search behavior and empty results at desktop/mobile widths, real pointer drawing, movement/resize, recoloring, deletion/undo and click animation after reload. Existing editor, object and text-integrity tests cover the surrounding lifecycles. Live is verified after the official release.

## Deliberate boundaries

This is a curated presentation library, not the full Keynote drawing editor. Rotation, custom path vertices, imported SVG editing and diagram connectors are separate capabilities. Existing shapes-per-slide limits remain unchanged. TacticalPad semantics do not replace the source tactical-board modules.
