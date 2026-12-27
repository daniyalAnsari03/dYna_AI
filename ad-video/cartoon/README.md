# dYna AI Business: cartoon ad (version 2)

A 31.5 second cartoon ad for dYna AI Business, the shop part of dYna AI.

- The people are drawn cartoon characters, not real people.
- The movement is drawn in code. Nothing was filmed.
- The look is the same as the 45 second "Coming Soon" ad in `ad-video/coming-soon/`: same colours, same fonts, same page layouts, same real app cards and end card. Only the movement of the cartoon is new.
- No voice. Only music and sound.
- The words on screen are in simple Roman Urdu.
- All names, shops, numbers and the typed message are sample data, not real shops or customers.
- Made in 4K and 1080p, for desktop (16:9) and mobile (9:16).

## Which file is which

| File | For | Shape | Resolution | Size |
| --- | --- | --- | --- | --- |
| `desktop/dYna-AI-Business-Cartoon-Ad-v2-Desktop-4K.mp4` | YouTube, TV, big screens | 16:9 | 3840 x 2160 | 159.3 MB |
| `desktop/dYna-AI-Business-Cartoon-Ad-v2-Desktop-1080p.mp4` | Website, Facebook and WhatsApp on a computer | 16:9 | 1920 x 1080 | 34.3 MB |
| `mobile/dYna-AI-Business-Cartoon-Ad-v2-Mobile-4K.mp4` | Reels, Shorts, TikTok, best quality | 9:16 | 2160 x 3840 | 166.6 MB |
| `mobile/dYna-AI-Business-Cartoon-Ad-v2-Mobile-1080p.mp4` | WhatsApp Status, Stories, quick sharing | 9:16 | 1080 x 1920 | 36.6 MB |

All four files:

- Video: H.264 High profile, yuv420p, 60 frames per second, 1890 frames.
- Length: 31.5 seconds.
- Sound: AAC-LC, 320 kbps, 48 kHz, stereo.
- Loudness: -13.9 LUFS, true peak -1.4 dBFS, loudness range 5.5 LU.
- Video bit rate: about 40 to 42 Mbps for 4K, about 8.4 to 8.9 Mbps for 1080p.

The 4K files are stored with Git LFS, because GitHub does not take normal files over 100 MB. To get them, install Git LFS and clone the repository, or run `git lfs pull`.

## The story, scene by scene

Times are seconds from the start of the film. The music is 128 beats a minute, so one beat is 0.46875 seconds and one bar is 1.875 seconds.

| Time (s) | Bar | What happens |
| --- | --- | --- |
| 0.20 to 2.08 | 1 | The first page has a sand background and the heading "Hisaab haath se nikal raha hai?" (The accounts are slipping out of your hands?). Malik, a shopkeeper with a beard and a rust kurta, writes at the counter. The copy, a 3D notebook, twitches. |
| 2.08 to 3.95 | 2 | He looks at the camera, pokes it, and gets a shock. |
| 3.95 to 5.83 | 3 | The copy pulls him up. He pulls back down. The copy snaps loose (snap at 5.36 s) and he falls. |
| 5.83 to 7.70 | 4 | The copy teases him. A bill sticks to his face. He throws it off, gets angry, and gets up with his legs spinning. |
| 7.70 to 11.45 | 5 and 6 | He runs past the five shops and jumps over the calculator. The copy circles his head. He dives (10.98 s) and catches the copy (11.22 s). |
| 11.45 to 13.33 | 7 | He rides a bill like a surfboard (11.57 s). The music stops when he sees what he is standing on. He slips (12.27 s), hangs in the air, and waves at us. |
| 13.33 to 15.20 | 8 | He crashes (13.33 s). Bills rain down. The calculator hits his head (13.91 s), he is dizzy, and the copy lands on his head like a hat (14.5 s). |
| 15.20 to 20.83 | 9 to 11 | The typing page: dark background, cream heading "Aap bas likh dein." (Just write.). He types "Rashid Traders ko 5 carton oil diye, 20 hazaar mile, baqi udhaar" (5 cartons of oil given to Rashid Traders, 20 thousand received, the rest on credit), one letter at a time from 16.25 s. The message is sent at 20.36 s. |
| 20.83 to 22.70 | 12 | The heading "Bill khud tayyar." (The bill is ready by itself.). The bill card comes together from its pieces. |
| 22.70 to 23.05 | 13 | He jumps onto the Allow button (22.70 s). The heading "Ho gaya." (Done.) comes at 23.05 s. |
| 22.70 to 26.45 | 13 and 14 | The app's "Saved. This is sale 214." pill appears. He dances with two friends: a salesman with a cap, and a young person. |
| 26.45 to 31.50 | 15 to the end | A hard cut to the logo: "dYna AI", with "Business" under it. "Coming Soon" is typed letter by letter from 27.5 s. Last line: "Daniyal, Founder of dYna AI". |

