# ThinkReel

A Deepstash-style app with Tinder-style swiping. Each card is one thought-provoking idea from a great thinker, a psychology study or a scientific discovery, and each one names the book or study it comes from. As you swipe, the feed learns which tags you like and shows you more ideas like them.

It's a plain static site: no framework, no server and no install.

**Live:** https://murryisdeveloping.github.io/thinkreel/

## Install on your phone
Open the link above, then:
- **iPhone (Safari):** tap Share, then **Add to Home Screen**
- **Android (Chrome):** tap **Install app** (or use the ⋮ menu)

It runs full-screen and keeps working offline once it has loaded.

## Deploy an update
GitHub Pages republishes automatically on every push to `main`:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-data.ps1   # if content changed
# bump VERSION in sw.js (e.g. thinkreel-v1 -> thinkreel-v2) so installed apps pick up the change
git add -A; git commit -m "Update"; git push
```

Installed copies fetch the new version in the background and show it the next time they're opened.

## Run it locally

### Option 1: open the file
Double-click `index.html`. It works straight from disk because the data loads as a `<script>`, not through `fetch`.

### Option 2: serve it locally (needed to open it on your phone)
From the `thinkreel` folder, run any static server. Python is the quickest if you have it:

```powershell
python -m http.server 8080
```

Then open http://localhost:8080. To use it on your phone, open `http://<your-PC's-IP>:8080` on the same Wi-Fi.

With Node installed, `npx serve .` works too.

## Rebuild the content

Ideas are written as JSON files in `data/raw/`. The app reads one merged file, `data/posts.js`. Rebuild it after you add or edit any raw file:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-data.ps1
```

The script checks for valid JSON, missing fields, duplicate IDs and titles, and tags that aren't on the allowed list. It prints a count for each file and lists any problems it found.

### Post format

```json
{
  "id": "soc-001",
  "title": "Short punchy headline",
  "body": "60-130 words explaining the idea and how to use it.",
  "thinker": "Socrates",
  "source": "Apology",
  "sourceDetail": "Plato, c. 399 BC, Apology 38a",
  "tags": ["self-knowledge", "meaning", "virtue"]
}
```

Tags have to come from the allowed list in `scripts/build-data.ps1`. A fixed vocabulary is what lets ideas from different thinkers share tags, so likes carry over between them.

## How to use it

| Action | Touch / mouse | Keyboard |
|---|---|---|
| Like | Swipe right or ♥ | → |
| Pass | Swipe left or ✕ | ← |
| Bookmark | Bookmark button | B |
| Undo last swipe | ↺ | Z |

- **Discover**: the swipe deck. Tap any `#tag` on a card to swipe only that tag.
- **Explore**: search tags, thinkers or text. Tap a tag or thinker to open a filtered deck, or tap a result to read it.
- **Saved**: your bookmarks.
- **Taste**: what the feed has learned about you (tag weights), your liked ideas, and a reset button.

## How recommendations work (`app.js`)

- **Like**: +1 to each of the post's tags and +0.5 to its thinker.
- **Pass**: −0.4 to each tag and −0.2 to the thinker.
- **Bookmark**: an extra +0.6 to each tag.
- A post's score is the sum of its tag weights ÷ √(number of tags), plus its thinker's weight.
- After your first 3 swipes, the next card is drawn with weighted random (softmax) sampling, so higher-scoring ideas come up more often but the feed never locks into one rut. 20% of cards are picked at random to keep things fresh.
- Tags that showed up a lot in your last 15 swipes are damped a little, so the feed rotates between the things you like instead of drilling into one.
- A card chosen because of your taste shows a "Because you like #tag" label. A random pick shows "Something different".
- **For you / Random** switch (top of Discover): Random ignores your taste completely and shows anything. Your swipes still train the feed, so a stint in Random is a good way to widen what "For you" shows you.
- **Books & studies / Thinkers you might like** (Taste tab): each book and thinker is ranked by how well its ideas match your tag weights, boosted by ideas from it you've liked. Tap one to swipe just its ideas.

All state (taste, history and bookmarks) is saved in your browser's `localStorage`. Clearing site data resets it.

## Files

```
index.html               app shell
styles.css               styling
app.js                   swipe deck, recommender, search, bookmarks
data/raw/*.json          source content, 100-150 posts per file
data/posts.js            generated: all posts merged
scripts/build-data.ps1   merges and validates raw files into posts.js
```
