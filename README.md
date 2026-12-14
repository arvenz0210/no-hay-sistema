# Astra Studio

An interactive paper demo and 3D material studio for the “NO HAY SISTEMA” notice. The scene reconstructs the landscape sheet, printed surface, clear tape, and painted backing from the included reference photograph.

## Run

Use Node.js 22.12 or newer.

```sh
npm install
npm run dev
```

Open the local address printed by Vite in a browser with WebGL 2 enabled. For a production build, run `npm run build`, then `npm run preview` to serve it.

The home page opens the full-screen paper demo. Grab the sheet and pull, or hold two spots and spread your fingers. Select **Reset** or refresh the page for a fresh sheet. “La Ventanita” by Grupo Sombras starts on load. If the browser requires a gesture for sound, the video starts muted and the first pull or **Sound on** enables audio. The sound controls let you pause, mute, adjust volume, and open the video. The browser remembers your volume and mute settings. [Original video on YouTube](https://www.youtube.com/watch?v=KR1Yx8s0INY)

Drag the wall to orbit, or right-drag over the sheet. Scroll to zoom toward the pointer. Select **Camera** to rotate from anywhere with one finger or pinch to zoom over the paper. Select **Camera** again to pull. **Reset** restores the paper and its original framing.

Open `/studio/` for the editor and saved projects.

## Work on the scene

- Select **Paper**, **Tape**, **Ink**, or **Wall** in the inspector to change that material. The printed text accepts multiple lines.
- Open **Lighting** to change the light direction, warmth, or intensity. Open **Scene** to toggle individual layers.
- Select **Paper** in the viewport toolbar to drag the notice along the wall. Drag **Rotate** to turn the sheet or drag **Lift** upward to raise the bottom corner. Each gesture has one undo step. The **Scene** inspector also accepts precise placement in millimeters and rotation in degrees.
- **Pull** is selected when the studio opens. Press anywhere below the tape and drag. A gentle tug wrinkles the sheet, and a harder outward or downward pull tears the fibers against the tape. On a touchscreen, hold two spots and spread your fingers. A detached piece follows the finger holding it until release. Adjust **Scene → Tear resistance**, undo one pull, or choose **Repair sheet** to start over. Torn geometry persists in saved projects and GLB exports.
- Move the light or change **Shadow softness** to see the cast shadow follow the lifted edges. **Ink → Bottom-right toner** controls the copier mark sampled from the reference.
- Select **Orbit** to rotate the camera or **Pan** to move it, and scroll or pinch to zoom. Double-click a surface to inspect it. The four camera views frame the full notice and individual details. **Reference** displays the original photograph.
- Use **Export** for a 2K or 4K PNG of the current camera, a GLB of the visible model, or an editable project file. Export dimensions follow the viewport aspect ratio.
- Changes and the camera are saved to this browser. Use the project menu beside **Astra Studio** to save or reopen a portable JSON project, including the material controls and camera.

The GLB embeds the mesh geometry and material textures. Window lighting and the view-dependent tape highlights are rendered by the studio. Use PNG to preserve their appearance in a finished image.

## Shortcuts

| Action               | Key                             |
| -------------------- | ------------------------------- |
| Orbit / pan          | O / H                           |
| Pull paper           | T                               |
| Grip and pull         | Hold Space and use arrow keys   |
| Move paper           | M                               |
| Nudge selected paper | Arrow keys (Shift for 10 mm)    |
| Fit composition      | F                               |
| Select a camera      | 1–4                             |
| Undo / redo          | Ctrl or ⌘ Z / Ctrl or ⌘ Shift Z |

## Source

`src/scene.js` builds the geometry, camera, and lighting. `src/scene-materials.js` generates the texture maps. `src/settings.js` defines the material controls and defaults. The reference photograph and studio preview assets are in `public/`.

## Ready-made exports

The `exports/` folder contains the default composition as a 4096 × 3072 PNG and the scene as a self-contained GLB. The modeled sheet uses a landscape A4 width of 297 mm and a stock thickness of 0.10 mm, estimated from the photograph.
