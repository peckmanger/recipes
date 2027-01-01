# Recipes

A private recipe book for the iPhone Home Screen. Every recipe is a schedule: set the meal time and it shows when to start, on which day, and when you work or wait.

## Where recipes are kept

- Recipes are stored only in the browser on your device, encrypted with a key made from your access code (AES-GCM, PBKDF2).
- This repository and the published page contain the app and no recipes. Anyone can open the page, but they get their own empty book.
- After the code was entered once, the device remembers it until you lock the app. Settings can make it ask every time.
- Nobody can reset a forgotten code. A backup file brings the recipes back.
- Backup files are not encrypted, so keep them somewhere private.
- A short code can be guessed by someone who copies the phone's storage. A longer one is safer.

## Working on it

The app is plain HTML, CSS and JavaScript. There is nothing to install or build.

```
python3 -m http.server      # then open http://localhost:8000
npm test
npm run stamp               # after any change to the app, before committing
```

`npm run stamp` updates the version in `sw.js`. Without it, phones keep using the old files. A test checks it.

The app icon is `icons/icon.svg`. The PNG files next to it are made from it, because iPhones need a PNG for the home screen; after changing the SVG, export them again at the same sizes. `icon-maskable-512.png` holds the drawing at 80% so Android can crop it.

| File | What it does |
| --- | --- |
| `js/app.js` | The screens |
| `js/editor.js` | The recipe editor and the page for one step |
| `js/parts.js` | Pieces and state the screens share |
| `js/schedule.js` | Works out times and days from the meal or the start time, or durations only |
| `js/import.js`, `js/grabber.js` | Reads recipes from websites; the grabber is the script used in the iPhone Shortcut |
| `js/recipe.js` | The recipe format and backup files |
| `js/store.js` | Encrypted storage and the access code |
| `js/export.js` | Text and web page exports |

GitHub Pages serves the `main` branch. The Barlow fonts are under the SIL Open Font License (`fonts/OFL.txt`).