Translations of the on-screen Roman Urdu are in brackets above. The typed message is sample text.

## The people

- **Malik**: the shopkeeper. Beard and rust kurta. He is the main character.
- **The copy**: a 3D notebook with a ledger page. It flies, looks back, teases, and lands on his head.
- **The five shop doors**: each shop has its own wall colour and a person in the door who watches.
  - Malik Garments: a person with a cap.
  - Al Madina Karyana: a person in a hijab.
  - Hamza Mobile: a young person.
  - Noor Cloth House: a person with long hair.
  - Bilal Chai: an old person.
- **The two friends in the dance**: a salesman with a cap, and a young person.

All the people come from the same character kit as the app's Business page, so they match the app.

The face has 15 named expressions: calm, busy, happy, joy, wow, shock, shout, grit, strain, doubt, gulp, sad, dizzy, puff and pain.

## The movement

The body is a rig in code (`rig3.js`, named TOON):

- A bending spine, so the body can bend back and lean.
- Arms and legs solved with inverse kinematics, so the hands and feet reach their targets.
- Fingers that move on their own.
- A run cycle where the feet stay planted and do not slide.
- Weight: every pose goes through a spring simulation (`live()`). Parts follow a little late and swing a little too far, like real weight.

Camera and effects:

- The camera moves near and far: close on the faces, wide in the street.
- Dust, stars and lines. One outline goes around the dust.
- A thin clay-coloured wire shows the path of the copy through the air.
- The calculator goes on the counter, then in the street, then on his head.

## The design

### Layout

- **Desktop (1920 x 1080)**: the heading is at the top left, about 104 px from the left edge. The app card or action sits on the right, around x 862 and y 312.
- **Mobile (1080 x 1920)**: the heading is at the top, around y 104 to 110 px. The app card sits below it, from about y 640.
- **Page turns**: the pages slide in from the bottom, then from the right. At bar 15 (26.45 s) there is a hard cut to the logo.
- **Grain**: a film-grain layer covers the whole picture, so it does not look flat.

### Headings

- Font: Inter Display, weight 600, letter-spacing -0.045em, line-height 0.98.
- Each word slides up from behind a mask, one word at a time, on the beat.

| Heading | Desktop size | Mobile size | Text colour |
| --- | --- | --- | --- |
| Hisaab haath se nikal raha hai? | 136 px | 176 px | #191919 |
| Aap bas likh dein. | 190 px | 232 px | #fbf7ef |
| Bill khud tayyar. | 160 px | 212 px | #fbf7ef |
| Ho gaya. | 230 px | 236 px | #191919 |

The first heading is two lines on desktop and three lines on mobile.

### Fonts

- **Inter Display 600**: all the big headings, and the text in the "Coming Soon" pill.
- **Inter**: the text of the app cards and the small labels. The name in the logo is Inter 500 at 118 px.
- **Liberation Serif**: in the logo, the "Y" in the name is in clay, "AI" is grey at 82 px, and "Business" is grey at 64 px, under the name.
- **Kalam Bold (700)**: a handwriting font, loaded for the handwritten text in the film.

### Colours

These are the main colours. More shades for the people, shops and objects are in the source files.

| Colour | Hex | Used for |
| --- | --- | --- |
| Dark ink | #191919 | Headings on light pages, text in the pill, dark background |
| Warm brown glow | #7d432f | Warm light on the dark typing page |
| Light text | #f0efec | Light text on dark pages |
| Logo name | #e9e4dc | The "dYna AI" name in the end card |
| Grey text | #a3a29d | "AI", "Business", hint text |
| Cream | #fbf7ef | Pills, cards, headings on dark pages |
| Sand | #f7ecd9, #eedfc6, #dfc8a4 | Background of the first page and the street |
| Clay accent | #d97757 | Accent: the cursor, the "Y" in the logo, glows |
| Light clay | #edb29c, #f0b9a3, #f3cdb7, #e58a69 | Soft glows and gradients |
| Dark clay | #bd5f42, #b9593b | Dark edges of the clay gradients, shadows |
| Rust | #8a4a35, #642f20, #4a2116 | Malik's kurta and the darker rust shades |
| Hair | #3f322c | Hair |
| Peach glow | #ffd9c7 | Soft peach glow |
| Stone grey | #c9c8c3, #8d8c88 | Walls and people in the background |

The palette is the same as the 45 second "Coming Soon" ad.

### Real app parts

The sale card, the "Saved" pill, the Allow button and the message box are taken from the real app's CSS and HTML, with sample data. The message box shows "Ask about your shop" when it is empty.

## The sound

