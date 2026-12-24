<!-- lang:en -->
# Design System — Narze v7

Narze v7 speaks the **Strata-xeno** design language (source: `D:\Github\Strata-xeno-System-Design`, condensed in `docs/research/strata-xeno-brief.md`). This file is the *how*; `PRODUCT.md` is the *why*. Where v6's "Live Desk" system (cyan accent, no mono) disagrees with Strata-xeno, **Strata-xeno wins** — developer decision, 2026-11-08.

## 1. North star

**"A quiet instrument that comes alive."** The dashboard is a Swiss-editorial control surface: ink on paper, hairlines instead of boxes, one blue signal. Life comes from two places only — the music itself (artwork, live progress, a soft glow in the colour of its picture) and the **bot avatar**, a small plush character that reacts to what the player is doing. Everything else stays still until the user or the player changes something. One exception: the two rows of pictures on the sign-in page, before there is any music to show (§4).

## 2. Rules

1. **One ink, many opacities.** Five base colours flip with the theme (`--bg --surface --ink --accent --ok`, plus Narze's `--warn --danger`). Secondary text, tertiary text, hairlines and fills are ink mixed at 66 / 42 / 12 / 6 %.
2. **Accent is a signal.** Blue marks focus, links, slider/progress fill, an active switch, and live state. Primary buttons are **ink-filled**, not blue. Accent never fills a section.
3. **Pills and hairlines.** Controls are 999px pills with a 1px `--line` border, or a plain icon with nothing around it. Selected = ink fill with `--bg` text. Lists are hairline-ruled rows, not cards, and a page's columns have a hairline between them, not a box each. Only floating layers (menu, dialog, toast) cast a shadow, and it sits *below* the object.
4. **Swiss type.** Inter Variable 600 with negative tracking for headings; JetBrains Mono 0.75rem for labels, timestamps, ids and counts; Anuphan for Thai with zero tracking and taller leading. Every figure is `.num` (tabular, no wrap).
5. **One motion language.** `--ease` = `cubic-bezier(0.23, 1, 0.32, 1)`; durations 160 / 320 ms; stagger 38 ms; height glide 420 ms on `--ease-soft`. Our own code uses bezier curves only (the sign-in pictures, which never stop, are linear). The vendored interaction components (`components/vendor/*`) keep their tuned springs.
6. **Content first.** Hidden start states exist only under `html.js`; reduced motion shows final states; the dashboard reads correctly with WebGL off and with the API down (it says so, plainly).
7. **Music is the hero; the avatar is the guide.** Artwork gets the biggest box on the page and nothing tinted next to it. The avatar appears where a person would otherwise face an empty, waiting, or failed screen; on the sign-in page only when there are no pictures.
8. **Permission shapes the interface.** Controls a user cannot use are not rendered greyed out; the space says why and what would grant control ("Join #Lounge to control playback").
9. **Every number carries its conditions.** Stats say the window ("last 7 days"), charts start at zero and state which direction is better.
10. **Never forbidden-by-default:** scroll hijacking, autoplaying sound, page-load entrance choreography on app routes, glass, gradient text, accent stripes wider than 1px.

## 3. Tokens

The full `:root` block is in the appendix and lives in code at `apps/dashboard/src/styles/tokens.css`. Summary:

| Group | Values |
|---|---|
| Light | bg `#f5f5f7` · surface `#ffffff` · ink `#131316` · accent `#0a62d6` · ok `#1a8a4a` · warn `#b26a00` · danger `#c4302b` |
| Dark | bg `#0b0b0d` · surface `#151518` · ink `#f1f1f3` · accent `#5aa2ff` · ok `#4cc380` · warn `#f0a640` · danger `#ff6b62` |
| Radius | r1 8 · r2 12 · r3 16 · window 20 · stage 28 · pill 999 |
| Motion | t1 160 · t2 320 · glide 420 · stagger 38 (ms) |
| Layout | gutter 24px · sidebar 224px · Queue column `--queue-w` `minmax(300px, 360px)`, 290px at 901–1000px · as wide as the window, a page's rows at most `--max` 1360px beside the Queue · no top bar above 900px |
| Layout ≤ 900px | gutter 16px, more past 592px so that a page is at most 560px wide · top bar `--nav-h` 56px · bottom menu `--menu-h` 61px + safe area |
| Docked | playing bar `--bar-h` 111px (it writes its own height: 99.5px without the buttons), 64px at ≤ 900px · `--dock-h` = everything docked to the bottom edge now |
| Breakpoints | 900 (phone or wide) · 1000 · 1180 · 1600 |

`--warn` and `--danger` are Narze additions; their text contrast must be measured ≥ 4.5:1 before use as text.

**Styling technology:** plain CSS — global `tokens.css`, global `ui.css` for the shared parts (§5), and CSS Modules per component for its own layout. No Tailwind (Strata-xeno ships none, and every vendored component is plain CSS).

**Islands:** derived tokens (`--ink-2 --ink-3 --line --fill`) are computed on `:root` and do not re-derive when a descendant redefines `--ink`. Any always-dark surface must re-declare them as literals (see `.deep` in `tokens.css`).

Theme: system / light / dark, stored under `narze.theme`, applied by a pre-paint script. **`--mood`** is a registered `<color>` property set from the picture the current track shows (its artwork, or its stand-in); it is used only in the glow behind the song (a radial gradient, 16% at its middle) and in the voice sheet, transitioned over 800 ms.

## 4. Layout

- **App shell (#207):** above 900px there is no top bar: left menu, content and Queue column from the top edge down and from the left edge of the window to the right one, with hairlines between the columns. From 1600px the song and its controls may be 560px wide, not 460px. At ≤ 900px a top bar names the server and holds the account picture, and the menu is at the bottom. The account opens Settings.
- **Current server (#186):** every page acts on it. Above 900px it is the marked row of the server list in the left menu, and a press on another row changes it and opens that server. At ≤ 900px its icon and name are in the top bar, with no box around them; a press opens the list in a sheet, which changes it without leaving the page, except that a server's own page follows to the new server. A long name ends in an ellipsis. With no current server nothing is marked or named, and the first song added asks for one, once. On the page of a server an Admin is not in, its icon and name stand at the top of the content (in the top bar at ≤ 900px), with nothing to press.
- **Main pages (#185):** four, always one tap or click away: Home (`/`, หน้าแรก on a phone; on a wide screen the left menu has เพลง in its place, and `/` leads on to the current server), Search (`/search`), Liked (`/library`), History (`/sessions`). Settings (`/settings`), at most 560px wide, holds in this order: the song page's layout on a wide screen (#199), whether others see which songs I played (#195), each server's settings, the account with sign-out, and the Admin entry for Admins.
  - **Left menu** (> 900px): four icon and label rows, then the servers (`RoomList`: icon, name, the song playing or ว่าง, moving bars while it plays), then the account and Settings at the foot, a 1px line on its right. Only the servers scroll; on a screen too short for that (≤ 520px high) the whole menu does. The เพลง row goes to the current server's player.
  - **Bottom menu** (≤ 900px): the four pages, on solid `--bg` so its small labels stay readable over artwork, fixed to the bottom edge with a 1px line on top. Settings is reached from the account picture. Anything else that docks there, and the end of every page, clears it with `--dock-h`.
- **Playing bar (#187):** the song playing in the current server, on every page but that server's own, fixed to the bottom edge (on the bottom menu at ≤ 900px), solid `--bg` (at ≤ 900px `--surface` at 88% over a 16px blur) with a 1px line on top. Absent when nothing plays. Wide: cover, title, artist and heart · all five controls over the seek bar · volume. ≤ 900px: cover, title and artist · pause and skip, with progress as a 2px line on its top edge. A press on the song opens its page, or at ≤ 900px unfolds the phone player over the page. Without Control Permission the reason takes the controls' place; at ≤ 900px they are just gone, and the player it unfolds says why (#207); a refused command says why there too, for 5 s. It says nothing about the Bot being offline.
- **Queue column (#187, #207):** at the right of every page above 900px but Settings, sticky, scrolling on its own, a hairline on its left. On top is **the one field that adds a song** (`Finder`: "เพิ่มเพลง ค้นหาหรือวางลิงก์", with the microphone of Voice Command at its end); what it finds takes the Queue's place while something is typed, and emptying it brings the Queue back as it was. A pasted link gets a button that plays it. Artists, albums and the choice of source are on the Search page, where the column is the Queue alone, so that a page never has two search fields. The song page has a button that hides and shows the column (ซ่อนคิว / เปิดคิว), always there, with or without a song; the choice is kept in this browser and changes no other page (#189). At ≤ 900px the Queue is a sheet in the phone player. The bar and the column are in the app shell, outside the page motion, so they stay as they are while pages change.
  - **Current page:** ink and weight 600, with a `--fill` row behind it in the left menu; never the accent. `aria-current` says it: `page` on the page itself, `true` on a page under it (a server under Home, a session under History).
  - Every menu target is at least 44px.
- **Home on a phone (#207):** `/`, and a server's own page at ≤ 900px, which the player lies over while a song plays. The idle Bot as on the song page, or the reason why this user cannot control it, then "ห้องนี้เล่นบ่อย" (`Often`), the choice of voice channel for owners, the user's servers (`RoomList`) and the song sharing switch. A Queue that waits with no song playing is listed here too. No headline and no badges.
- **Search (#207):** the page's title, a `SearchField`, then what it is for right now. Before anything is typed: above 900px a row of artists this server plays often, to try (absent when there are none), what the server and the user play most, and the chart, all as `PickRow`s. While something is typed all of that is gone, the best match is a card (§5) and the rest are rows under "เพลงอื่นที่เจอ"; the sources are small `Tabs` at the right end of that heading's line, or alone in its place when there is no heading, so choosing one never moves the results; where they do not fit in that line, they scroll sideways in it. A source that is not available is left out. The phone player's add sheet and search mode are the same, and the search mode has the row of artists too.
- **Liked:** the title, liked songs as rows with a heart, then the playlists.
- **Empty Queue (#195, #196):** in the column and in the phone's Queue sheet, never the words for "next" or "empty". The Queue's heading becomes an invitation (`เปิดเพลงแรกกัน`, or `เพลงต่อไปเอาอะไรดี` while a song plays), with one line that says what to do and what the Bot does when the song ends. Under it, the song each person in the voice channel plays most here (one row for people who share it), then the last three songs played, with who picked each and how long ago. A song is there once, and not while it plays. Each row ends with a 44px round button: play when nothing plays, else "+". Without Control Permission the heading is `ยังไม่มีเพลงต่อไป`, the line says which voice channel to join, and the rows show their length instead. A list with no songs is absent; one that failed says so with a retry button and leaves the other. Focus goes to the heading when its row leaves.
- **History (#197):** the title "เล่นไปแล้ว" with two tabs beside it, "ห้องนี้" (the current server's timeline) or "ที่ฉันฟัง" (the Listening Sessions I took part in, `/sessions?view=mine`), kept in the URL.
  - **Timeline:** newest first, under day headings in the browser's time zone, today and yesterday by name. A row is the start time in mono, the cover with a 2px line running from cover to cover, title and who asked for it (the artist instead when that person turned sharing off), and "+". Played songs are `--ink-2` with a muted cover. At ≤ 900px it is a `.row` like any other, with the time under the title. Older songs load before the end is reached; a button there does the same, and tries again after a failure.
  - **"ตอนนี้" card**, above 900px only: the song playing now, 460px wide at most, with its cover (16:10) and heart, in place of its row. It has no controls, since the playing bar has them. When nothing plays, the idle Bot stands in its place with a line on what to do. Upcoming songs are not listed: the Queue is beside the page.
  - With no current server it says so and offers the server picker.
- **Sign-in page (#192):** what a signed-out visitor sees at every address, which stays as it was, so signing in from a server's link lands on that server. There is no top bar; "Narze" stands above the heading.
  - **Landing (#193):** signing in from `/` opens the server where the user is in a voice channel, else the current one (the last used), on any screen; with neither, Home shows the server list. A `Toast` on the page that opened says why in one sentence. Once per sign-in: a reload, a later visit to `/`, or another tab does not move the user.
  - Two rows of eight square pictures, edge to edge, drift slowly in opposite directions. Below them: one heading, one line, one large Discord button, and what Narze receives from the Discord account. Above 900px the words sit on the left and the button on the right.
  - **Three states:** ready; waiting for Discord, with a cancel button; failed, with a retry button. The state and its button take the same place, and keyboard focus follows them.
  - **No gap:** each row holds its pictures three times and moves by one third, so a tile is never narrower than 6.25vw. The tiles otherwise take the height the words leave, 96px at least.
  - A 44px button on the pictures stops them, pointing at them pauses them, and under reduced motion they are still and the button is gone.
  - **The pictures are not in this repo**, which is public: they are other artists' work, used on a private network only. `art-01.jpg` to `art-16.jpg` are copied into `apps/dashboard/public/art/` (ignored by git) before the build; the crop of each is in `apps/dashboard/src/lib/art.ts`. A build without all sixteen shows the Bot Avatar here and the plain pattern on covers, and asks for no picture.
- **Bot status:** a card on Home, a server's page on a phone included, and above the song on a wide screen since Home leads on to it (#199), only when something is wrong (Bot offline, or no connection after 5 s). A healthy Bot takes no space.
- **Song page (#207):** nothing around the song: no card, border, status label or avatar, only the glow of `--mood` behind it. One column, 460px at most, in the middle of the window: the artwork (a square, 42% of the window's height at most), title and artist with the bell and the heart at their right, who asked for it as plain text, the seek bar, shuffle · restart · pause · skip · loop, and the volume; under them the ซ่อนคิว pill, and beside it the choice of voice channel while nobody can tell which one a song should go to. A window under about 735px high takes the room from the artwork, so that every control stays on screen. Playback controls never sit inside a scroll container.
  - **View only:** the seek bar shows the position and one line with a lock says what would grant control, naming the voice channel to join (`เข้าห้องเสียง “ห้องซ้อม” ก่อน แล้วจะสั่งเพลงได้`) only when every member can see it (#207); no control is drawn.
  - **Nothing playing:** the Bot Avatar beside one sentence and what to do, then "ห้องนี้เล่นบ่อย" (`Often`: up to four songs this server plays most, each with a play button; absent when there are none), and the same pills under it.
  - **Loading:** the picture's place and three lines, exactly where the song will be.
- **Song page layouts (#199):** above 900px Settings chooses one of three, kept in this browser (`narze.songLayout`); a phone always has its own player. Only the chosen one's code is loaded.
  - **Sliding sheet** (default): the song in the middle with the Queue column beside it, as above.
  - **Split screen:** three columns as high as the window with 1px lines between them, each scrolling on its own: the song (280–330px, its picture 16:10); the Queue, with the songs played before in a fold under it; and adding songs (280–340px): the field, then "ห้องนี้เล่นบ่อย" and Apple Music's Thai chart, whose place its results take. The app shell's Queue column and the hide-Queue button are not there as well.
  - **All rooms** (`/rooms`, where the เพลง row then goes): on the left every server of the user's, first those with a song, paused included, each with its icon and name, cover, title, songs waiting, pause and skip, and a 2px progress line at its bottom edge; then the idle ones, which only say so. On the right the current server: its song with the picture beside the controls, and Queue / add-song tabs under it. It works without a current server, never shows a server the user is not in (an Admin's too), and has no playing bar. Without Control Permission a room says ดูได้อย่างเดียว in place of its buttons; the reason is with its song. A press on a room makes it the current one.
  - Up to 1180px the left menu is icons only (72px) in these two layouts. In all rooms it does not list the servers, which the page does.
- **Pages with no drawing of their own** (an album, an artist, a channel, a playlist, a session, a server's settings, Admin): the same titles, rows, tabs and fields as the others, and nothing else.
- **Phone player (#188, #207):** at ≤ 900px the open player covers the whole screen, the top bar too. Its own top row has the fold button, the server's icon and name (a press changes the server), and the two mode buttons (below). Nothing is behind the song but the glow of `--mood`, and in every mode but search first and split screen the edge of the Queue sheet or the keys are at the bottom. Account and Settings are one fold away; Voice Command is in the fields that add or search.
  - It is open on the server's own page, where folding it leads to Home, and opens over any other page from the playing bar; there Back folds it.
  - Folding: swipe down, the fold button or Escape. Unfolding: swipe up on the bar, or press the song. A swipe takes more than 90px, or a quick flick, starts anywhere but on a list, and follows the finger. While it slides, the song's picture travels between the player and its place in the bar. One that starts on the seek bar or the volume belongs to that control, and changes it only if it sets off sideways.
  - **Queue sheet (#189):** on `--surface`. Down, 72px of it shows under the song: a handle, the next song, how many wait, and add-song. A press on it or a swipe up, from there or from the song, pulls it over the player; its handle, a swipe down on anything but the list, or Escape puts it away. Up, it stops 57px from the top and has the song in one line with pause and skip, the list with the clock time each song starts, a fold with the songs played before, and at the bottom edge loop, shuffle, volume (in a sheet) and add-song. Only the list scrolls. A drag in the list never moves a sheet: up and down scrolls, a row's handle reorders, sideways removes. Held sideways there is no edge; a Queue button in the top row opens it. Without Control Permission it opens to look at, with the reason instead of the buttons.
  - What it covers does not scroll and takes no focus, the player under its Queue included. Held sideways, the artwork moves beside the controls; on a screen too short for all of it the requester goes first.
  - **Add sheet:** the search of the Search page, and "ห้องนี้เล่นบ่อย" before anything is typed. A sheet belongs to the page it was opened over: Back closes both.
  - **Modes (#198):** the top row has a remote button, on or off, and one that opens the list of modes. The choice is kept in this browser. Every mode folds, goes back and answers a swipe as above, with the same commands and the same reasons, and keeps pause and skip on screen; only its own code is loaded.
    - *Sheet* is the default described above.
    - *Remote:* pause, skip, quieter and louder as keys of at least 88px both ways. The Queue sheet is the same.
    - *Split screen:* the song and its controls above; the Queue, adding songs, the chart and the songs played before in tabs below. Held sideways they are side by side.
    - *Timeline:* the songs played before, now, and the Queue, each with the time it starts; `–` when nobody can say (one song repeats, or a length is not known). While it is paused every waiting song says พักอยู่ instead, and the end of the line `–`. Up and remove are on each waiting song. The keys stay at the bottom; the seek bar and the volume are part of "now" and scroll with it, the one exception to the rule above.
    - *Search first:* the field at the bottom edge, with artists to try (gone while typing) and a button over it that opens the Queue with the rest of the controls in a `Sheet`; what it finds above; the song in one line on top. It rises over the phone's keyboard.
    - In split screen and timeline the Queue is on screen, so there is no Queue sheet and a swipe up does nothing. A part that scrolls keeps every up and down drag that starts in it, over a slider too.
- Grids always use `minmax(0, …)` tracks; children get `min-width: 0`. Overflow next to sticky elements is `clip`, never `hidden`.

## 5. Component map

House components. The shared ones are global classes in `apps/dashboard/src/styles/ui.css`, named as the chosen design names them (#207); a page uses them as they are, and its CSS module only places them:

| Component | Treatment |
|---|---|
| `.btn` | pill, 48px (`slim` 44); `ink` = the one main action; press scale .96 |
| `IconButton` (`.ib`) | a 44px icon with nothing around it; `line` draws a 36px ring for add and play; pressed = accent; always a name for assistive technology |
| `Transport` (`.play`) | shuffle · restart · pause · skip · loop as plain icons, pause as an ink disc: 64px, 76 on a remote, 48 in the bar, 44 in a list |
| `.text` | a small text button, 44px high (เล่นถัดไป, ล้างคิว) |
| `Tabs` (`.tabs`) | one of a few: 36px pills with a 44px target, links where each has an address; selected → ink fill |
| `SearchField` (`.field`) | 48px pill on surface, icon in front, clear button and any other at its end; focus = accent border |
| `TextField` | a label above a field: server settings, playlists, Admin |
| `Switch` | a native checkbox with `role="switch"`, 44×26, accent when on; its words are part of the target: server settings (24/7, autoplay, announce) and song sharing (#195) |
| `Finder` | a `SearchField` that adds to one server's Queue; what it finds takes the place of what is under it |
| Sliders | native range, 4px track, accent fill via `--p`, 16px ink thumb, 44px target (seek, volume). One that cannot be moved has no thumb |
| `.row` | hairline-ruled list row, 64px: cover, title over one line of detail (`.tx`), then its buttons; enter = `row` (360 ms, −6px) |
| `PickRow` | a song to add: เล่นถัดไป as text and a ringed "+" (play when nothing plays, a tick once it is in the Queue). When the song is playing or waiting here already, its detail line says that in place of the artist |
| `Often` | "ห้องนี้เล่นบ่อย" or "เพลงที่คุณเล่นบ่อย": the songs played most, as `PickRow`s; absent when there are none |
| Queue row | handle, cover, title, "artist, ขอโดย …", length in mono, one X. A press on the song plays it now |
| `RoomList` | the user's servers (`GuildIcon` 36px, name, song or ว่าง, moving bars): left menu, phone sheet, Home |
| `Sheet` | rises from the bottom edge, 88% of the screen at most, veil black 40% (a phone's) |
| Best match (search) | the first result as a card (#190) on the Search page, in the phone's add sheet and in its search mode; the Queue column and split screen have rows only. Radius 28, surface, 1px line, cover 104px on a phone and up to 208px on a wide screen, then the buttons, at least 52px high on a phone: play now in ink, add to queue, and play next as text. With nothing playing there is only play now. One line names the song play now would cut (#191). No source badge, percentage or heart. The whole card of an artist or album opens its page. The song is not repeated in the rows below |
| `Cover` | a song's picture: its artwork; else, or when that fails to load, a stand-in from the sign-in pictures, always the same one for the same song; else ink stripes, with no letter and no hue. Only drawn, never saved as the song's artwork |
| `Badge` | mono 0.6875rem pill; status tint via 55 % border / 80 % text; closed set: `live idle offline ok warn danger` |
| `Card` | r3, surface, 1px line, no shadow |
| `Dialog` | `<dialog>`; enter 200 ms y 8→0, scale .98→1; veil black 45 % |
| `Toast` | §7; an ink pill with `--bg` text, menu shadow, `aria-live="polite"`; 3.2 s, or 10 s with its one 44px underlined button (undo, #191), and it stays while that button is focused or under the pointer. On a wide screen 20px above the bottom edge, 116px with the playing bar; at ≤ 900px 64px from the top, 200px with the Queue up, 96px from the bottom over an empty Queue, or 132px from the bottom in search first, clear of the controls there. How adding a song went is said by one toast in the app shell, with the song's place in the Queue (`เพิ่มแล้ว อยู่ลำดับที่ 8`) and its undo, so both stay when the page changes; it names the server only when that is no longer the one on screen (#207) |
| `Chart` | HTML/CSS bars, zero-based, written values, hidden `<table>` |

Supplied components — `bot-avatars` and `thinking-orbs` are npm packages; the rest are vendored into `apps/dashboard/src/components/vendor/`. All are kept as supplied and re-tokenised to Strata colours through their CSS variables:

| Component | Where it lives in Narze |
|---|---|
| `BotAvatar` (`bot-avatars`) | Bot identity (never a server's): a server with nothing playing, empty/error/offline screens, the sign-in page when it has no pictures, admin node roster. State map: playing → `working`; paused/idle/24-7 hold → `default`; offline/disconnected → `sleeping`. Each guild can dress its avatar (type, hat, glasses, headphones, bow tie, accessory colour) in Guild Settings. |
| `GuildIcon` (app) | A server's identity in every list of servers (left menu, top bar, Home, server picker, sessions, admin): the guild's Discord icon as a rounded square, radius ¼ of its size; when it has no icon or the CDN fails (#170), its first letter in white on one of eight muted tints (≥ 4.5:1), always the same one for a server. |
| `ThinkingOrb` (`thinking-orbs`) | Replaces every spinner for an in-flight AI-ish/remote step: `searching` (search), `connecting` (joining voice / resolving a URL), `weaving` (importing a playlist), `listening` (voice command capture), `composing` (building autoplay suggestions). 20px inline, 64px in sheets. |
| `LatticeLoader` | Timed operations with an outcome: playlist import, queue restore, reconnect — shows elapsed time then done/error mark. |
| `SwipeRow` | Queue rows on touch: swipe left to remove. The row's X and handle do the same from a keyboard. |
| `VoicePill` | Voice Command ("เล่นเพลง …", "ข้าม", "หยุด", "เสียง 40"), as a plain microphone at the end of the field that adds a song. |
| `SloshGauge` | Admin CPU / memory meters (read-only). |
| `Strands` | Inside the voice-command sheet while listening: the only canvas on the song page. |

## 6. Effects budget

- **At most one continuously animating canvas per view.** The song page has none until the voice sheet listens. Leaving the viewport pauses them (all vendored canvases already observe visibility).
- Canvases mount client-only via `next/dynamic({ ssr: false })`. **WebGL** canvases (Strands) also wait for a WebGL2 probe, and `?fx=0`, `prefers-reduced-motion`, `deviceMemory ≤ 2` and Save-Data render without them. `BotAvatar` and `ThinkingOrb` draw on a 2D canvas, need no probe, and honour reduced motion themselves.
- DPR capped at 2 for orbs/avatars and 1.5 for full-bleed canvases.
- BotAvatar instances: at most 6 animating at once; roster views pass `seed` so blinks never sync, and off-screen ones pause themselves.

## 7. Motion recipes

Times are 160 ms (`--t1`), 320 (`--t2`) and 420 (`--t-glide`), with `--ease` unless a row says otherwise; a few moments keep the time written in their row. Only `transform`, `scale`, `rotate`, `translate`, `opacity` and colours move; the blurs below are older and get no company. What arrives fades or rises, what leaves is cut, unless a row says so. Nothing bounces, nothing makes a press wait, and nothing plays again because someone else did something. Reduced motion shows the end state at once (the toast, the rows of the Queue and the voice sheet keep a short fade). `ui.css` has the shared classes; a script moves things only through `lib/slide.ts`, `lib/use-fade.ts` and `lib/use-glide.ts`, the phone player's own `slide.ts`, and `motion/react` for the toast, the Queue's rows and the voice sheet. All start from the place on screen now.

| Moment | Recipe |
|---|---|
| Press | a disc, a pill, a tab: scale .96. An icon with nothing around it: the icon alone, .88. A whole row: the fill `--press`, no scale. 160 ms both ways |
| Skip, restart pressed | also the icon: 3px to the right; −40° round. 160 ms |
| Hover, selected | colours, 160 ms |
| One button, two icons (play and pause, repeat and repeat one, plus and tick) | `IconPair`: opacity 0 → 1 and scale .8 → 1 in one place, the other in reverse, 160 ms; it turns round from where it is |
| Heart, bell | the fill fades, 160 ms |
| Slider held | its thumb at 1.25, 160 ms |
| Seek let go | no motion, a hold: the bar and the time stay where they were let go until the server says the song is there. A refusal, or 5 s without an answer, puts them back; 1 s after the answer they go on by the clock |
| A box that is shown | `.enter`: opacity, 160 ms; `.rise`: also 8px up, 320 ms. One box, never its rows |
| Words that change in place | `useFade`: opacity, 160 ms, once per change; never on load, nor when a hidden parent is shown |
| A list whose rows changed place | `useGlide`: each row in view glides 320 ms to its place, a new one enters as `row`. For someone who has scrolled past the top of it nothing moves: the page scrolls by as much (`usePageGlide`). The Queue has its own (below) |
| Waiting for content | shimmer: a light band moves across, 1.4 s, linear; still with reduced motion |
| Toast | in 240 ms, 8px from the edge it is near, scale .98 → 1; out 160 ms, 4px back to that edge. One pill for one operation: its words change with `useFade` (กำลังเพิ่ม → เพิ่มแล้ว → its undo). When the controls near it move, it glides to its new place, 320 ms |
| Route change | `page`: 260 ms, blur 6px → 0, scale .985 → 1. At ≤ 900px opacity in place of the blur, and nothing under the open player |
| Playing bar comes or goes with the music | up from the bottom edge 320 ms; back down 160 ms |
| Phone player with the first song, and after the last | rises 420 ms; leaves downwards 320 ms. Folded, only the bar leaves |
| Phone player folds or unfolds | slides 420 ms `--ease` between the screen and the playing bar; follows the finger during a swipe, and let go it takes only the time the way left needs, 160 ms at least |
| Queue sheet opens or closes | slides 420 ms `--ease`; follows the finger during a swipe, and let go it takes only the time the way left needs, 160 ms at least |
| Song changes: its words | title, artist and requester together: opacity, with blur 6px → 0 on a large title, 280 ms |
| Song changes: its picture | crossfade 420 ms `--ease-soft`, once the new one has loaded |
| Song changes: the glow | 800 ms `--ease-soft`, one trip: the old colour stays until the new picture's is known. The colour is the most telling one in the picture, by how strong and how light it is and how much of it there is; a picture without colour has a calm grey |
| Track added to queue | `row`: 360 ms from −6px |
| Queue reorder | layout move 320 ms `--ease` |
| Track leaves the Queue | fades where it was, 160 ms, while the rows below glide into its place, 320 ms. Played now: 12px up and scale .98 as it fades, 320 ms |
| Queue row dragged | dimmed to .45 and goes with the pointer, no easing; let go, it glides to its place from there, 320 ms |
| Queue beside the song hides or shows | the song glides to its new middle, 420 ms `--ease-soft`; the Queue comes 24px from the right, 320 ms, and leaves in a cut. Only for the one who pressed |
| Account and Settings in the side menu | glide when the playing bar comes or goes, 320 ms |
| Idle ↔ playing | `phase`: 420 ms `--ease-soft`, 8px and blur 4px, the words 60 ms after the picture. Only while the page is open: never on load or when the server changes |
| Status indicator swap | `orb`: 450 ms, blur 3px, scale .82 → 1 |
| Sign-in pictures | `drift`: one third of the row in 90 s, linear, without end; the second row in reverse |

## 8. Craft checklist (per PR touching UI)

- [ ] `:focus-visible` ring 2px accent, offset 3px; range inputs ring the thumb.
- [ ] Hit targets ≥ 44px (negative-inset `::after` on small controls).
- [ ] Keyboard focus is never lost: what leaves the page hands it to what took its place.
- [ ] `.num` on every duration, count, percentage; mono for metadata.
- [ ] Hover effects guarded by `@media (hover: hover)`.
- [ ] Late-loading boxes (artwork, avatars) reserve size — CLS 0.
- [ ] 320 / 390 / 1024 / 1440 / 1920px × light / dark × th / en: no horizontal overflow.
- [ ] Reduced motion and WebGL-off both render a complete page.
- [ ] Thai copy reviewed with the `kien-thai` rules; English copy plain.

## 9. Performance targets (Narze additions — measure, don't claim)

LCP < 2.5 s · INP < 200 ms · CLS < 0.05 · player route initial JS < 180 KB gz · 60 fps on transitions. Vendored WebGL components load lazily and never on the critical path.
<!-- lang:end -->

<!-- lang:th -->
# Design System — Narze v7

Narze v7 ใช้ภาษาดีไซน์แบบ **Strata-xeno** (ต้นทางอยู่ที่ `D:\Github\Strata-xeno-System-Design` สรุปไว้ใน `docs/research/strata-xeno-brief.md`) ไฟล์นี้ตอบว่า *ทำยังไง* ส่วน `PRODUCT.md` ตอบว่า *ทำไปทำไม* ตรงไหนที่ระบบ "Live Desk" ของ v6 (สีเน้น cyan, ไม่ใช้ mono) ขัดกับ Strata-xeno ให้ **ยึด Strata-xeno** ตามที่ developer ตัดสินใจเมื่อ 2026-11-08

## 1. ทิศหลัก

**"เครื่องดนตรีเงียบ ๆ ที่มีชีวิตขึ้นมาเมื่อเล่น"** dashboard คือแผงควบคุมแนว Swiss-editorial หมึกบนกระดาษ ใช้เส้นบางแทนกล่อง มีสีน้ำเงินเป็นสัญญาณอยู่สีเดียว ความมีชีวิตมาจากสองที่เท่านั้น คือตัวเพลงเอง (ปกอัลบั้ม, progress ที่วิ่งจริง, แสงนวลตามสีของปก) กับ **bot avatar** ตัวละครขนนุ่มตัวเล็กที่ตอบสนองตามสิ่งที่ player กำลังทำ ที่เหลือทั้งหมดอยู่นิ่ง จนกว่าผู้ใช้หรือ player จะเปลี่ยนอะไรบางอย่าง ยกเว้นอย่างเดียวคือภาพสองแถวในหน้าเข้าสู่ระบบ ซึ่งตอนนั้นยังไม่มีเพลงให้แสดง (§4)

## 2. กติกา

1. **หมึกเดียว หลายความเข้ม** สีฐานห้าสีสลับตามธีม (`--bg --surface --ink --accent --ok` บวก `--warn --danger` ที่ Narze เพิ่ม) ส่วนตัวอักษรรอง, ตัวอักษรระดับสาม, เส้นบาง และพื้นจาง ได้จากการผสมหมึกที่ 66 / 42 / 12 / 6 %
2. **สีเน้นคือสัญญาณ** น้ำเงินใช้กับ focus, ลิงก์, แถบเติมของ slider/progress, switch ที่เปิดอยู่ และสถานะ live ปุ่มหลัก **เติมสีหมึก** ไม่ใช่น้ำเงิน และห้ามใช้สีเน้นเป็นพื้นทั้ง section
3. **pill กับเส้นบาง** ตัวควบคุมเป็น pill รัศมี 999px ขอบ 1px สี `--line` หรือเป็นไอคอนเปล่าที่ไม่มีอะไรล้อม สถานะที่ถูกเลือกคือเติมหมึกแล้วตัวอักษรเป็นสี `--bg` รายการใช้แถวคั่นเส้นบาง ไม่ใช่การ์ด คอลัมน์ของหน้าคั่นด้วยเส้นบาง ไม่ใช่กล่องแยกกัน มีแต่ชั้นที่ลอยอยู่ (เมนู, dialog, toast) ที่มีเงา และเงาอยู่ *ใต้* วัตถุ
4. **ตัวอักษรแบบ Swiss** หัวเรื่องใช้ Inter Variable น้ำหนัก 600 ระยะตัวอักษรติดลบ ใช้ JetBrains Mono 0.75rem กับ label, เวลา, id และตัวนับ ภาษาไทยใช้ Anuphan ระยะตัวอักษรเป็นศูนย์และบรรทัดสูงขึ้น ตัวเลขทุกตัวใส่ `.num` (ความกว้างเท่ากัน, ไม่ตัดบรรทัด)
5. **ภาษาการเคลื่อนไหวเดียว** `--ease` = `cubic-bezier(0.23, 1, 0.32, 1)` ระยะเวลา 160 / 320 ms ห่างกันทีละ 38 ms การยืดความสูงใช้ 420 ms บน `--ease-soft` โค้ดที่เราเขียนเองใช้ bezier อย่างเดียว (ยกเว้นภาพในหน้าเข้าสู่ระบบที่เลื่อนไม่หยุด ใช้ความเร็วคงที่) ส่วน component ที่รับมา (`components/vendor/*`) คงค่า spring เดิมที่จูนไว้แล้ว
6. **เนื้อหามาก่อน** สถานะซ่อนก่อนเข้าฉากมีได้เฉพาะใต้ `html.js` ถ้าเปิดลดการเคลื่อนไหวก็แสดงสถานะสุดท้ายเลย ปิด WebGL หรือ API ล่ม dashboard ก็ยังอ่านได้ถูกต้อง และบอกตรง ๆ ว่าเกิดอะไรขึ้น
7. **เพลงคือพระเอก avatar คือคนนำทาง** ปกอัลบั้มได้กล่องใหญ่ที่สุดในหน้า และห้ามมีอะไรติดสีวางข้าง ๆ avatar โผล่ในจุดที่ปกติผู้ใช้จะเจอหน้าจอว่าง, หน้ารอ หรือหน้าที่พัง ส่วนหน้าเข้าสู่ระบบใช้ avatar เฉพาะตอนไม่มีชุดภาพ
8. **สิทธิ์เป็นตัวกำหนดหน้าตา** ปุ่มที่ผู้ใช้กดไม่ได้จะไม่ถูกแสดงเป็นสีเทา ตรงนั้นจะบอกแทนว่าทำไม และต้องทำอะไรถึงจะได้สิทธิ์ ("เข้าห้อง #Lounge เพื่อควบคุมเพลง")
9. **ตัวเลขทุกตัวต้องบอกเงื่อนไข** สถิติบอกช่วงเวลา ("7 วันล่าสุด") กราฟเริ่มที่ศูนย์ และบอกว่าทิศไหนดีกว่า
10. **ห้ามเด็ดขาด** ยึดการ scroll, เสียงที่เล่นเอง, ท่าเปิดตัวตอนโหลดหน้าในหน้าแอป, glass, ตัวอักษรไล่สี และแถบสีเน้นที่กว้างเกิน 1px

## 3. Token

บล็อก `:root` เต็มอยู่ในภาคผนวก และอยู่ในโค้ดที่ `apps/dashboard/src/styles/tokens.css` สรุป:

| กลุ่ม | ค่า |
|---|---|
| สว่าง | bg `#f5f5f7` · surface `#ffffff` · ink `#131316` · accent `#0a62d6` · ok `#1a8a4a` · warn `#b26a00` · danger `#c4302b` |
| มืด | bg `#0b0b0d` · surface `#151518` · ink `#f1f1f3` · accent `#5aa2ff` · ok `#4cc380` · warn `#f0a640` · danger `#ff6b62` |
| รัศมี | r1 8 · r2 12 · r3 16 · window 20 · stage 28 · pill 999 |
| การเคลื่อนไหว | t1 160 · t2 320 · glide 420 · stagger 38 (ms) |
| เลย์เอาต์ | gutter 24px · sidebar 224px · คอลัมน์คิว `--queue-w` `minmax(300px, 360px)` หรือ 290px ที่ 901–1000px · กว้างเท่าหน้าต่าง แถวในหน้าที่อยู่ข้างคิวกว้างไม่เกิน `--max` 1360px · จอกว้างกว่า 900px ไม่มีแถบบน |
| เลย์เอาต์ ≤ 900px | gutter 16px และเพิ่มขึ้นเมื่อจอกว้างกว่า 592px เพื่อให้หน้ากว้างไม่เกิน 560px · แถบบน `--nav-h` 56px · เมนูล่าง `--menu-h` 61px + safe area |
| สิ่งที่เกาะขอบล่าง | แถบเพลง `--bar-h` 111px (แถบเขียนความสูงจริงของตัวเอง ตอนไม่มีปุ่มคือ 99.5px) หรือ 64px เมื่อจอ ≤ 900px · `--dock-h` = ทุกอย่างที่เกาะขอบล่างอยู่ตอนนั้น |
| จุดเปลี่ยนจอ | 900 (มือถือหรือจอกว้าง) · 1000 · 1180 · 1600 |

`--warn` กับ `--danger` เป็นของที่ Narze เพิ่มเอง ก่อนเอาไปใช้เป็นสีตัวอักษรต้องวัด contrast ให้ได้ ≥ 4.5:1 ก่อน

**เทคโนโลยีที่ใช้จัดสไตล์:** CSS ธรรมดา มี `tokens.css` กลาง, `ui.css` กลางสำหรับชิ้นส่วนที่ใช้ร่วมกัน (§5) และ CSS Modules แยกตาม component สำหรับเลย์เอาต์ของตัวเอง ไม่ใช้ Tailwind (Strata-xeno ไม่มี และ component ที่รับมาทุกตัวก็เป็น CSS ธรรมดา)

**เกาะสีมืด:** token ที่คำนวณจากหมึก (`--ink-2 --ink-3 --line --fill`) ถูกคำนวณที่ `:root` ครั้งเดียว ลูกที่ประกาศ `--ink` ใหม่จะไม่ได้ค่าใหม่ตาม พื้นผิวไหนที่มืดตลอดต้องประกาศค่าพวกนี้ใหม่เป็นค่าตายตัว (ดู `.deep` ใน `tokens.css`)

ธีมมีสามแบบ คือตามระบบ / สว่าง / มืด เก็บไว้ใต้คีย์ `narze.theme` แล้วมีสคริปต์รันก่อนวาดหน้าจอเป็นตัวตั้งค่า **`--mood`** เป็น property ชนิด `<color>` ที่ลงทะเบียนไว้ ค่ามาจากภาพที่เพลงที่เล่นอยู่แสดง (ปกจริง หรือภาพแทน) ใช้ได้แค่ในแสงหลังเพลง (ไล่สีเป็นวงกลม เข้มสุด 16% ที่ตรงกลาง) กับ sheet สั่งงานด้วยเสียง และเปลี่ยนค่าแบบค่อย ๆ ไล่ใน 800 ms

## 4. เลย์เอาต์

- **โครงแอป (#207):** จอกว้างกว่า 900px ไม่มีแถบบน เมนูซ้าย เนื้อหา และคอลัมน์คิวเริ่มจากขอบบนสุด และกว้างจากขอบซ้ายถึงขอบขวาของหน้าต่าง มีเส้นบางคั่นระหว่างคอลัมน์ ตั้งแต่ 1600px เพลงกับปุ่มควบคุมกว้างได้ถึง 560px จากเดิม 460px ที่ ≤ 900px มีแถบบนบอกชื่อเซิร์ฟเวอร์และมีรูปบัญชี ส่วนเมนูอยู่ล่าง กดบัญชีแล้วไปหน้าตั้งค่า
- **เซิร์ฟเวอร์ปัจจุบัน (#186):** ทุกหน้าสั่งงานเซิร์ฟเวอร์นี้ จอกว้างกว่า 900px คือแถวที่ถูกทำเครื่องหมายในรายการเซิร์ฟเวอร์ของเมนูซ้าย กดแถวอื่นแล้วเปลี่ยนและเปิดเซิร์ฟเวอร์นั้น ที่ ≤ 900px ไอคอนกับชื่ออยู่บนแถบบนโดยไม่มีกรอบ กดแล้วเปิดรายการเป็นแผ่นเลื่อน เปลี่ยนได้โดยไม่ต้องออกจากหน้าเดิม ยกเว้นหน้าของเซิร์ฟเวอร์เองที่จะย้ายไปเซิร์ฟเวอร์ใหม่ด้วย ชื่อยาวตัดด้วยจุดไข่ปลา ถ้ายังไม่มีเซิร์ฟเวอร์ปัจจุบัน จะไม่มีแถวไหนถูกทำเครื่องหมายและไม่มีชื่อบนแถบ และจะถามให้เลือกครั้งเดียวตอนเพิ่มเพลงแรก เมื่อ Admin เปิดหน้าของเซิร์ฟเวอร์ที่ตัวเองไม่ได้อยู่ ไอคอนกับชื่อของเซิร์ฟเวอร์นั้นอยู่บนสุดของเนื้อหา (ที่ ≤ 900px อยู่บนแถบบน) กดไม่ได้
- **หน้าหลัก (#185):** มีสี่หน้า แตะหรือคลิกครั้งเดียวถึงเสมอ คือ Home (`/` บนมือถือเขียนว่า หน้าแรก ส่วนจอกว้าง เมนูซ้ายมี เพลง แทน และ `/` จะพาไปเซิร์ฟเวอร์ปัจจุบัน), ค้นหา (`/search`), ที่ถูกใจ (`/library`), ประวัติ (`/sessions`) ส่วนหน้าตั้งค่า (`/settings`) กว้างไม่เกิน 560px เรียงตามนี้: เลย์เอาต์หน้าเพลงบนจอกว้าง (#199), ให้คนอื่นเห็นเพลงที่ฉันเปิดหรือไม่ (#195), ตั้งค่าของแต่ละเซิร์ฟเวอร์, บัญชีกับปุ่มออกจากระบบ และทางเข้าแอดมินสำหรับ Admin
  - **เมนูซ้าย** (> 900px): แถวไอคอนคู่กับชื่อสี่แถว ตามด้วยรายการเซิร์ฟเวอร์ (`RoomList`: ไอคอน, ชื่อ, เพลงที่เล่นอยู่หรือ ว่าง, แท่งที่ขยับตอนมีเพลงเล่น) แล้วเป็นบัญชีกับตั้งค่าอยู่ล่างสุด มีเส้น 1px ทางขวา เลื่อนเฉพาะรายการเซิร์ฟเวอร์ ถ้าจอเตี้ยเกินไป (สูงไม่เกิน 520px) จะเลื่อนทั้งเมนู แถว เพลง พาไปหน้า player ของเซิร์ฟเวอร์ปัจจุบัน
  - **เมนูล่าง** (≤ 900px): สี่หน้าหลัก พื้นทึบสี `--bg` ให้อ่านชื่อเล็ก ๆ ได้แม้มีภาพเลื่อนอยู่ข้างใต้ ติดขอบล่าง มีเส้น 1px ด้านบน ไปหน้าตั้งค่าได้จากรูปบัญชี อะไรที่เกาะขอบล่างเพิ่ม และท้ายของทุกหน้า ต้องเว้นที่ให้เมนูนี้ด้วย `--dock-h`
- **แถบเพลงที่กำลังเล่น (#187):** เพลงที่เล่นอยู่ในเซิร์ฟเวอร์ปัจจุบัน มีทุกหน้ายกเว้นหน้าของเซิร์ฟเวอร์นั้นเอง ติดขอบล่าง (ที่ ≤ 900px อยู่บนเมนูล่าง) พื้นทึบสี `--bg` (ที่ ≤ 900px เป็น `--surface` 88% บนเบลอ 16px) มีเส้น 1px ด้านบน ถ้าไม่มีเพลงเล่นก็ไม่มีแถบ จอกว้าง: ปก ชื่อเพลง ศิลปิน และหัวใจ · ปุ่มควบคุมครบห้าปุ่มอยู่เหนือแถบเลื่อนเวลา · เสียง ส่วน ≤ 900px: ปก ชื่อเพลงและศิลปิน · พักและข้าม โดยความคืบหน้าเป็นเส้น 2px ที่ขอบบน กดที่เพลงแล้วเปิดหน้าเพลง ส่วนที่ ≤ 900px จะกางหน้าเพลงบนมือถือขึ้นมาทับหน้าเดิม ถ้าไม่มี Control Permission จะแสดงเหตุผลแทนปุ่มควบคุม (ที่ ≤ 900px มีแค่ปุ่มที่หายไป หน้าเพลงที่กางออกเป็นคนบอกเหตุผล #207) คำสั่งที่ถูกปฏิเสธก็บอกเหตุผลตรงนั้น 5 วินาที แถบนี้ไม่พูดถึงเรื่องบอทออฟไลน์
- **คอลัมน์คิว (#187, #207):** อยู่ทางขวาของทุกหน้าที่กว้างกว่า 900px ยกเว้นหน้าตั้งค่า ติดจออยู่กับที่ เลื่อนในตัวเอง มีเส้นบางทางซ้าย บนสุดคือ **ช่องเดียวที่ใช้เพิ่มเพลง** (`Finder`: "เพิ่มเพลง ค้นหาหรือวางลิงก์" มีไมโครโฟนสำหรับสั่งด้วยเสียงอยู่ท้ายช่อง) ระหว่างที่พิมพ์ ผลที่เจอจะมาแทนที่คิว ลบคำค้นแล้วคิวกลับมาเหมือนเดิม ถ้าวางลิงก์จะมีปุ่มให้เล่นลิงก์นั้น ส่วนศิลปิน อัลบั้ม และการเลือกแหล่งเพลงอยู่ที่หน้าค้นหา ซึ่งคอลัมน์นี้มีแต่คิว หน้าหนึ่งจึงไม่มีช่องค้นหาสองช่อง หน้าเพลงมีปุ่มซ่อนและเปิดคอลัมน์ (ซ่อนคิว / เปิดคิว) อยู่ตลอดไม่ว่ามีเพลงหรือไม่ เบราว์เซอร์นี้จำค่าที่เลือกไว้ และไม่มีผลกับหน้าอื่น (#189) ที่ ≤ 900px คิวเป็นแผ่นเลื่อนในหน้าเพลงบนมือถือ แถบเพลงกับคอลัมน์นี้อยู่ในโครงแอป นอกการเคลื่อนไหวตอนเปลี่ยนหน้า จึงอยู่นิ่งขณะที่หน้าเปลี่ยน
  - **หน้าที่เปิดอยู่:** ใช้สี ink กับน้ำหนัก 600 และมีพื้น `--fill` หลังแถวในเมนูซ้าย ไม่ใช้สี accent บอก screen reader ด้วย `aria-current` เป็น `page` เมื่ออยู่หน้านั้นพอดี และเป็น `true` เมื่ออยู่หน้าย่อยของมัน (เซิร์ฟเวอร์อยู่ใต้ Home, เซสชันอยู่ใต้ประวัติ)
  - ทุกปุ่มในเมนูสูงอย่างน้อย 44px
- **หน้าแรกบนมือถือ (#207):** คือ `/` และหน้าของเซิร์ฟเวอร์ที่ ≤ 900px ซึ่งหน้าเพลงจะทับอยู่ตอนมีเพลงเล่น มีบอทตอนไม่มีเพลงแบบเดียวกับหน้าเพลง หรือเหตุผลที่ผู้ใช้คนนี้สั่งไม่ได้ ตามด้วย "ห้องนี้เล่นบ่อย" (`Often`), ปุ่มเลือกห้องเสียงสำหรับเจ้าของ, เซิร์ฟเวอร์ของผู้ใช้ (`RoomList`) และสวิตช์แชร์เพลง ถ้ามีคิวรออยู่โดยไม่มีเพลงเล่น คิวก็อยู่ตรงนี้ด้วย ไม่มีพาดหัวและไม่มีป้ายสถานะ
- **ค้นหา (#207):** ชื่อหน้า, `SearchField` แล้วเป็นสิ่งที่ใช้ได้ตอนนั้น ก่อนพิมพ์: ที่กว้างกว่า 900px มีแถวศิลปินที่เซิร์ฟเวอร์นี้เล่นบ่อยให้ลองกด (ถ้าไม่มีก็ไม่แสดงแถวนี้), เพลงที่เซิร์ฟเวอร์และผู้ใช้เล่นบ่อย และชาร์ต ทั้งหมดเป็น `PickRow` ระหว่างที่พิมพ์ ทั้งหมดนี้หายไป ผลที่ตรงที่สุดเป็นการ์ด (§5) ที่เหลือเป็นแถวใต้ "เพลงอื่นที่เจอ" ส่วนแหล่งเพลงเป็น `Tabs` เล็กอยู่ท้ายบรรทัดหัวข้อนั้น หรืออยู่ตรงที่ของหัวข้อเมื่อไม่มีหัวข้อ การเลือกแหล่งเพลงจึงไม่ทำให้ผลค้นหาขยับ ถ้าบรรทัดนั้นไม่พอก็เลื่อนไปทางข้างได้ในบรรทัด แหล่งที่ใช้ไม่ได้จะไม่แสดง แผ่นเพิ่มเพลงและโหมดค้นหานำของหน้าเพลงบนมือถือเป็นแบบเดียวกัน และโหมดค้นหานำมีแถวศิลปินด้วย
- **ที่ถูกใจ:** ชื่อหน้า, เพลงที่ถูกใจเป็นแถวที่มีหัวใจ แล้วเป็น playlist
- **คิวที่ไม่มีเพลง (#195, #196):** ทั้งในคอลัมน์คิวและแผ่นคิวบนมือถือ ไม่ใช้คำว่า "ถัดไป" หรือ "คิวว่าง" หัวข้อของคิวเปลี่ยนเป็นคำชวน (`เปิดเพลงแรกกัน` หรือ `เพลงต่อไปเอาอะไรดี` ตอนมีเพลงเล่นอยู่) ตามด้วยข้อความบรรทัดเดียวที่บอกว่าทำอะไรได้ และบอทจะทำอะไรเมื่อเพลงจบ ด้านล่างเป็นเพลงที่แต่ละคนในห้องเสียงเปิดบ่อยสุดในเซิร์ฟเวอร์นี้ (คนที่เพลงตรงกันอยู่แถวเดียวกัน) แล้วเป็นสามเพลงล่าสุดที่เล่นไป พร้อมชื่อคนเลือกและเวลาที่ผ่านมา เพลงหนึ่งขึ้นครั้งเดียว และไม่ขึ้นตอนที่กำลังเล่นอยู่ ท้ายแถวมีปุ่มกลม 44px เป็นปุ่มเล่นถ้าไม่มีเพลงเล่น ถ้ามีจะเป็น "+" ถ้าไม่มี Control Permission หัวข้อเป็น `ยังไม่มีเพลงต่อไป` ข้อความบอกว่าต้องเข้าห้องเสียงไหน และแถวแสดงความยาวเพลงแทนปุ่ม รายการที่ไม่มีเพลงจะไม่ขึ้น รายการที่โหลดไม่ได้จะบอกพร้อมปุ่มลองใหม่ โดยอีกรายการยังอยู่ เมื่อแถวที่ focus อยู่หายไป focus ย้ายไปที่หัวข้อ
- **ประวัติ (#197):** ชื่อหน้า "เล่นไปแล้ว" มีสองแท็บอยู่ข้าง ๆ "ห้องนี้" (เส้นเวลาของเซิร์ฟเวอร์ปัจจุบัน) หรือ "ที่ฉันฟัง" (Listening Session ที่ฉันร่วมฟัง, `/sessions?view=mine`) ค่าที่เลือกอยู่ใน URL
  - **เส้นเวลา:** ใหม่สุดอยู่บน แบ่งด้วยหัวข้อวันตามเขตเวลาของเบราว์เซอร์ วันนี้กับเมื่อวานเรียกเป็นชื่อ แต่ละแถวมีเวลาเริ่มเป็น mono, ปกที่มีเส้น 2px ลากต่อกันจากปกถึงปก, ชื่อเพลง, คนที่ขอ (ถ้าคนนั้นปิดการแชร์ไว้จะเป็นชื่อศิลปินแทน) และปุ่ม "+" เพลงที่เล่นไปแล้วใช้ `--ink-2` กับปกสีอ่อนลง ที่ ≤ 900px เป็น `.row` แบบเดียวกับรายการอื่น มีเวลาอยู่ใต้ชื่อเพลง เพลงเก่าโหลดเพิ่มก่อนเลื่อนถึงท้าย และมีปุ่มตรงนั้นที่ทำแบบเดียวกัน ใช้ลองใหม่ได้เมื่อโหลดไม่สำเร็จ
  - **การ์ด "ตอนนี้"** มีเฉพาะจอกว้างกว่า 900px: เพลงที่เล่นอยู่ กว้างไม่เกิน 460px มีปก (16:10) กับหัวใจ แสดงแทนแถวของเพลงนั้น ไม่มีปุ่มควบคุมเพราะแถบเพลงมีแล้ว ถ้าไม่มีเพลงเล่น จะเป็นบอทตอนไม่มีเพลงพร้อมข้อความบอกว่าทำอะไรต่อ ไม่แสดงเพลงที่กำลังจะเล่น เพราะคิวอยู่ข้างหน้านี้แล้ว
  - ถ้ายังไม่มีเซิร์ฟเวอร์ปัจจุบัน หน้านี้จะบอก และมีปุ่มเปิดตัวเลือกเซิร์ฟเวอร์
- **หน้าเข้าสู่ระบบ (#192):** ผู้มาเยือนที่ยังไม่เข้าสู่ระบบเห็นหน้านี้ในทุกที่อยู่ โดยที่อยู่ไม่เปลี่ยน เข้าสู่ระบบจากลิงก์ของเซิร์ฟเวอร์แล้วจึงอยู่ที่เซิร์ฟเวอร์นั้นต่อ หน้านี้ไม่มีแถบบน คำว่า "Narze" อยู่เหนือหัวข้อ
  - **หลังเข้าสู่ระบบ (#193):** ถ้าเข้าสู่ระบบจาก `/` จะเปิดเซิร์ฟเวอร์ที่ผู้ใช้อยู่ในห้องเสียง ถ้าไม่ได้อยู่ห้องไหน เปิดเซิร์ฟเวอร์ปัจจุบัน (ที่ใช้ล่าสุด) เหมือนกันทุกขนาดจอ ถ้าไม่มีทั้งคู่ Home แสดงรายชื่อเซิร์ฟเวอร์ หน้าที่เปิดมี `Toast` บอกเหตุผลหนึ่งประโยค เกิดครั้งเดียวต่อการเข้าสู่ระบบหนึ่งครั้ง โหลดหน้าใหม่ กลับมาที่ `/` ทีหลัง หรือแท็บอื่น จะไม่ถูกพาไปไหน
  - ภาพสี่เหลี่ยมจัตุรัสสองแถว แถวละแปดใบ เต็มความกว้างจอ เลื่อนช้า ๆ สวนทางกัน ใต้ภาพมีหัวข้อเดียว ข้อความบรรทัดเดียว ปุ่ม Discord ขนาดใหญ่ปุ่มเดียว และข้อความบอกว่า Narze ได้ข้อมูลอะไรจากบัญชี Discord เมื่อจอกว้างกว่า 900px ข้อความอยู่ซ้าย ปุ่มอยู่ขวา
  - **สามสถานะ:** พร้อม, รอ Discord พร้อมปุ่มยกเลิก, ไม่สำเร็จพร้อมปุ่มลองใหม่ ข้อความสถานะกับปุ่มสลับกันอยู่ที่เดิม และ focus ของคีย์บอร์ดย้ายตามไปด้วย
  - **ไม่มีช่องว่าง:** แต่ละแถวมีภาพชุดเดิมสามรอบ และเลื่อนไปหนึ่งในสาม ภาพจึงห้ามแคบกว่า 6.25vw ปกติภาพสูงตามพื้นที่ที่เหลือจากข้อความ แต่ไม่ต่ำกว่า 96px
  - ปุ่มขนาด 44px บนภาพใช้หยุดภาพ ชี้เมาส์ค้างแล้วภาพหยุดชั่วคราว ถ้าตั้งลดการเคลื่อนไหว ภาพจะอยู่นิ่งและไม่มีปุ่มนี้
  - **ภาพไม่ได้อยู่ใน repo นี้** เพราะ repo เป็นสาธารณะ และภาพเป็นงานของศิลปินคนอื่น ใช้ได้แค่ส่วนตัวในวง LAN ก่อน build ให้ก๊อป `art-01.jpg` ถึง `art-16.jpg` ไปไว้ที่ `apps/dashboard/public/art/` (git ไม่ติดตาม) จุดครอปของแต่ละภาพอยู่ใน `apps/dashboard/src/lib/art.ts` ถ้า build โดยมีภาพไม่ครบสิบหกใบ หน้านี้จะแสดง Bot Avatar ปกเพลงจะแสดงลายเรียบ และหน้าเว็บจะไม่ขอไฟล์ภาพเลย
- **สถานะบอท:** เป็นการ์ดบน Home รวมถึงหน้าของเซิร์ฟเวอร์บนมือถือ และเหนือเพลงในหน้าเพลงบนจอกว้าง เพราะที่นั่น Home พาข้ามไปหน้าเพลง (#199) ขึ้นเฉพาะตอนมีปัญหา (บอทออฟไลน์ หรือต่อไม่ติดเกิน 5 วินาที) ถ้าบอทปกติดีจะไม่กินที่เลย
- **หน้าเพลง (#207):** ไม่มีอะไรล้อมเพลง ไม่มีการ์ด ขอบ ป้ายสถานะ หรือ avatar มีแค่แสงจาก `--mood` อยู่ข้างหลัง เป็นคอลัมน์เดียวกว้างไม่เกิน 460px อยู่กลางหน้าต่าง: ปก (สี่เหลี่ยมจัตุรัส ไม่เกิน 42% ของความสูงหน้าต่าง) ชื่อเพลงกับศิลปินที่มีกระดิ่งและหัวใจอยู่ทางขวา คนขอเพลงเป็นตัวหนังสือธรรมดา แถบเลื่อนเวลา แล้วเป็นปุ่มสลับคิว · เริ่มใหม่ · พัก · ข้าม · วนซ้ำ และเสียง ใต้นั้นเป็นปุ่มซ่อนคิว และมีปุ่มเลือกห้องเสียงอยู่ข้าง ๆ ตอนที่ยังบอกไม่ได้ว่าเพลงจะไปเล่นห้องไหน ถ้าหน้าต่างเตี้ยกว่าประมาณ 735px ปกจะหดให้ เพื่อให้ปุ่มทุกปุ่มยังอยู่บนจอ ปุ่มควบคุมการเล่นห้ามอยู่ในกล่องที่ scroll ได้
  - **ดูได้อย่างเดียว:** แถบเวลาบอกตำแหน่ง และมีหนึ่งบรรทัดพร้อมรูปกุญแจบอกว่าต้องทำอะไรถึงจะควบคุมได้ โดยบอกชื่อห้องเสียงที่ต้องเข้า (`เข้าห้องเสียง “ห้องซ้อม” ก่อน แล้วจะสั่งเพลงได้`) เฉพาะห้องที่สมาชิกทุกคนเห็น (#207) ไม่วาดปุ่มควบคุมเลย
  - **ไม่มีเพลงเล่น:** Bot Avatar ข้างหนึ่งประโยคที่บอกว่าทำอะไรต่อได้ ตามด้วย "ห้องนี้เล่นบ่อย" (`Often`: เพลงที่เซิร์ฟเวอร์นี้เล่นบ่อยที่สุดไม่เกินสี่เพลง มีปุ่มเล่นทุกแถว ถ้าไม่มีเพลงก็ไม่แสดง) และปุ่มชุดเดิมอยู่ข้างใต้
  - **กำลังโหลด:** ที่ว่างของปกกับเส้นสามเส้น อยู่ตรงที่เพลงจะมาพอดี
- **เลย์เอาต์หน้าเพลง (#199):** บนจอกว้างกว่า 900px เลือกได้หนึ่งในสามแบบจากหน้าตั้งค่า เบราว์เซอร์นี้จำค่าที่เลือกไว้ (`narze.songLayout`) ส่วนมือถือใช้หน้าเพลงของตัวเองเสมอ โหลดโค้ดเฉพาะแบบที่เลือก
  - **แผ่นเลื่อน** (ค่าเริ่มต้น): เพลงอยู่ตรงกลาง มีคอลัมน์คิวอยู่ข้าง ๆ ตามที่อธิบายไว้ข้างบน
  - **จอแบ่งครึ่ง:** สามคอลัมน์สูงเท่าหน้าต่าง คั่นด้วยเส้น 1px แต่ละคอลัมน์เลื่อนในตัวเอง: เพลง (280–330px ปก 16:10), คิว ที่มีเพลงที่เล่นไปแล้วพับอยู่ข้างใต้ และเพิ่มเพลง (280–340px) มีช่องค้นหา ตามด้วย "ห้องนี้เล่นบ่อย" กับชาร์ตไทยของ Apple Music ซึ่งผลค้นหาจะมาแทนที่ แบบนี้ไม่มีคอลัมน์คิวของโครงแอปและปุ่มซ่อนคิวซ้ำอีก
  - **รวมห้อง** (`/rooms` ซึ่งแถว เพลง จะพาไปแทน): ทางซ้ายคือทุกเซิร์ฟเวอร์ของผู้ใช้ ห้องที่มีเพลงอยู่ก่อน รวมที่พักไว้ แต่ละห้องมีไอคอนกับชื่อ ปก ชื่อเพลง จำนวนเพลงที่รอ ปุ่มพักกับข้าม และเส้นความคืบหน้า 2px ที่ขอบล่าง ตามด้วยห้องที่ว่างซึ่งบอกแค่ว่าว่าง ทางขวาคือเซิร์ฟเวอร์ปัจจุบัน มีเพลงที่ปกอยู่ข้างปุ่มควบคุม และแท็บคิว / เพิ่มเพลงอยู่ข้างใต้ ใช้ได้แม้ไม่มีเซิร์ฟเวอร์ปัจจุบัน ไม่แสดงเซิร์ฟเวอร์ที่ผู้ใช้ไม่ได้อยู่ (Admin ก็เช่นกัน) และไม่มีแถบเพลง ถ้าไม่มี Control Permission ห้องนั้นบอกว่า ดูได้อย่างเดียว แทนปุ่ม ส่วนเหตุผลอยู่กับเพลงของห้อง กดห้องไหนห้องนั้นเป็นเซิร์ฟเวอร์ปัจจุบัน
  - ที่ความกว้างไม่เกิน 1180px เมนูซ้ายของสองแบบนี้เหลือแค่ไอคอน (72px) ส่วนรวมห้องไม่มีรายการเซิร์ฟเวอร์ในเมนู เพราะหน้านั้นมีอยู่แล้ว
- **หน้าที่ไม่มีแบบวาดไว้** (อัลบั้ม, ศิลปิน, ช่อง, playlist, เซสชัน, ตั้งค่าเซิร์ฟเวอร์, admin): ใช้ชื่อหน้า แถว แท็บ และช่องกรอกแบบเดียวกับหน้าอื่น ไม่มีของเฉพาะตัว
- **หน้าเพลงบนมือถือ (#188, #207):** ที่ ≤ 900px หน้าเพลงที่เปิดอยู่คลุมทั้งจอรวมแถบบน มีแถวบนของตัวเอง คือปุ่มย่อ ไอคอนกับชื่อเซิร์ฟเวอร์ (กดเพื่อเปลี่ยน) และปุ่มโหมดสองปุ่ม (ดูด้านล่าง) ข้างหลังเพลงมีแค่แสงจาก `--mood` ทุกโหมดยกเว้นค้นหานำกับจอแบ่งครึ่งมีขอบของแผ่นคิวหรือปุ่มควบคุมอยู่ล่างจอ จะเข้าบัญชีและตั้งค่าให้ย่อก่อนหนึ่งครั้ง ส่วนสั่งด้วยเสียงอยู่ในช่องที่ใช้เพิ่มหรือค้นหาเพลง
  - เปิดอยู่แล้วในหน้าของเซิร์ฟเวอร์เอง ย่อจากตรงนั้นจะไปหน้าแรก ส่วนหน้าอื่นกางขึ้นมาจากแถบเพลง และกดย้อนกลับเพื่อย่อได้
  - ย่อด้วยการปัดลง ปุ่มย่อ หรือ Escape กางด้วยการปัดแถบเพลงขึ้น หรือกดที่เพลง ต้องปัดเกิน 90px หรือสะบัดเร็ว ๆ เริ่มปัดตรงไหนก็ได้ที่ไม่ใช่รายการ และหน้าจอเลื่อนตามนิ้ว ระหว่างเลื่อน ปกเพลงจะเดินทางระหว่างหน้าเพลงกับที่ของมันในแถบเพลง ถ้าเริ่มลากบนแถบเลื่อนเวลาหรือเสียง ถือว่าใช้ตัวนั้น และค่าจะเปลี่ยนเฉพาะตอนที่เริ่มลากไปทางข้าง
  - **แผ่นคิว (#189):** พื้น `--surface` ตอนปิดจะโผล่ให้เห็น 72px ใต้เพลง มีขีดจับ เพลงถัดไป จำนวนเพลงในคิว และปุ่มเพิ่มเพลง กดที่ขอบ หรือปัดขึ้นจากตรงนั้นหรือจากตัวเพลง แผ่นจะขึ้นมาทับหน้าเพลง ปิดด้วยขีดจับ ปัดลงตรงไหนก็ได้ที่ไม่ใช่รายการ หรือ Escape ตอนเปิดจะหยุดห่างขอบบน 57px มีเพลงที่เล่นอยู่ในแถวเดียวพร้อมปุ่มพักกับข้าม รายการคิวพร้อมเวลานาฬิกาที่แต่ละเพลงจะเริ่ม ส่วนพับของเพลงที่เล่นไปแล้ว และที่ขอบล่างเป็นวนซ้ำ สุ่ม ความดัง (เปิดเป็นแผ่น) และเพิ่มเพลง เลื่อนได้เฉพาะรายการ การลากในรายการไม่ทำให้แผ่นขยับเลย ขึ้นลงคือเลื่อน จับที่ขีดหน้าแถวคือจัดลำดับ ปัดข้างคือลบ ถือจอแนวนอนจะไม่มีขอบแผ่น ให้เปิดจากปุ่มคิวที่แถวบน ถ้าไม่มี Control Permission ก็เปิดดูได้ โดยมีเหตุผลแทนปุ่ม
  - หน้าที่ถูกทับเลื่อนไม่ได้และรับโฟกัสไม่ได้ รวมถึงหน้าเพลงที่อยู่ใต้แผ่นคิว ถือจอแนวนอน ปกจะย้ายไปอยู่ข้างปุ่มควบคุม ถ้าจอเตี้ยจนไม่พอ ชื่อคนขอเพลงหายไปก่อน
  - **แผ่นเพิ่มเพลง:** การค้นหาแบบเดียวกับหน้าค้นหา และ "ห้องนี้เล่นบ่อย" ก่อนพิมพ์ แผ่นเป็นของหน้าที่เปิดมันขึ้นมา กดย้อนกลับแล้วปิดไปพร้อมกัน
  - **โหมด (#198):** แถวบนมีปุ่มรีโมตที่กดเปิดหรือปิด และปุ่มที่เปิดรายการโหมด โหมดที่เลือกจำไว้ใน browser นี้ ทุกโหมดย่อ กดย้อนกลับ และปัดได้เหมือนข้างบน ใช้คำสั่งและเหตุผลชุดเดียวกัน และมีปุ่มพักกับข้ามบนจอเสมอ โดยโหลดเฉพาะโค้ดของโหมดที่เลือก
    - *แผ่นเลื่อน* คือค่าเริ่มต้นตามที่อธิบายข้างบน
    - *รีโมต:* พัก ข้าม เบาลง และดังขึ้น เป็นปุ่มใหญ่อย่างน้อย 88px ทั้งกว้างและสูง แผ่นคิวเหมือนเดิม
    - *จอแบ่งครึ่ง:* เพลงกับปุ่มควบคุมอยู่ด้านบน แท็บคิว เพิ่มเพลง ชาร์ต และประวัติอยู่ด้านล่าง ถือจอแนวนอนจะอยู่ข้างกัน
    - *เส้นเวลา:* เพลงที่เล่นไปแล้ว ตอนนี้ และคิว แต่ละเพลงมีเวลาที่เริ่ม ถ้าบอกไม่ได้จะเป็น `–` (วนเพลงเดียวอยู่ หรือไม่รู้ความยาว) ตอนพักเพลง ทุกเพลงที่รออยู่จะขึ้นว่าพักอยู่แทนเวลา และท้ายเส้นเป็น `–` เพลงที่รออยู่มีปุ่มเลื่อนขึ้นและลบ ปุ่มควบคุมอยู่ล่างจอตลอด ส่วนแถบเลื่อนเวลากับเสียงเป็นส่วนหนึ่งของ "ตอนนี้" และเลื่อนไปด้วยกัน เป็นข้อยกเว้นเดียวของกฎข้างบน
    - *ค้นหานำ:* ช่องค้นหาอยู่ขอบล่าง เหนือช่องมีชื่อศิลปินให้ลองกด (หายไประหว่างพิมพ์) กับปุ่มที่เปิดคิวและปุ่มควบคุมที่เหลือใน `Sheet` ผลค้นหาอยู่เหนือขึ้นไป เพลงอยู่แถวเดียวบนสุด ช่องจะขึ้นมาอยู่เหนือแป้นพิมพ์ของมือถือ
    - จอแบ่งครึ่งกับเส้นเวลามีคิวอยู่บนจอแล้ว จึงไม่มีแผ่นคิว และปัดขึ้นจะไม่เกิดอะไร ส่วนที่เลื่อนได้รับการลากขึ้นลงที่เริ่มในส่วนนั้นไว้เองทั้งหมด รวมถึงที่เริ่มบนแถบเลื่อนค่า
- grid ใช้ track แบบ `minmax(0, …)` ทุกครั้ง และลูกของ grid ใส่ `min-width: 0` overflow ที่อยู่ติดกับของ sticky ใช้ `clip` ห้ามใช้ `hidden`

## 5. แผนที่ component

component ที่เราสร้างเอง ตัวที่ใช้ร่วมกันเป็น class กลางใน `apps/dashboard/src/styles/ui.css` ชื่อตามแบบที่เลือก (#207) แต่ละหน้าใช้ตามที่เป็น แล้ว CSS module ของหน้ามีหน้าที่แค่จัดวาง:

| Component | รูปแบบ |
|---|---|
| `.btn` | pill สูง 48px (`slim` 44) `ink` คือปุ่มหลักปุ่มเดียว กดแล้ว scale .96 |
| `IconButton` (`.ib`) | ไอคอน 44px ที่ไม่มีอะไรล้อม `line` วาดวง 36px ให้ปุ่มเพิ่มกับเล่น สถานะที่กดเปิดไว้เป็นสีเน้น มีชื่อสำหรับ screen reader เสมอ |
| `Transport` (`.play`) | สลับคิว · เริ่มใหม่ · พัก · ข้าม · วนซ้ำ เป็นไอคอนเปล่า ปุ่มพักเป็นวงเติมหมึก 64px, 76 ในรีโมต, 48 ในแถบเพลง, 44 ในรายการ |
| `.text` | ปุ่มตัวหนังสือเล็ก สูง 44px (เล่นถัดไป, ล้างคิว) |
| `Tabs` (`.tabs`) | เลือกหนึ่งจากไม่กี่อย่าง pill สูง 36px พื้นที่กด 44px เป็นลิงก์ถ้าแต่ละตัวมีที่อยู่ของตัวเอง ตัวที่เลือกเติมหมึก |
| `SearchField` (`.field`) | pill สูง 48px พื้น surface ไอคอนอยู่หน้า ปุ่มล้างและปุ่มอื่นอยู่ท้าย โฟกัสแล้วขอบเป็นสีเน้น |
| `TextField` | ป้ายชื่ออยู่เหนือช่องกรอก: ตั้งค่าเซิร์ฟเวอร์, playlist, admin |
| `Switch` | checkbox ของเบราว์เซอร์ที่มี `role="switch"` ขนาด 44×26 เปิดอยู่เป็นสีเน้น กดที่ข้อความได้ด้วย: ตั้งค่าเซิร์ฟเวอร์ (24/7, autoplay, ประกาศเพลง) และการแชร์เพลง (#195) |
| `Finder` | `SearchField` ที่เพิ่มเพลงเข้าคิวของเซิร์ฟเวอร์เดียว ผลที่เจอมาแทนที่สิ่งที่อยู่ข้างใต้ |
| แถบเลื่อน | range ของเบราว์เซอร์ ราง 4px แถบเติมสีเน้นผ่าน `--p` ปุ่มจับสีหมึก 16px พื้นที่กด 44px (เลื่อนเวลา, เสียง) ตัวที่เลื่อนไม่ได้ไม่มีปุ่มจับ |
| `.row` | แถวคั่นเส้นบาง สูง 64px: ปก, ชื่ออยู่เหนือรายละเอียดหนึ่งบรรทัด (`.tx`) แล้วเป็นปุ่ม เข้าฉากแบบ `row` (360 ms, จาก −6px) |
| `PickRow` | เพลงที่เพิ่มได้: เล่นถัดไป เป็นตัวหนังสือ กับ "+" ในวง (เป็นปุ่มเล่นถ้าไม่มีเพลงเล่น เป็นเครื่องหมายถูกถ้าอยู่ในคิวแล้ว) ถ้าเพลงนี้กำลังเล่นหรือรออยู่ในห้องนี้แล้ว บรรทัดรายละเอียดบอกอย่างนั้นแทนชื่อศิลปิน |
| `Often` | "ห้องนี้เล่นบ่อย" หรือ "เพลงที่คุณเล่นบ่อย": เพลงที่เล่นบ่อยที่สุดเป็น `PickRow` ไม่แสดงถ้าไม่มีเพลง |
| แถวในคิว | ที่จับ, ปก, ชื่อเพลง, "ศิลปิน, ขอโดย …", ความยาวตัว mono, X หนึ่งปุ่ม กดที่เพลงแล้วเล่นเลย |
| `RoomList` | เซิร์ฟเวอร์ของผู้ใช้ (`GuildIcon` 36px, ชื่อ, เพลงหรือ ว่าง, แท่งที่ขยับ): เมนูซ้าย, แผ่นเลื่อนบนมือถือ, หน้าแรก |
| `Sheet` | เลื่อนขึ้นจากขอบล่าง สูงไม่เกิน 88% ของจอ ม่านดำ 40% (ของมือถือ) |
| ผลที่ตรงที่สุด (ค้นหา) | ผลแรกเป็นการ์ด (#190) ในหน้าค้นหา ในแผ่นเพิ่มเพลงและโหมดค้นหานำบนมือถือ ส่วนคอลัมน์คิวกับจอแบ่งครึ่งมีแต่แถว รัศมี 28 พื้น surface เส้น 1px ปก 104px บนมือถือ และใหญ่ได้ถึง 208px บนจอกว้าง ตามด้วยปุ่ม ซึ่งบนมือถือสูงอย่างน้อย 52px: เล่นเลย แบบเติมหมึก, เพิ่มต่อคิว และ เล่นถัดไป เป็นตัวหนังสือ ถ้าไม่มีเพลงเล่นอยู่จะมีแค่เล่นเลย มีหนึ่งบรรทัดบอกชื่อเพลงที่เล่นเลยจะตัด (#191) ไม่มีป้ายแหล่งเพลง เปอร์เซ็นต์ หรือหัวใจ การ์ดของศิลปินหรืออัลบั้มกดได้ทั้งใบเพื่อเปิดหน้าของมัน เพลงนี้ไม่แสดงซ้ำในแถวด้านล่าง |
| `Cover` | ภาพของเพลง ใช้ปกจริงก่อน ถ้าไม่มีหรือโหลดไม่ขึ้นใช้ภาพแทนจากชุดภาพของหน้าเข้าสู่ระบบ เพลงเดิมได้ภาพเดิมเสมอ ถ้าไม่มีชุดภาพใช้ลายเส้นสีหมึก ไม่มีตัวอักษรและไม่มีสี ใช้แสดงผลอย่างเดียว ไม่บันทึกเป็นปกของเพลง |
| `Badge` | pill ตัว mono 0.6875rem สีสถานะได้จากขอบ 55 % / ตัวอักษร 80 % ชุดสถานะปิดตายไว้ที่ `live idle offline ok warn danger` |
| `Card` | r3, พื้น surface, เส้น 1px, ไม่มีเงา |
| `Dialog` | ใช้ `<dialog>` เข้าฉาก 200 ms y 8→0, scale .98→1 ม่านดำ 45 % |
| `Toast` | §7 pill เติมหมึก ตัวอักษรสี `--bg`, เงาแบบเมนู, `aria-live="polite"` อยู่ 3.2 วินาที หรือ 10 วินาทีเมื่อมีปุ่มขีดเส้นใต้สูง 44px หนึ่งปุ่ม (เลิกทำ, #191) และไม่หายไประหว่างที่ปุ่มถูกโฟกัสหรือชี้อยู่ บนจอกว้างห่างขอบล่าง 20px หรือ 116px เมื่อมีแถบเพลง ที่จอ ≤ 900px ห่างขอบบน 64px, 200px เมื่อเปิดคิว ห่างขอบล่าง 96px เมื่อคิวที่เปิดว่าง หรือ 132px ในโหมดค้นหานำ เพื่อไม่บังปุ่มควบคุมตรงนั้น ผลของการเพิ่มเพลงบอกด้วย toast เดียวใน app shell พร้อมลำดับของเพลงในคิว (`เพิ่มแล้ว อยู่ลำดับที่ 8`) และปุ่มเลิกทำ ทั้งคู่จึงยังอยู่เมื่อเปลี่ยนหน้า และบอกชื่อเซิร์ฟเวอร์เฉพาะตอนที่เซิร์ฟเวอร์บนจอไม่ใช่ที่เพลงเข้าไปแล้ว (#207) |
| `Chart` | แท่ง HTML/CSS เริ่มที่ศูนย์ เขียนค่ากำกับ มี `<table>` ซ่อนไว้ให้ screen reader |

component ที่รับมา (`bot-avatars` กับ `thinking-orbs` เป็นแพ็กเกจ npm ส่วนที่เหลือคัดลอกมาไว้ใน `apps/dashboard/src/components/vendor/` ทุกตัวคงไว้ตามที่ได้มา แต่ map สีเข้า token ของ Strata ผ่านตัวแปร CSS ของมันเอง):

| Component | ใช้ตรงไหนใน Narze |
|---|---|
| `BotAvatar` (`bot-avatars`) | ตัวตนของบอท (ไม่ใช่ของเซิร์ฟเวอร์) ทั้งเซิร์ฟเวอร์ที่ไม่มีเพลงเล่น, หน้าว่าง/หน้าพัง/หน้าออฟไลน์, หน้าเข้าสู่ระบบตอนไม่มีชุดภาพ และรายชื่อ node ในหน้า admin สถานะ: กำลังเล่น → `working`; หยุด/ว่าง/ค้างห้องแบบ 24/7 → `default`; ออฟไลน์/หลุด → `sleeping` แต่ละ guild แต่งตัว avatar ได้เอง (รูปทรง, หมวก, แว่น, หูฟัง, โบว์, สีเครื่องประดับ) ในหน้า Guild Settings |
| `GuildIcon` (ของแอป) | ตัวตนของเซิร์ฟเวอร์ในทุกรายการเซิร์ฟเวอร์ (เมนูซ้าย, แถบบน, หน้าแรก, หน้าต่างเลือกเซิร์ฟเวอร์, เซสชัน, admin) ใช้รูป Discord ของ guild เป็นสี่เหลี่ยมมุมโค้ง รัศมี ¼ ของขนาด ถ้าไม่มีรูปหรือ CDN โหลดไม่ขึ้น (#170) ใช้ตัวอักษรแรกสีขาวบนหนึ่งในแปดสีหม่น (≥ 4.5:1) เซิร์ฟเวอร์เดิมได้สีเดิมเสมอ |
| `ThinkingOrb` (`thinking-orbs`) | ใช้แทน spinner ทุกตัวตอนรอขั้นตอนที่ไปคุยกับข้างนอก `searching` (ค้นหา), `connecting` (เข้าห้องเสียง / แปลง URL), `weaving` (นำเข้า playlist), `listening` (กำลังฟังคำสั่งเสียง), `composing` (สร้างเพลงแนะนำ autoplay) ขนาด 20px ในบรรทัด และ 64px ใน sheet |
| `LatticeLoader` | งานที่จับเวลาและมีผลลัพธ์ เช่น นำเข้า playlist, กู้คิว, ต่อใหม่ แสดงเวลาที่ผ่านไปแล้วจบด้วยเครื่องหมายสำเร็จหรือพลาด |
| `SwipeRow` | แถวคิวบนจอสัมผัส ปัดซ้ายเพื่อลบ ส่วนคีย์บอร์ดใช้ปุ่ม X กับที่จับของแถว |
| `VoicePill` | สั่งงานด้วยเสียง ("เล่นเพลง …", "ข้าม", "หยุด", "เสียง 40") เป็นไมโครโฟนเปล่าอยู่ท้ายช่องที่ใช้เพิ่มเพลง |
| `SloshGauge` | มาตรวัด CPU / memory ในหน้า admin (ดูอย่างเดียว) |
| `Strands` | อยู่ใน sheet สั่งงานด้วยเสียงตอนกำลังฟัง เป็น canvas ตัวเดียวของหน้าเพลง |

## 6. งบเอฟเฟกต์

- **หนึ่งหน้าจอมี canvas ที่ขยับต่อเนื่องได้ไม่เกินหนึ่งตัว** หน้าเพลงไม่มีเลยจนกว่า sheet เสียงจะเริ่มฟัง เลื่อนพ้นจอแล้วทุกตัวหยุด (component ที่รับมาทุกตัวคอยดูการมองเห็นของตัวเองอยู่แล้ว)
- canvas โหลดฝั่ง client เท่านั้นผ่าน `next/dynamic({ ssr: false })` canvas ที่เป็น **WebGL** (Strands) ต้องรอตรวจว่ามี WebGL2 ก่อนด้วย และถ้าเจอ `?fx=0`, `prefers-reduced-motion`, `deviceMemory ≤ 2` หรือ Save-Data จะแสดงหน้าโดยไม่มี canvas พวกนี้ ส่วน `BotAvatar` กับ `ThinkingOrb` วาดบน canvas 2D ไม่ต้องตรวจ WebGL และรองรับการลดการเคลื่อนไหวในตัวเอง
- จำกัด DPR ไว้ที่ 2 สำหรับ orb/avatar และ 1.5 สำหรับ canvas เต็มจอ
- BotAvatar ขยับพร้อมกันได้ไม่เกิน 6 ตัว หน้ารายชื่อส่ง `seed` ให้กะพริบตาไม่พร้อมกัน ตัวที่พ้นจอหยุดเอง

## 7. สูตรการเคลื่อนไหว

เวลามีสามค่า คือ 160 ms (`--t1`), 320 (`--t2`) และ 420 (`--t-glide`) ใช้ `--ease` ถ้าแถวนั้นไม่ได้บอกเป็นอย่างอื่น มีบางจังหวะที่ใช้เวลาตามที่เขียนไว้ในแถวของมัน สิ่งที่ขยับได้มีแค่ `transform`, `scale`, `rotate`, `translate`, `opacity` และสี ส่วนเบลอในตารางเป็นของเดิม ไม่เพิ่มอีก ของที่เข้ามาจะค่อย ๆ ปรากฏหรือลอยขึ้น ของที่ออกไปหายทันที เว้นแต่แถวนั้นบอกไว้ ไม่มีอะไรเด้ง ไม่มีอะไรทำให้การกดต้องรอ และไม่มีอะไรเล่นซ้ำเพราะคนอื่นทำอะไร เมื่อผู้ใช้ตั้งลดการเคลื่อนไหวไว้ จะเห็นสภาพสุดท้ายทันที (toast แถวในคิว และแผ่นห้องเสียงยังจางเข้าออกสั้น ๆ) class ที่ใช้ร่วมกันอยู่ใน `ui.css` ส่วน script ขยับของผ่าน `lib/slide.ts`, `lib/use-fade.ts` และ `lib/use-glide.ts`, `slide.ts` ของหน้าเพลงบนมือถือเอง และ `motion/react` สำหรับ toast แถวในคิว และแผ่นห้องเสียงเท่านั้น ทั้งหมดเริ่มจากตำแหน่งที่อยู่บนจอตอนนั้น

| จังหวะ | สูตร |
|---|---|
| กด | วงกลม pill แท็บ: scale .96 ไอคอนที่ไม่มีอะไรล้อม: เฉพาะตัวไอคอน .88 ทั้งแถว: เติมพื้น `--press` ไม่ย่อ 160 ms ทั้งไปและกลับ |
| กดข้าม, เริ่มใหม่ | ไอคอนขยับด้วย: ไปทางขวา 3px, หมุน −40° 160 ms |
| ชี้เมาส์, ถูกเลือก | สี 160 ms |
| ปุ่มเดียวสองไอคอน (เล่นกับหยุด, วนซ้ำกับวนเพลงเดียว, บวกกับติ๊กถูก) | `IconPair`: opacity 0 → 1 และ scale .8 → 1 ในที่เดียวกัน อีกตัวทำกลับกัน 160 ms กดซ้ำกลางทางก็วกกลับจากตรงนั้น |
| หัวใจ, กระดิ่ง | สีข้างในค่อย ๆ เข้มหรือจาง 160 ms |
| จับแถบเลื่อนอยู่ | ปุ่มจับโตเป็น 1.25 ใน 160 ms |
| ปล่อยแถบเวลาเพลง | ไม่มีการเคลื่อนไหว แต่ค้างไว้: แถบกับเวลาอยู่ตรงที่ปล่อยจนกว่าเซิร์ฟเวอร์จะบอกว่าเพลงไปถึงแล้ว ถ้าถูกปฏิเสธ หรือไม่มีคำตอบใน 5 วินาที จะกลับไปที่เดิม เมื่อได้คำตอบแล้ว 1 วินาทีจะเดินต่อตามนาฬิกา |
| กล่องที่ถูกแสดง | `.enter`: opacity 160 ms ส่วน `.rise`: ลอยขึ้น 8px ด้วย 320 ms ใช้กับกล่องเดียว ไม่ใช้กับทีละแถว |
| ตัวหนังสือที่เปลี่ยนอยู่กับที่ | `useFade`: opacity 160 ms หนึ่งครั้งต่อการเปลี่ยนหนึ่งครั้ง ไม่เล่นตอนโหลดหน้า และไม่เล่นเมื่อกล่องแม่ที่ซ่อนอยู่กลับมาแสดง |
| รายการที่แถวเปลี่ยนตำแหน่ง | `useGlide`: แถวที่มองเห็นอยู่เลื่อนไปที่ของมันใน 320 ms แถวใหม่เข้ามาแบบ `row` ถ้าคนอ่านเลื่อนเลยหัวรายการไปแล้ว จะไม่มีอะไรขยับ: หน้าเลื่อนตามให้เท่ากันแทน (`usePageGlide`) ส่วนคิวมีของตัวเอง (ด้านล่าง) |
| กำลังรอเนื้อหา | shimmer: แถบสว่างเลื่อนผ่าน 1.4 วินาที ความเร็วคงที่ อยู่นิ่งเมื่อตั้งลดการเคลื่อนไหว |
| Toast | เข้า 240 ms จาก 8px ฝั่งขอบจอที่อยู่ใกล้, scale .98 → 1 ออก 160 ms ถอย 4px กลับไปทางขอบเดิม งานหนึ่งครั้งมี pill เดียว: ข้อความเปลี่ยนด้วย `useFade` (กำลังเพิ่ม → เพิ่มแล้ว → ผลของการเลิกทำ) เมื่อปุ่มควบคุมใกล้ ๆ ขยับ มันเลื่อนไปที่ใหม่ใน 320 ms |
| เปลี่ยนหน้า | `page`: 260 ms, เบลอ 6px → 0, scale .985 → 1 ที่ ≤ 900px ใช้ opacity แทนเบลอ และไม่ขยับเลยเมื่ออยู่ใต้หน้าเพลงที่กางอยู่ |
| แถบเพลงมาหรือไปพร้อมเพลง | ขึ้นจากขอบล่าง 320 ms กลับลงไป 160 ms |
| หน้าเพลงบนมือถือตอนเพลงแรกมา และหลังเพลงสุดท้าย | ลอยขึ้น 420 ms ออกทางด้านล่าง 320 ms ถ้าย่ออยู่ มีแค่แถบที่ออกไป |
| ย่อหรือกางหน้าเพลงบนมือถือ | เลื่อน 420 ms ด้วย `--ease` ระหว่างเต็มจอกับแถบเพลง ระหว่างปัดเลื่อนตามนิ้ว พอปล่อยใช้เวลาเท่าระยะที่เหลือ ไม่ต่ำกว่า 160 ms |
| เปิดหรือปิดแผ่นคิว | เลื่อน 420 ms ด้วย `--ease` ระหว่างปัดเลื่อนตามนิ้ว พอปล่อยใช้เวลาเท่าระยะที่เหลือ ไม่ต่ำกว่า 160 ms |
| เปลี่ยนเพลง: ตัวหนังสือ | ชื่อเพลง ศิลปิน และคนขอเปลี่ยนพร้อมกัน: opacity และชื่อตัวใหญ่เบลอ 6px → 0 ด้วย 280 ms |
| เปลี่ยนเพลง: ปก | crossfade 420 ms `--ease-soft` เมื่อภาพใหม่โหลดเสร็จแล้ว |
| เปลี่ยนเพลง: แสงนวล | 800 ms `--ease-soft` เที่ยวเดียว: สีเดิมอยู่จนกว่าจะรู้สีของภาพใหม่ สีที่ใช้คือสีที่บอกตัวตนของภาพได้มากที่สุด ดูจากความสด ความสว่าง และพื้นที่ของมัน ภาพที่ไม่มีสีใช้สีเทานิ่ง ๆ |
| เพิ่มเพลงเข้าคิว | `row`: 360 ms จาก −6px |
| สลับลำดับคิว | ย้ายตำแหน่ง 320 ms `--ease` |
| เพลงออกจากคิว | จางอยู่กับที่ 160 ms ระหว่างที่แถวข้างล่างเลื่อนขึ้นมาแทน 320 ms ถ้าเล่นทันที: ลอยขึ้น 12px และ scale .98 ไปพร้อมกับจาง 320 ms |
| ลากแถวในคิว | จางเหลือ .45 และตามเคอร์เซอร์โดยไม่มี easing พอปล่อยก็เลื่อนจากตรงนั้นไปที่ของมัน 320 ms |
| ซ่อนหรือเปิดคิวข้างหน้าเพลง | เพลงเลื่อนไปอยู่กลางที่ใหม่ 420 ms `--ease-soft` คิวเข้ามาจากขวา 24px ใน 320 ms และออกแบบตัดทันที เล่นเฉพาะกับคนที่กด |
| บัญชีและตั้งค่าในเมนูข้าง | เลื่อนเมื่อแถบเพลงมาหรือไป 320 ms |
| ว่าง ↔ มีเพลงเล่น | `phase`: 420 ms `--ease-soft`, เลื่อน 8px และเบลอ 4px ตัวหนังสือตามหลังปก 60 ms เล่นเฉพาะตอนที่เปิดหน้าอยู่ ไม่เล่นตอนโหลดหน้าหรือเปลี่ยนเซิร์ฟเวอร์ |
| สลับไฟสถานะ | `orb`: 450 ms, เบลอ 3px, scale .82 → 1 |
| ภาพในหน้าเข้าสู่ระบบ | `drift`: เลื่อนหนึ่งในสามของแถวใน 90 วินาที ความเร็วคงที่ วนไม่จบ แถวที่สองเลื่อนกลับทาง |

## 8. Checklist ความประณีต (ทุก PR ที่แตะ UI)

- [ ] วง `:focus-visible` สีเน้น 2px เว้นระยะ 3px ช่อง range ให้วงอยู่ที่ปุ่มจับ
- [ ] พื้นที่กด ≥ 44px (ตัวควบคุมเล็กใช้ `::after` ขยายออกด้วยค่าติดลบ)
- [ ] โฟกัสของคีย์บอร์ดไม่หาย สิ่งที่หายไปจากหน้าต้องส่งโฟกัสให้สิ่งที่มาแทน
- [ ] ใส่ `.num` ทุกระยะเวลา, ตัวนับ, เปอร์เซ็นต์ และใช้ mono กับ metadata
- [ ] เอฟเฟกต์ตอนชี้เมาส์ครอบด้วย `@media (hover: hover)`
- [ ] กล่องที่โหลดทีหลัง (ปก, avatar) จองขนาดไว้ก่อน ให้ CLS เป็น 0
- [ ] 320 / 390 / 1024 / 1440 / 1920px × สว่าง / มืด × th / en ต้องไม่มี scroll แนวนอน
- [ ] ลดการเคลื่อนไหว และปิด WebGL ต้องได้หน้าที่ครบทั้งคู่
- [ ] ข้อความภาษาไทยตรวจตามกฎ `kien-thai` ภาษาอังกฤษให้เรียบง่าย

## 9. เป้า performance (Narze เพิ่มเอง วัดจริง ห้ามเคลมลอย ๆ)

LCP < 2.5 s · INP < 200 ms · CLS < 0.05 · JS เริ่มต้นของหน้า player < 180 KB gz · 60 fps ตอนเปลี่ยนฉาก component WebGL ที่รับมาโหลดทีหลังเสมอ และไม่อยู่บนเส้นทางวาดหน้าแรก
<!-- lang:end -->

## Appendix — token source (shared, identifiers only)

<!-- Deliberately outside the lang markers: this block is code identifiers only, so it is shared by both mirrors rather than duplicated. -->

```css
:root {
  --bg: #f5f5f7; --surface: #ffffff; --ink: #131316; --accent: #0a62d6; --ok: #1a8a4a;
  --warn: #b26a00; --danger: #c4302b;
  --ink-2: color-mix(in srgb, var(--ink) 66%, var(--bg));
  --ink-3: color-mix(in srgb, var(--ink) 42%, var(--bg));
  --line: color-mix(in srgb, var(--ink) 12%, transparent);
  --fill: color-mix(in srgb, var(--ink) 6%, transparent);
  --ease: cubic-bezier(0.23, 1, 0.32, 1);
  --ease-soft: cubic-bezier(0.4, 0, 0.2, 1);
  --t1: 160ms; --t2: 320ms; --t-glide: 420ms; --stagger: 38ms;
  --r1: 8px; --r2: 12px; --r3: 16px; --r-window: 20px; --r-stage: 28px; --r-pill: 999px;
  --gutter: 24px; --nav-h: 0px; --side-w: 224px; --queue-w: minmax(300px, 360px); --max: 1360px;
  --menu-h: 0px; --bar-h: 111px; --dock-h: var(--menu-h); /* and their values at ≤ 900px: §3 */
  --shadow-menu: 0 18px 40px -16px rgb(0 0 0 / 0.3);
  --shadow-window: 0 50px 90px -50px rgb(0 0 0 / 0.45);
  --font-sans: "Inter Variable", "Anuphan Variable", -apple-system, "Segoe UI", system-ui, sans-serif;
  --font-mono: "JetBrains Mono Variable", ui-monospace, "Cascadia Mono", Consolas, monospace;
  color-scheme: light dark;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --bg: #0b0b0d; --surface: #151518; --ink: #f1f1f3; --accent: #5aa2ff; --ok: #4cc380;
    --warn: #f0a640; --danger: #ff6b62;
  }
}
:root[data-theme="dark"] {
  --bg: #0b0b0d; --surface: #151518; --ink: #f1f1f3; --accent: #5aa2ff; --ok: #4cc380;
  --warn: #f0a640; --danger: #ff6b62; color-scheme: dark;
}
@property --mood { syntax: "<color>"; inherits: true; initial-value: #8a8a96; }
```
