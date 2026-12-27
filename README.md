# Scrollproof

**Find the second they scroll away, before you post.**

Try it: https://code-aaditya07.github.io/scrollproof/

![Scrollproof showing a reel's pacing score, risk timeline and list of fixes](docs/screenshot.jpg)

## The problem

Editors find out a reel was boring after it is posted, from a retention graph. By then the reel is already out. Scrollproof gives that warning before posting.

## What it does

1. Add a reel, or press **Try the sample reel**.
2. See a timeline of where people are likely to leave, with the most important fixes first.
3. Press **Tightened** to watch the same reel with its dead moments skipped and quick zooms added to shots that drag.
4. Save the tightened video.

The report also has three more tabs:

- **Swipe risk:** low, medium or high for Instagram Reels and YouTube Shorts, with the reasons
- **Quality:** size, shape, frame rate, sharpness, light and sound, and whether the file is ready to post
- **Breakdown:** every shot, how much moves and is heard, the main colours, and the best cover frame to save

There is no account and no upload. The video is read, scored and saved inside your browser.

## How it works

| Step | What happens |
| --- | --- |
| Look | Reads 8 small pictures per second and measures how much changes between them |
| Listen | Measures loudness for the same moments, compared with the reel's own loud parts |
| Find cuts | Marks changes that stand out from the moments around them |
| Score | Combines stillness, silence and time since the last cut. The first 3 seconds count for 40% |
| Tighten | Removes a moment only when nothing moves **and** nothing is heard, so speech over a still shot is never cut |
| Zoom | Splits a long, still shot into parts of about 2.5 seconds and zooms in on every second part. You can turn this off |

### Why the two apps get different answers

Instagram's [skip rate](https://www.socialmediatoday.com/news/instagram-adds-retention-insights-reels/758464/) counts people who leave in the first 3 seconds, so only the opening decides that result. YouTube shows [viewed vs swiped away](https://support.google.com/youtube/answer/12220281), so the opening and the rest both count. How much each part weighs is Scrollproof's own choice, not a published formula. The size and frame rate checks follow [Instagram's minimums](https://help.instagram.com/1038071743007909), and the shape check follows [YouTube's rules for Shorts](https://support.google.com/youtube/answer/15424877).

For a reel with no sound, it can only judge the picture. The rules are in [`src/analyse.js`](src/analyse.js) and [`src/content.js`](src/content.js), and both have tests.

## What it can't do

The score and the swipe risk are estimates from rules. They are not trained on viewer data and are not numbers from Instagram or YouTube. Scrollproof doesn't recognise what is in the picture, and it can't judge the topic, the words or the audience.

## Run it

You need Node 20 or newer. There is nothing to install.

```
npm start
npm test
```

Then open http://localhost:4173. Saving works best in Chrome or Edge.

## Next

- Learn the weights from a creator's own retention graphs
- Send the cuts to Premiere Pro and DaVinci Resolve
- Compare two versions of the same reel

## Credits

Built on 27 December 2026 with help from Claude Code. Fonts: Bricolage Grotesque and Instrument Sans, both under the Open Font License (see `fonts/`).