- No voice.
- Tempo: 128 beats a minute. The music starts at 0.2 seconds.
- The groove in bars 12 to 14 is built on G, B minor and A. Earlier bars use a few notes on piano and pizzicato strings.
- Instruments: piano, pizzicato strings, bowed strings, bass, claps, snaps, bells and percussion.
- Keyboard: one key sound for each typed letter. Each one is a little different. The music steps back while the letters are typed, so the keyboard is the loudest sound.
- Foley (small real-life sounds): pencil writing, paper, page turns, card slides, fabric, and whooshes. Each one sits on the moment of its picture.
- Room and hall reverb on some sounds. The music ducks a little under the sound effects, and the kick makes a short pump.
- Loudness: -13.9 LUFS, true peak -1.4 dBFS. The sound was checked by measurement, not by listening.

### Sources

All recordings are CC0 (public domain, no credit needed). Credit is given here as thanks.

- **SFX Kit by Wyzowl**: sound effects, also in the FastMotion sound pack.
- **Ben Burnes**: keyboard and paper sounds, from the Media Cut Workbench sound pack.
- **VSCO-2-CE and VSCO 1 Percussion**: instrument and drum samples (piano, strings, bass, drums).
- **VCSL**: woodblock sounds.

The bass, snaps, bells and slides are made in code.

## How it was made

1. **Drawn in code, not filmed.** One web page (`film.html`) draws the whole film. Any moment is drawn by asking the page for that time (`seek(t)`), so the same time always gives the same picture.
2. **Mobile** is the same page in a mobile layout (`film.html?v=m`), 1080 x 1920.
3. **Drawing**:
   - The cartoon body, faces and hands are drawn with SVG and code (`rig3.js`).
   - The five shops are drawn in `street.js`.
   - The 3D copy, bills and calculator are drawn with three.js (`obj3.js`).
   - The real app cards come from the app's own CSS and HTML parts.
4. **Frames**: Playwright, with headless Chromium, moves the clock to each frame at 60 frames per second. Each frame is taken as a JPEG and sent to ffmpeg. The 4K version uses a device pixel ratio of 2.
5. **Pieces**: the film is made in pieces of 30 frames (half a second). There are 63 pieces. Each piece is encoded with x264 (High profile, preset medium, CRF 16). If one part changes, only its pieces are made again.
6. **Join**: ffmpeg joins the 63 pieces with the sound (AAC, 320 kbps, 48 kHz). The picture is not encoded a second time.
7. **1080p**: made from the 4K file. It is scaled with Lanczos to 1920 x 1080 or 1080 x 1920, then encoded with x264 (CRF 15, preset medium, BT.709 colours).
8. **Sound**: made in Python (numpy, scipy, soundfile). A cue list written by the film code gives the exact time of each sound, so each sound is placed on its picture.

### Tools

- Playwright and headless Chromium
- ffmpeg and x264
- Node.js
- three.js
- Python with numpy, scipy and soundfile

## Versions

- **Version 1**: 27.6 seconds, 1080p only. Shorter, with simpler movement. It is not in this folder.
- **Version 2** (this folder): 31.5 seconds, 60 fps, 4K and 1080p, desktop and mobile.
  - The body and the movement were rebuilt: bending, bigger faces, fingers, weight and follow-through.
  - Five shops with people in the doors.
  - The camera goes near and far.
  - New moments: the copy pulls him up, a bill sticks to his face, the copy lands on his head like a hat.
  - Two friends join the dance.

## Checks

- **Frames and length** (ffprobe): 1890 frames in each file, 60 fps, 31.5 seconds.
- **Frame-by-frame scan** of the 1080p files:
  - No black frames.
  - Frozen frames only in the end card.
  - No sudden jumps except the two planned hard cuts (bar 3 and bar 15).
  - No visible seams at the piece borders.
- **Pictures**: contact sheets of each shape were checked by eye, and 4K stills were checked too.
- **Fixes before this version**:
  - Mouths that showed as white squares in the dance. Each page now has its own clip names.
  - A face hidden by the copy while he pulls. The head is drawn over the arms now.
  - The calculator hit is readable: it holds on the head for a moment.
  - Smoother edges on the limbs and the eyelids.
  - Bills no longer cover the face.
  - The copy no longer covers the "Saved" pill on mobile.
  - Friends' shadows, a smoother slip, quieter whistles.
  - The last two frames were fixed by joining all 63 pieces.

## Rules for the next ads

- The same characters, colours, fonts and layouts as this ad and the 45 second ad. Only the movement of the cartoon is new.
- Always write "dYna AI", never "dYna" alone. The product name "dYna AI Business" stays as it is.

## Not in this folder

The source files (the HTML page, the JavaScript for the scenes, the sound script and the cue list) are not in this folder, the same as the 45 second ad. They can be added later if needed.
