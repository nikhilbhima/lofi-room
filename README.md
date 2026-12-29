# lofi room

<a href="https://www.nikhilbhima.com/lofi"><img src="og.jpg" width="100%" alt="A pixel desk by a city window, half night and half day, with a ginger cat beside the laptop"></a>

A pixel room to leave open while you work. **[Open it](https://www.nikhilbhima.com/lofi)**, free, nothing to install.

- **Music:** 41 lofi tapes for focus, rain, late nights, jazz and sleep, plus a radio that composes new songs live in the browser.
- **Weather and light:** rain, snow, fog, storms or your real local weather, by day or by night.
- **Focus timer:** 25, 50 or 90 minutes with breaks, today's minutes and a streak.
- **Sharing:** send this exact room as a link, or start a focus session friends can join.
- **The dice:** rolls a whole matching room, with its weather, sounds and tape.

Tap the lamp, the window, the mug, the laptop and the cat.

## Run it

```
git clone https://github.com/nikhilbhima/lofi-room
cd lofi-room
python3 scripts/serve.py
```

Then open http://127.0.0.1:4321/lofi/. There is no build step and no framework: it's one HTML file, plain JavaScript modules and two canvases.

The tapes stream from a server, so the repo stays small. If you put up your own copy, host the MP3s yourself and change `SONG_BASE` in `js/tapes.js`. Live local weather only works on the site.

## How it works

| File | What it does |
| --- | --- |
| `js/main.js` | Wires everything together |
| `js/scene.js` | Draws the room: light, weather, the cat's tail, the city windows |
| `js/compose.js` | Turns a song title into a full song, the same one every time |
| `js/music.js` | Plays it with the Web Audio API |
| `js/tapes.js`, `js/tapelist.js` | The recorded songs |
| `js/timer.js` | Focus sessions that survive a reload |
| `js/card.js` | Share cards and share links |
| `js/presets.js` | Moods, weathers and the rooms the dice can roll |

Handy links: `?theme=day` or `?theme=night`, `?clean` (no hints), `?muted`.

## Test it

```
npm install
python3 scripts/serve.py &
npm test
```

Needs Google Chrome. It checks 12 screen shapes and walks through the room the way people use it, on a computer and on a phone.

## Credits

- **Songs:** [Open Lo-Fi](https://github.com/btahir/open-lofi) by Bilal Tahir, public domain
- **Piano:** Salamander Grand Piano by Alexander Holm, CC BY 3.0
- **Sound effects:** made with [ElevenLabs](https://elevenlabs.io)
- **Art:** made with GPT image
- **Fonts:** Pixelify Sans and Departure Mono, SIL Open Font License

The code is under the [MIT License](LICENSE). The songs, piano, sounds and fonts keep their own terms above.
