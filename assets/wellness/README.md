# Body map artwork

Staff uses FS Player's clothed athlete models in the same 344 x 640 atlas.
The default `player-v1.mesh` is the female athlete from FS Player source
`83194d3` (build-athlete-model.mjs). The optional `player-neutral-v1.mesh`
is its earlier neutral model from `f95eedf` (build-neutral-model.mjs).
Both builders use the [pinned MakeHuman CC0 data](https://github.com/makehumancommunity/makehuman/tree/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data)
listed below. FS Player records the model used at submission in each body report.
Staff follows that report, using the female model for legacy reports and team maps.
The PNGs remain the offline fallback for a missing model.

The four images are orthographic projections rendered by Football Science from the MakeHuman team’s CC0 base mesh and core morph targets. The palette and kit were applied during rendering. Source blob IDs are recorded so the art can be rebuilt and the overlays checked against the same geometry.

| Source | Git blob |
| --- | --- |
| base.obj | d26635e9326e3cca30778fd7b9c00062b03cce09 |
| african-female-young.target | a7d2b130667cc81ecd1ca0598da9be27bec1864a |
| asian-female-young.target | f862c96add11c31ab1ca75c69e1c67ae5e0e3d5f |
| caucasian-female-young.target | 9d1f0cbeedc9a6a51abe33f1ebb5fa7c5a7edbf1 |
| universal-female-young-maxmuscle-averageweight.target | 91ca14d335389e4e4a964132fc6580ada688cb64 |

- [MakeHuman asset license](https://github.com/makehumancommunity/makehuman/blob/master/LICENSE.md)
- [Visible Human Female lower-extremity anatomy reference](https://digitalcommons.du.edu/visiblehuman/)

The screen-level landmark coordinates model where a player points on the surface. Medical review must validate the landmarks for this reporting workflow before activation.
