# Magic Forest

A stylized **2.5D top-down diorama** woodland survival, mushroom settlement-building, and creature-taming RPG built with HTML5 Canvas, Vite, Express, and Firebase Auth + Firestore Cloud Saves.

**Live Website:** https://mycelia-and-moss-311989365403.us-east1.run.app

## Features
- **4 Playable Archetypes:** Dewdrop Fairy, Moss Sprite, Bramble Imp, and Sporeling — each with distinct traversal physics, stamina feel, and village perks.
- **2.5D Terraced Woodland Diorama:** Continuous heightfield terrain with elevation contours, seasonal Spring Flood Zone, NW Sap Spring, eastern ravine, and Sunken Glass Clearing landmarks.
- **Build Mode (3 Placement Verbs):**
  - **Stamp & Rotate** mushroom dwellings (`Red Cap Cottage` with in-place Tier 2 upgrade, `Inkcap Workshop`, `Puffball Silo`, `Resin Lamp`, `Orb-Weaver Snare`, `Wind Bark-Mill`), complete with slope contact validation, Flood Zone tide lines, Roof Peek (`R`), free Uproot & Move, and 100% Refund (`X`).
  - **Two-Point Span** `Shelf-Bracket Bridges` with magnetic anchor snapping and live tension coloring.
  - **Gravity-Fed Spline** hollowed-reed `Dew Aqueducts` with animated water pulses and diegetic uphill dry-droplet validation.
- **Living Critter Logistics & Companion:** Glimmer the Lantern Moth orbits alongside you, while **Pip the Dormouse Courier** autonomously crosses your Shelf-Bracket Bridge to haul Brass & Mortar from the Cracked Thermos Cache back to camp.
- **Tactical Dusk Encounters & Starter Quest (*Higher Ground*):** Acorn Slingshot + 3 gadgets (`Lantern Flash`, `Smoke Poultice`, `Woven Snare`), dynamic Dusk/Night lighting cutouts, and a 5-step guided settlement quest.
- **Cloud Saves & JSON Blueprints:** Deferred Google Sign-In with per-player Firestore saves (`firestore.rules` audited 5/5) plus portable JSON blueprint export/import.

## Local Development

```bash
npm install
npm run dev
```

## Production Build & Server

```bash
npm run build
npm start
```
