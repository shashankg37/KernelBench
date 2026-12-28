# Modal dashboard reference

Reference: https://modal.com/containers (authenticated dashboard inspected locally).

The dashboard's public stylesheet, https://modal.com/_app/immutable/assets/0.CgR5eWPU.css,
sets the dashboard font to Inter Variable and enables `cv11`. Its marketing shell
uses a separate font; the workbench follows the dashboard. The existing local
Inter variable asset is loaded explicitly by `clean-interface.css`.

Dashboard navigation source: https://modal.com/_app/immutable/chunks/rsy-S5Hs.js.
These Lucide definitions are reused in the workbench sprite:

| Modal icon | Public source chunk | Workbench use |
| --- | --- | --- |
| Cloud | CLLl9Iw2.js | Overview |
| Boxes | Dn_J7RqO.js | My runs |
| Spline | BIx9L-nT.js | Workspace |
| Scan Box | BzCvYOSM.js | Candidates & review |
| Hard Drive | Oz_fO08K.js | Playbook |

Chunks are under https://modal.com/_app/immutable/chunks/.
Other actions retain familiar outline plus, bolt, and refresh glyphs.
Icons inherit currentColor, use rounded strokes, and remain decorative beside
accessible navigation labels. The project's existing colors and layout remain.

Repetitive introductory descriptions were removed from the overview, run list,
setup, candidate review, evaluation, replay, and playbook headings. Status messages,
measurements, validation errors, and instructions needed to operate forms remain.
