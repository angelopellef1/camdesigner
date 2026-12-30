# CamDesigner

Web app to plan security-camera placement on floor plans.

## Run

```powershell
npm install
npm start          # http://localhost:5173  (PORT env var to change)
```

`npm start` runs `node --use-system-ca server.js` so the Reolink image lookup works behind corporate TLS proxies.

## Deploy on Netlify

`netlify.toml` publishes `public/` and copies pdf.js into `public/vendor/` at build time. The Reolink image lookup runs as a function in `netlify/functions/reolink-image.mjs`, mirroring the route in `server.js`.

## Features

- Floor plans from PNG / JPG / SVG / WEBP / GIF / PDF (choose the PDF page), via button or drag & drop
- Up to 5 floors per project (add, rename, reorder, delete); plan size (enlarge/reduce), opacity, scale in px/m, 📏 two-point calibration
- Cameras drawn as an angle sector: drag to move, round handle to rotate / set projection length, square handles to change the angle
- Properties panel: label, power type, Reolink catalogue (model, lens variant, photo, link to reolink.com — angles and power type auto-filled) or custom camera, horizontal/vertical angle, range, direction, resolution, floor
- Camera colour by power type: **green** = PoE, **blue** = WiFi mains‑powered, **yellow** = WiFi battery‑powered
- Mount height + tilt → blind zone under the camera and real ground coverage; DORI pixel-density zones
- Walls & obstacles: 🧱 **Wall** tool (click corners, double-click / Enter to finish, click the first corner to close, Shift snaps 15°, corners snap to existing walls) and ▭ **Obstacle** tool (drag a rectangle for pillars, furniture, rooms). They block the camera's line of sight, so coverage areas, DORI arcs and stats are cut behind them. Select a wall to move it, drag its corners, set thickness, or untick *Blocks camera view* for glass / low fences
- Coverage stats per floor (covered area, % of plan, overlap)
- Pan / zoom (wheel, drag, Space+drag), undo/redo, PNG export, autosave in the browser
- Save / open projects as `.camdesign` files (JSON with embedded plan images)

Reolink FOV values come from reolink.com product specs — verify them on the official page before purchasing.
