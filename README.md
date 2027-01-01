# catapillars
Real Simulated Browser Embedded Virtual Action Duel In Three.JS Reality Turn-based Hot-Seat Mega Punk Mecha Spider Castle Tower Pillar Tech Catapult Commander 


The whole duel in three.js with WebXR. No build step: serve this folder over https (or localhost) and open `index.html`.
GitHub Pages publishes `main` at https://karljohansvampman.github.io/catapillars/ after every merge.
In the Quest 2 browser press **Play in the headset**. On a computer press **Play on this screen**, or type the headset's code to watch.

## Controls
- Headset: orders on the left hand, point and pull the trigger with the right. Hold A or X to speak. Squeeze the grip to aim the catapult where that arm points.
  Point at a yellow marker to go to that platform. Thumbstick turns the view.
  The spyglass hangs on the right of your belt: hold the grip to take it, look into the near end, and let go to put it back.
- Bare hands: the board floats over the left hand. Touch its buttons, or point with the right hand and pinch. Hold the left hand closed to speak.
  Stretch out the right arm and close the hand to aim the catapult there. Close a hand around the spyglass at your belt and look through it past your fist;
  open the hand to put it back. `Look` on the board turns the view. Pinch with the palm away from your face: a pinch with the palm towards you
  belongs to the headset, and with the left hand it leaves VR. Times and distances are in `BARE` in `app/commander.js`.
- Computer: buttons or typed orders. W A D walk and turn, Q E dig and rise, Tab next platform, hold V to speak, 1 to 6 cameras, Z spyglass.
  Drag to turn the camera, right-drag or Shift-drag to move it, wheel to zoom.

## Which way is forward
An orange arrow over the helm and another on the grass before the tower's feet show the way it faces, which is the way it walks.
It turns by 90 degrees at a time, or 180 when turned around. The catapult turns freely on its own.

## Boarding
Stand on a square right next to the other tower (not diagonal, and equally deep) and order "board the enemy tower" (B on a computer).
The crew cranks up the plank on that side, lets it fall and fights on the other deck. Order "fall back" (B again) before the time runs out:
whoever is still over there goes into the cage under that deck. A later boarding frees them. A side without any crew has lost.
Odds, hits and times are in `boardingRules` in `core/rules.js`.

## Battle orders
Each tower has eight men: a helmsman, three at the catapult and four soldiers. All of them fight. Battle orders cost no action points and last until they are changed.
- **Attacking** (when we board): wide circle, star, box, all on one ("attack number 3"), flank ("flank number 3 from the left"). Without a number they go for the highest one.
- **Defending** (when we are boarded, so give it beforehand on your own turn): wide circle along the walls, double circle back to back around the catapult, star, box.
- An order that says neither "offensive" nor "defensive" holds for both, and during a boarding for the men who are out there.
- **Groups**: "put 1 and 2 in alpha", "alpha flank number 5 from the right, bravo star". Alpha, Bravo, Cesar, Delta, Echo and Foxtrot. At the start there are two men in each of the first four.
- During a boarding, numbers stand over everyone's heads, with the letter of the group on your own men.

`core/formations.js` keeps the orders, `core/tactics.js` carries them out and has the numbers to tune. `orders/battle-reader.js` holds the words.
A column with a formation's or group's name on the Commands sheet, such as STAR or ALPHA, replaces the words that are built in.

## Files
- `core/` the rules and simulations, plain JavaScript without three.js. All balance numbers are in `core/rules.js`.
- `view/` shapes and drawing. Every moving part sits in one of two meshes, placed by a small texture (`view/mesh.js`).
  `hand.js` draws a bare hand and tells a fist from an open hand.
  `spyglass.js` is the tube, its camera and the numbers for zoom, sharpness and steadiness.
- `app/` `duel.js` joins it all; `tower.js` plays orders; `control.js` is what a player can do; `commander.js` and `board.js` VR;
  `spectator.js` cameras; `link.js` watching by code; `main.js` the page.
- `orders/` understanding of words and speech, including offline speech recognition.
- `vendor/` three.js 0.184 and PeerJS with their licences.

All game code uses the axes of the earlier Unity version: +Z ahead, +X right, turning clockwise. Only the shader and the cameras mirror Z for WebGL.

## Tests (Node 22)
    node --import ./tests/loader.mjs --test tests/*.test.mjs

Watching uses the public PeerJS meeting point to connect the two browsers. `?meet=host:port` uses your own.
