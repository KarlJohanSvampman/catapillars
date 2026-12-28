# Orders: free wording and speech, no AI

- `orders.json` is made from the player's spreadsheet (claude.ai artifact e186578c-b2cc-4601-8ef5-137c853eea81, "Catapillars order phrases").
  Export it as .xlsx, then run `node make-lists.js orders.xlsx`. It names any mistakes in the lists.
- Use: see the comments in `order-desk.js` and `voice.js`. `index.js` exports everything.
- Checks: `node --test test/*.js`
- `voice-worker.js` and `voice.wasm` are @lichess-org/vosk-browser 0.0.3 (Apache-2.0).
- `voice-model-en.tar.gz` is the Vosk small US English model (Apache-2.0) as repacked, with an adapted word list, in the npm package
  @hyssostech/voskspeech-plugin 0.1.1 (MIT). The plain model from alphacephei.com can take its place.
