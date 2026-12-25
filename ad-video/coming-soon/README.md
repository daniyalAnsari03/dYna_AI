# dYna AI: "Coming Soon" ad for dYna Business

A 45 second ad for dYna Business, the shop part of dYna AI. It has no voice, only music and sound. The words on screen are in easy Roman Urdu.

## Which file is which

| File | For | Shape | Size |
| --- | --- | --- | --- |
| `desktop/dYna-AI-Business-Coming-Soon-45s-Desktop-4K.mp4` | YouTube, TV, big screens | 16:9 | 3840 x 2160 |
| `desktop/dYna-AI-Business-Coming-Soon-45s-Desktop-1080p.mp4` | Website, Facebook, WhatsApp on a computer | 16:9 | 1920 x 1080 |
| `mobile/dYna-AI-Business-Coming-Soon-45s-Mobile-4K.mp4` | Reels, Shorts, TikTok, best quality | 9:16 | 2160 x 3840 |
| `mobile/dYna-AI-Business-Coming-Soon-45s-Mobile-1080p.mp4` | WhatsApp Status, Stories, quick sharing | 9:16 | 1080 x 1920 |

All four are 45 seconds long at 60 frames per second.

The videos are stored with Git LFS, because GitHub does not take normal files over 100 MB. To get them on a computer, install Git LFS, then clone the repository or run `git lfs pull`.

## The plan

- A "Coming Soon" ad for dYna Business.
- No voice. Only music and sound.
- Real parts of the app are shown, with sample data only.
- A keyboard sound plays while the words are typed.
- Pages slide in on the beat of the music.
- A team scene shows that the whole shop works together.
- The first 2.6 seconds are a quiet logo.
- The end card says: Coming Soon, Daniyal, Founder of dYna AI.

## Scenes, in order

1. Quiet logo
2. The old way: Copy, Bill, Calculator, Tension
3. "Bas likh do"
4. Typing the message and sending it
5. "Bill khud ban gaya"
6. "Ho gaya"
7. "Bill ki photo lo"
8. "Har product ka hisaab"
9. "Team ko bulao": the invite link and Join
10. "Sab apne phone par"
11. What the Malik, the Manager and the Salesman each see
12. "Kisne kya kiya"
13. Rs 183,100
14. "Poori dukaan ek jagah"
15. Logo and Coming Soon

## How it was made

- Every frame is a function of time, written in `film.js`. The same time always gives the same picture.
- `film.html` is the page that is filmed. It has its own layout for mobile.
- The scenes use 3D objects.
- Playwright took a screenshot of every frame: 2700 frames (45 seconds x 60).
- ffmpeg joined the frames into a video (x264, crf 16).
- The music runs at 128 BPM. The first beat is at 2.594 seconds, right after the quiet logo.

The source files are not in this folder, only the finished videos.

## Colour theme

| Colour | Used for |
| --- | --- |
| `#191919` | Dark background |
| `#0b0b0b` | Deeper background |
| `#d97757` | Orange accent: caret, tags, glow, scan line |
| `#f0efec` | Light text |
| `#a3a29d` | Grey second text |
| `#fbf7ef` | Cream pills and chips |
| `#ffd9c7` | Soft peach glow |
| `#2b2724` | Keyboard keys |
| `#171412` | Shadow of the keyboard keys |

Fonts: Inter and Inter Display. The brand name is in Liberation Serif.

## Sound

The sound was made in `sound.py` from the same timing as the picture, so each sound falls on its movement.

Recordings used, all CC0 (free to use):

- SFX Kit by Wyzowl
- Keyboard and paper recordings by Ben Burnes
- Instruments from VSCO-2-CE

The bass and the bells are synthesised.

## How the videos came to be

1. **The explainer.** First came a video of 2 minutes 18 seconds about dYna Business, with a Roman Urdu voice (Kokoro, a female computer voice) and drawn people. It is not in this folder.
2. **The first "Coming Soon" ad, 30 seconds.** No voice, only music and small real-life sounds. Ten pictures were approved first, then the film was made from them. The owner loved it.
3. **This version, 45 seconds.** Nothing was taken out. New: the team scene (invite, link, Join, and what the Malik, the Manager and the Salesman see) and the quiet logo of 2.6 seconds at the start. It was made for desktop and mobile, each in 4K and 1080p.

## Editing and checks

- The frames are made in parts of 60 frames (one second). After a change, only the seconds that changed are made again.
- The mobile film is the same page, opened as `film.html?v=m`.
- All 2700 frames of each film were compared with small previews.
- Pages turn within 23 ms of the beat.
- There are 86 key sounds, each within 20 ms of its letter.
- Loudness is -13.6 LUFS, with a peak of -1.5 dBFS.
- The sound was checked by measuring only, not by ear.

## Planned, not built (2026-12-25)

- **Malik ki nazar:** an alert when something is sold too cheap, a limit on discounts, and a count at the end of each shift. Not approved to build yet.
- **Clothing sizes and colours:** one product in many sizes and colours, and a setup plan for a clothing shop. Not built, and the plan is not written yet.
- **Neon, Railway, Render and Amazon RDS connections:** not tested live yet.
- **A separate dYna AI video:** dropped for now.

Already built and live: the dYna Business Company Workspace, all seven steps. The owner's check of steps 4 to 7 is still open.
