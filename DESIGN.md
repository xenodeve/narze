<!-- lang:en -->
# Design System — Narze v7

Narze v7 speaks the **Strata-xeno** design language (source: `D:\Github\Strata-xeno-System-Design`, condensed in `docs/research/strata-xeno-brief.md`). This file is the *how*; `PRODUCT.md` is the *why*. Where v6's "Live Desk" system (cyan accent, no mono) disagrees with Strata-xeno, **Strata-xeno wins** — developer decision, 2026-11-08.

## 1. North star

**"A quiet instrument that comes alive."** The dashboard is a Swiss-editorial control surface: ink on paper, hairlines instead of boxes, one blue signal. Life comes from two places only — the music itself (artwork, live progress, the Aurora mood glow) and the **bot avatar**, a small plush character that reacts to what the player is doing. Everything else stays still until the user or the player changes something. One exception: the two rows of pictures on the sign-in page, before there is any music to show (§4).

## 2. Rules

1. **One ink, many opacities.** Five base colours flip with the theme (`--bg --surface --ink --accent --ok`, plus Narze's `--warn --danger`). Secondary text, tertiary text, hairlines and fills are ink mixed at 66 / 42 / 12 / 6 %.
2. **Accent is a signal.** Blue marks focus, links, slider/progress fill, an active switch, and live state. Primary buttons are **ink-filled**, not blue. Accent never fills a section.
3. **Pills and hairlines.** Controls are 999px pills with a 1px `--line` border. Selected = ink fill with `--bg` text. Lists are hairline-ruled rows, not cards. Cards have no shadow; only floating layers (menu, dialog, framed window) cast one, and it sits *below* the object.
4. **Swiss type.** Inter Variable 600 with negative tracking for headings; JetBrains Mono 0.75rem for labels, timestamps, ids and counts; Anuphan for Thai with zero tracking and taller leading. Every figure is `.num` (tabular, no wrap).
5. **One motion language.** `--ease` = `cubic-bezier(0.23, 1, 0.32, 1)`; durations 160 / 320 / 600 ms; stagger 38 ms; height glide 420 ms on `--ease-soft`. Our own code uses bezier curves only (the sign-in pictures, which never stop, are linear); overshoot uses `--ease-digit`. The vendored interaction components (`components/vendor/*`) keep their tuned springs.
6. **Content first.** Hidden start states exist only under `html.js`; reduced motion shows final states; the dashboard reads correctly with WebGL off and with the API down (it says so, plainly).
7. **Music is the hero; the avatar is the guide.** Artwork gets the biggest box on the page and nothing tinted next to it. The avatar appears where a person would otherwise face an empty, waiting, or failed screen; on the sign-in page only when there are no pictures.
8. **Permission shapes the interface.** Controls a user cannot use are not rendered greyed out; the space says why and what would grant control ("Join #Lounge to control playback").
9. **Every number carries its conditions.** Stats say the window ("last 7 days"), charts start at zero and state which direction is better.
10. **Never forbidden-by-default:** scroll hijacking, autoplaying sound, page-load entrance choreography on app routes, glass on anything but sticky chrome, gradient text, accent stripes wider than 1px.

## 3. Tokens

The full `:root` block is in the appendix and lives in code at `apps/dashboard/src/styles/tokens.css`. Summary:

| Group | Values |
|---|---|
| Light | bg `#f5f5f7` · surface `#ffffff` · ink `#131316` · accent `#0a62d6` · ok `#1a8a4a` · warn `#b26a00` · danger `#c4302b` |
| Dark | bg `#0b0b0d` · surface `#151518` · ink `#f1f1f3` · accent `#5aa2ff` · ok `#4cc380` · warn `#f0a640` · danger `#ff6b62` |
| Radius | r1 8 · r2 12 · r3 16 · window 20 · stage 28 · pill 999 |
| Motion | t1 160 · t2 320 · t3 600 · glide 420 · stagger 38 (ms) |
| Layout | gutter `clamp(16px,3vw,32px)` · nav 60px · sidebar 240px · Queue column `--queue-w` `clamp(320px,28vw,380px)` · max 1320px · bottom menu `--menu-h` 56px + safe area at ≤ 900px, else 0 · playing bar `--bar-h` 88px, 64px at ≤ 900px · `--dock-h` = everything docked to the bottom edge now |
| Breakpoints | 520 · 700 · 900 · 1020 |

`--warn` and `--danger` are Narze additions; their text contrast must be measured ≥ 4.5:1 before use as text.

**Styling technology:** plain CSS — global `tokens.css` + CSS Modules per component. No Tailwind (Strata-xeno ships none, and every vendored component is plain CSS).

**Islands:** derived tokens (`--ink-2 --ink-3 --line --fill`) are computed on `:root` and do not re-derive when a descendant redefines `--ink`. Any always-dark surface must re-declare them as literals (see `.deep` in `tokens.css`).

Theme: system / light / dark, stored under `narze.theme`, applied by a pre-paint script. **`--mood`** is a registered `<color>` property set from the picture the current track shows (its artwork, or its stand-in); it is used only inside the Aurora glow and the avatar's `color`, transitioned over 800 ms.

## 4. Layout

- **App shell:** 60px sticky glass top bar (brand, current server, voice-command pill, account) + 240px sticky left menu + content. The account pill opens Settings.
- **Current server (#186):** its icon and name in a pill in the top bar, on every page, because every page acts on it. A press opens the server picker, which changes it without leaving the page; a server's own page follows to the new server. The name ends in an ellipsis and gives way first; at ≤ 520px it takes the brand's place. With no current server the pill is absent, and the first song added asks for one, once. On the page of a server an Admin is not in, its icon and name stand there instead, with nothing to press.
- **Main pages (#185):** four, always one tap or click away: Home (`/`, หน้าแรก on a phone; on a wide screen the left menu has เพลง in its place, and `/` leads on to the current server), Search (`/search`), Liked (`/library`: liked songs, then playlists), History (`/sessions`). Settings (`/settings`) holds the account and sign-out, whether others see which songs I played (#195), the song page's layout on a wide screen (#199), each server's settings, and the Admin entry for Admins.
  - **Left menu** (> 900px): icon and label rows, then the servers (`BranchedMenu`), Settings at the foot, a 1px line on its right. Only the servers scroll; on a screen too short for that (≤ 520px high) the whole menu does. The เพลง row goes to the current server's player, and the server list marks that server on every page.
  - **Bottom menu** (≤ 900px): the four pages, on solid `--bg` so its small labels stay readable over artwork, fixed to the bottom edge with a 1px line on top. Settings is reached from the account pill. Anything else that docks there, and the end of every page, clears it with `--dock-h`.
- **Playing bar (#187):** the song playing in the current server, on every page but that server's own, fixed to the bottom edge (on the bottom menu at ≤ 900px), solid `--bg` with a 1px line on top. Absent when nothing plays. Wide: cover, title and artist · pause and skip over the seek bar · volume. ≤ 900px: cover, title and artist · pause and skip, with progress as a 2px line on its top edge. A press on the song opens its page, or at ≤ 900px unfolds the phone player over the page. Without Control Permission the reason takes the artist's place and there are no controls; a refused command says why there too, for 5 s. It says nothing about the Bot being offline.
- **Queue column (#187):** Queue / Search tabs at the right of every page above 900px, sticky, scrolling on its own; the Search page has the Queue only. The song page has a button that hides and shows it, always there, with or without a song; the choice is kept in this browser and changes no other page (#189). At ≤ 900px it is a sheet in the phone player, and under the idle stage on the server's page. The bar and the column are in the app shell, outside the page motion, so they stay as they are while pages change. Between 901 and 1120px lists use their phone layout, since the column takes their room.
  - **Current page:** ink and weight 600, with a `--fill` row behind it in the left menu; never the accent. `aria-current` says it: `page` on the page itself, `true` on a page under it (a server under Home, a session under History).
  - Every menu target is at least 44px.
- **Empty Queue (#195, #196):** in the column and in the phone's Queue sheet, never the words for "next" or "empty". The Queue's heading becomes an invitation (`เปิดเพลงแรกกัน`, or `เพลงต่อไปเอาอะไรดี` while a song plays), with one line that says what to do and what the Bot does when the song ends. Under it, the song each person in the voice channel plays most here (one row for people who share it), then the last three songs played, with who picked each and how long ago. A song is there once, and not while it plays. Each row ends with a 44px round button: play when nothing plays, else "+". Without Control Permission the heading is `ยังไม่มีเพลงต่อไป`, the line says which voice channel to join, and the rows show their length instead. A list with no songs is absent; one that failed says so with a retry button and leaves the other. Focus goes to the heading when its row leaves.
- **History (#197):** a switch at the top, "ห้องนี้" (the current server's timeline) or "ที่ฉันฟัง" (the Listening Sessions I took part in, `/sessions?view=mine`), kept in the URL.
  - **Timeline:** newest first, under day headings in the browser's time zone, today and yesterday by name. A row is the start time in mono, the cover with a 2px line running from cover to cover, title, artist and who asked for it (left out when that person turned sharing off), and the round "+". Played songs are `--ink-2` with a muted cover. Older songs load before the end is reached; a button there does the same, and tries again after a failure.
  - **"ตอนนี้" card**, above 900px only: the song playing now, 460px wide at most, with its cover (16:9) and heart, in place of its row. It has no controls, since the playing bar has them, and is absent when nothing plays. Upcoming songs are not listed: the Queue is beside the page.
  - With no current server it says so and offers the server picker.
- **Sign-in page (#192):** what a signed-out visitor sees at every address, which stays as it was, so signing in from a server's link lands on that server. The top bar holds only the brand.
  - **Landing (#193):** signing in from `/` opens the server where the user is in a voice channel, else the current one (the last used), on any screen; with neither, Home shows the server list. A `Toast` on the page that opened says why in one sentence. Once per sign-in: a reload, a later visit to `/`, or another tab does not move the user.
  - Two rows of eight square pictures, edge to edge, drift slowly in opposite directions. Below them: one heading, one line, one large Discord button, and what Narze receives from the Discord account. Above 900px the words sit on the left and the button on the right.
  - **Three states:** ready; waiting for Discord, with a cancel button; failed, with a retry button. The state and its button take the same place, and keyboard focus follows them.
  - **No gap:** each row holds its pictures three times and moves by one third, so a tile is never narrower than 6.25vw. The tiles otherwise take the height the words leave, 96px at least.
  - A 44px button on the pictures stops them, pointing at them pauses them, and under reduced motion they are still and the button is gone.
  - **The pictures are not in this repo**, which is public: they are other artists' work, used on a private network only. `art-01.jpg` to `art-16.jpg` are copied into `apps/dashboard/public/art/` (ignored by git) before the build; the crop of each is in `apps/dashboard/src/lib/art.ts`. A build without all sixteen shows the Bot Avatar here and the plain pattern on covers, and asks for no picture.
- **Bot status:** a card on Home, and above the song on a wide screen since Home leads on to it (#199), only when something is wrong (Bot offline, or no connection after 5 s). A healthy Bot takes no space.
- **Guild player page:** the Now Playing stage (radius 28, Aurora behind), with the app shell's Queue column beside it. While a song plays the whole stage fits one screen: top row (Bot Avatar, status, hide-Queue button, server settings), artwork, title with the bell and the heart beside it, seek bar, then shuffle · restart · pause · skip · loop, volume, and the field that adds a song. The artwork gives way first (at most 480px, a square). Playback controls never sit inside a scroll container.
- **Song page layouts (#199):** above 900px Settings chooses one of three, kept in this browser (`narze.songLayout`); a phone always has its own player. Only the chosen one's code is loaded.
  - **Sliding sheet** (default): the stage with the Queue column beside it, as above.
  - **Split screen:** the stage, the Queue and adding songs, three columns as tall as the stage with 1px lines between them, each scrolling on its own. The app shell's Queue column, the hide-Queue button and the stage's add field are not there as well.
  - **All rooms** (`/rooms`, where the เพลง row then goes): every server of the user's with a current song, paused included, each a card with its icon and name, cover, title, songs waiting, pause and skip, and a 2px progress line at its bottom edge; idle servers are rows below. It needs no current server, never shows a server the user is not in (an Admin's too), and has no playing bar. Without Control Permission the reason is there instead of the buttons. A press on a card opens that server's page: the list, then its song with the Queue under it.
  - Up to 1180px the left menu is icons only (72px) in these two layouts, and the top bar changes the server.
- **Phone player (#188):** at ≤ 900px the same stage without its card, avatar and add field, filling the screen under the top bar, which stays in use for the server, Voice Command and the account. Its top row has the fold button at one end and the two mode buttons (below) at the other; the edge of the Queue sheet is under it.
  - It is open on the server's own page, where folding it leads to Home, and opens over any other page from the playing bar; there Back folds it.
  - Folding: swipe down, the fold button or Escape. Unfolding: swipe up on the bar, or press the song. A swipe takes more than 90px, or a quick flick, and follows the finger. One that starts on the seek bar or the volume belongs to that control, and changes it only if it sets off sideways.
  - **Queue sheet (#189):** on `--surface`. Down, 72px of it shows under the song: a handle, the next song, how many wait, and add-song. A press on it or a swipe up, from there or from the song, pulls it over the player; its handle, a swipe down on anything but the list, or Escape puts it away. Up, it has the song in one line with pause and skip, the list, and at the bottom edge loop, shuffle, volume (in a dialog) and add-song. Only the list scrolls. A drag in the list never moves a sheet: up and down scrolls, a row's handle reorders, sideways removes. Held sideways there is no edge; a Queue button in the top row opens it. Without Control Permission it opens to look at, with the reason instead of the buttons.
  - What it covers does not scroll and takes no focus, the player under its Queue included. Held sideways, the artwork moves beside the controls; on a screen too short for all of it the requester goes first.
  - **Modes (#198):** the top row has a remote button, on or off, and one that opens the list of modes. The choice is kept in this browser. Every mode folds, goes back and answers a swipe as above, with the same commands and the same reasons, and keeps pause and skip on screen; only its own code is loaded.
    - *Sheet* is the default described above.
    - *Remote:* pause, skip, quieter and louder as keys of at least 88px both ways. The Queue sheet is the same.
    - *Split screen:* the song and its controls above, the Queue and Search tabs below. Held sideways they are side by side.
    - *Timeline:* the songs played before, now, and the Queue, each with the time it starts; `–` when nobody can say (one song repeats, or a length is not known). While it is paused every waiting song says พักอยู่ instead, and the end of the line `–`. Up and remove are on each waiting song. The keys stay at the bottom; the seek bar and the volume are part of "now" and scroll with it, the one exception to the rule above.
    - *Search first:* the field at the bottom edge, what it finds above it, the song in one line on top. It rises over the phone's keyboard. A button in the top row opens the Queue sheet.
    - In split screen and timeline the Queue is on screen, so there is no Queue sheet and a swipe up does nothing. A part that scrolls keeps every up and down drag that starts in it, over a slider too.
- Grids always use `minmax(0, …)` tracks; children get `min-width: 0`. Overflow next to sticky elements is `clip`, never `hidden`.

## 5. Component map

House components (built here, Strata-styled):

| Component | Treatment |
|---|---|
| `Button` | pill, 44px (ghost 40, large 56, icon 36 circle); primary = ink fill; press `translateY(1px)` |
| `Pill` | one implementation for tabs, chips, segmented, filters; sizes sm/md; selected via `aria-selected`/`aria-pressed` → ink fill |
| `Field` | 48px pill input, surface bg, hover `--ink-3` border |
| `Slider` | native range, 4px track, accent fill via `--p`, 24px knob (seek, volume) |
| `Row` | hairline-ruled list row; queue, history, search results; enter = `row` (360 ms, −6px). A song found in the Catalog ends with a labelled "เล่นถัดไป" and a round "+" that adds it to the queue (#190) |
| Best match (search) | the first result as a large card (#190): radius 28, surface, 1px line, cover 104px on a phone and up to 208px where there is room, then labelled 48px buttons (play now in ink, add to queue, play next) and a line that names the song play now would cut (#191); an artist or album links to its page. The song is not repeated in the rows below. The width of the search area decides the layout, not the screen |
| `Cover` | a song's picture: its artwork; else, or when that fails to load, a stand-in from the sign-in pictures, always the same one for the same song; else ink stripes, with no letter and no hue. Only drawn, never saved as the song's artwork |
| `Badge` | mono 0.6875rem pill; status tint via 55 % border / 80 % text; closed set: `live idle offline ok warn danger` |
| `Card` | r3, surface, 1px line, no shadow |
| `Dialog` / `Sheet` | `<dialog>`; enter 200 ms y 8→0, scale .98→1; veil black 45 %; sheet from right 300 ms, `min(92vw, 380px)` |
| `Toast` | 240 ms y 8, scale .98; surface, r2, menu shadow, `aria-live="polite"`; 3.2 s, or 10 s with its one 44px underlined button (undo, #191), and it stays while that button is focused or under the pointer. Above the bottom edge and what is docked there; the landing message (#193), and any on the song page or over the phone's player, is under the top bar, clear of the controls there. How adding a song went is said by one toast in the app shell, so it and its undo stay when the page changes; a search inside a panel or sheet says it in place instead |
| `Chart` | HTML/CSS bars, zero-based, written values, hidden `<table>` |

Supplied components — `bot-avatars` and `thinking-orbs` are npm packages; the rest are vendored into `apps/dashboard/src/components/vendor/`. All are kept as supplied and re-tokenised to Strata colours through their CSS variables:

| Component | Where it lives in Narze |
|---|---|
| `BotAvatar` (`bot-avatars`) | Bot identity (never a server's): now-playing corner, empty/error/offline screens, the sign-in page when it has no pictures, admin node roster. State map: playing → `working`; paused/idle/24-7 hold → `default`; offline/disconnected → `sleeping`. Each guild can dress its avatar (type, hat, glasses, headphones, bow tie, accessory colour) in Guild Settings. |
| `GuildIcon` (app) | A server's identity in every list of servers (sidebar, top bar, home list, server picker, sessions, admin): the guild's Discord icon as a rounded square, radius ¼ of its size; its first letter when it has no icon or the CDN fails (#170). |
| `ThinkingOrb` (`thinking-orbs`) | Replaces every spinner for an in-flight AI-ish/remote step: `searching` (search), `connecting` (joining voice / resolving a URL), `weaving` (importing a playlist), `listening` (voice command capture), `composing` (building autoplay suggestions). 20px inline, 64px in sheets. |
| `LatticeLoader` | Timed operations with an outcome: playlist import, queue restore, reconnect — shows elapsed time then done/error mark. |
| `BranchedMenu` | The servers in the left menu (#185); the main pages around it are plain rows. |
| `BellToggle` | "Notify me" for now-playing announcements per guild (browser notifications). They come on any page while that guild is the current one (#187). |
| `PulseHeart` | Like a track (feeds the Liked playlist); count shows server-wide likes. |
| `SquishSwitch` | Guild setting toggles (24/7, autoplay, announce) and song sharing in Settings (#195), sized 38×22 to match Strata. Its words are part of the target. |
| `SwipeRow` | Queue rows on touch: swipe left → Remove (commit) / Play next. Keyboard path stays (row menu). |
| `VoicePill` | Voice commands in the top bar ("เล่นเพลง …", "ข้าม", "หยุด", "เสียง 40"). |
| `SloshGauge` | Expanded-player volume (interactive) and admin CPU / memory meters (read-only). |
| `Aurora` | The one ambient canvas on the player page, coloured from `--mood`. |
| `Strands` | Inside the voice-command sheet while listening (Aurora pauses). |
| `HalftoneReveal` | Artist and album headers (hover to reveal the photo). |

## 6. Effects budget

- **At most one continuously animating canvas per view.** Opening the voice sheet pauses Aurora; leaving the viewport pauses everything (all vendored canvases already observe visibility).
- Canvases mount client-only via `next/dynamic({ ssr: false })`. **WebGL** canvases (Aurora, Strands, HalftoneReveal) also wait for a WebGL2 probe, and `?fx=0`, `prefers-reduced-motion`, `deviceMemory ≤ 2` and Save-Data render the static fallback (a flat `--mood` wash). `BotAvatar` and `ThinkingOrb` draw on a 2D canvas, need no probe, and honour reduced motion themselves.
- DPR capped at 2 for orbs/avatars and 1.5 for full-bleed canvases.
- BotAvatar instances: at most 6 animating at once; roster views pass `seed` so blinks never sync, and off-screen ones pause themselves.

## 7. Motion recipes

| Moment | Recipe |
|---|---|
| Route change | `page`: 260 ms, blur 6px → 0, scale .985 → 1 |
| Phone player folds or unfolds | slides 420 ms `--ease` between the screen and the playing bar; follows the finger during a swipe |
| Queue sheet opens or closes | slides 420 ms `--ease`; follows the finger during a swipe |
| Track title changes | `swap`: 280 ms, blur sharpen |
| Artwork changes | crossfade 420 ms |
| Track added to queue | `row`: 360 ms from −6px |
| Queue reorder | layout move 320 ms `--ease` |
| Counter changes (queue length, listeners) | digits pop 320 ms on `--ease-digit`, 38 ms apart |
| Collapse / expand | `grid-template-rows 0fr → 1fr`, 420 ms `--ease-soft` |
| Status indicator swap | `orb`: 450 ms, blur 3px, scale .82 → 1 |
| Sign-in pictures | `drift`: one third of the row in 90 s, linear, without end; the second row in reverse |

## 8. Craft checklist (per PR touching UI)

- [ ] `:focus-visible` ring 2px accent, offset 3px; range inputs ring the thumb.
- [ ] Hit targets ≥ 44px (negative-inset `::after` on small controls).
- [ ] Keyboard focus is never lost: what leaves the page hands it to what took its place.
- [ ] `.num` on every duration, count, percentage; mono for metadata.
- [ ] Hover effects guarded by `@media (hover: hover)`.
- [ ] Late-loading boxes (artwork, avatars) reserve size — CLS 0.
- [ ] 320 / 390 / 1024 / 1440px × light / dark × th / en: no horizontal overflow.
- [ ] Reduced motion and WebGL-off both render a complete page.
- [ ] Thai copy reviewed with the `kien-thai` rules; English copy plain.

## 9. Performance targets (Narze additions — measure, don't claim)

LCP < 2.5 s · INP < 200 ms · CLS < 0.05 · player route initial JS < 180 KB gz · 60 fps on transitions. Vendored WebGL components load lazily and never on the critical path.
<!-- lang:end -->

<!-- lang:th -->
# Design System — Narze v7

Narze v7 ใช้ภาษาดีไซน์แบบ **Strata-xeno** (ต้นทางอยู่ที่ `D:\Github\Strata-xeno-System-Design` สรุปไว้ใน `docs/research/strata-xeno-brief.md`) ไฟล์นี้ตอบว่า *ทำยังไง* ส่วน `PRODUCT.md` ตอบว่า *ทำไปทำไม* ตรงไหนที่ระบบ "Live Desk" ของ v6 (สีเน้น cyan, ไม่ใช้ mono) ขัดกับ Strata-xeno ให้ **ยึด Strata-xeno** ตามที่ developer ตัดสินใจเมื่อ 2026-11-08

## 1. ทิศหลัก

**"เครื่องดนตรีเงียบ ๆ ที่มีชีวิตขึ้นมาเมื่อเล่น"** dashboard คือแผงควบคุมแนว Swiss-editorial หมึกบนกระดาษ ใช้เส้นบางแทนกล่อง มีสีน้ำเงินเป็นสัญญาณอยู่สีเดียว ความมีชีวิตมาจากสองที่เท่านั้น คือตัวเพลงเอง (ปกอัลบั้ม, progress ที่วิ่งจริง, แสง Aurora ตามอารมณ์เพลง) กับ **bot avatar** ตัวละครขนนุ่มตัวเล็กที่ตอบสนองตามสิ่งที่ player กำลังทำ ที่เหลือทั้งหมดอยู่นิ่ง จนกว่าผู้ใช้หรือ player จะเปลี่ยนอะไรบางอย่าง ยกเว้นอย่างเดียวคือภาพสองแถวในหน้าเข้าสู่ระบบ ซึ่งตอนนั้นยังไม่มีเพลงให้แสดง (§4)

## 2. กติกา

1. **หมึกเดียว หลายความเข้ม** สีฐานห้าสีสลับตามธีม (`--bg --surface --ink --accent --ok` บวก `--warn --danger` ที่ Narze เพิ่ม) ส่วนตัวอักษรรอง, ตัวอักษรระดับสาม, เส้นบาง และพื้นจาง ได้จากการผสมหมึกที่ 66 / 42 / 12 / 6 %
2. **สีเน้นคือสัญญาณ** น้ำเงินใช้กับ focus, ลิงก์, แถบเติมของ slider/progress, switch ที่เปิดอยู่ และสถานะ live ปุ่มหลัก **เติมสีหมึก** ไม่ใช่น้ำเงิน และห้ามใช้สีเน้นเป็นพื้นทั้ง section
3. **pill กับเส้นบาง** ตัวควบคุมเป็น pill รัศมี 999px ขอบ 1px สี `--line` สถานะที่ถูกเลือกคือเติมหมึกแล้วตัวอักษรเป็นสี `--bg` รายการใช้แถวคั่นเส้นบาง ไม่ใช่การ์ด การ์ดไม่มีเงา มีแต่ชั้นที่ลอยอยู่ (เมนู, dialog, หน้าต่างแอป) ที่มีเงา และเงาอยู่ *ใต้* วัตถุ
4. **ตัวอักษรแบบ Swiss** หัวเรื่องใช้ Inter Variable น้ำหนัก 600 ระยะตัวอักษรติดลบ ใช้ JetBrains Mono 0.75rem กับ label, เวลา, id และตัวนับ ภาษาไทยใช้ Anuphan ระยะตัวอักษรเป็นศูนย์และบรรทัดสูงขึ้น ตัวเลขทุกตัวใส่ `.num` (ความกว้างเท่ากัน, ไม่ตัดบรรทัด)
5. **ภาษาการเคลื่อนไหวเดียว** `--ease` = `cubic-bezier(0.23, 1, 0.32, 1)` ระยะเวลา 160 / 320 / 600 ms ห่างกันทีละ 38 ms การยืดความสูงใช้ 420 ms บน `--ease-soft` โค้ดที่เราเขียนเองใช้ bezier อย่างเดียว (ยกเว้นภาพในหน้าเข้าสู่ระบบที่เลื่อนไม่หยุด ใช้ความเร็วคงที่) ถ้าอยากให้เด้งเกินใช้ `--ease-digit` ส่วน component ที่รับมา (`components/vendor/*`) คงค่า spring เดิมที่จูนไว้แล้ว
6. **เนื้อหามาก่อน** สถานะซ่อนก่อนเข้าฉากมีได้เฉพาะใต้ `html.js` ถ้าเปิดลดการเคลื่อนไหวก็แสดงสถานะสุดท้ายเลย ปิด WebGL หรือ API ล่ม dashboard ก็ยังอ่านได้ถูกต้อง และบอกตรง ๆ ว่าเกิดอะไรขึ้น
7. **เพลงคือพระเอก avatar คือคนนำทาง** ปกอัลบั้มได้กล่องใหญ่ที่สุดในหน้า และห้ามมีอะไรติดสีวางข้าง ๆ avatar โผล่ในจุดที่ปกติผู้ใช้จะเจอหน้าจอว่าง, หน้ารอ หรือหน้าที่พัง ส่วนหน้าเข้าสู่ระบบใช้ avatar เฉพาะตอนไม่มีชุดภาพ
8. **สิทธิ์เป็นตัวกำหนดหน้าตา** ปุ่มที่ผู้ใช้กดไม่ได้จะไม่ถูกแสดงเป็นสีเทา ตรงนั้นจะบอกแทนว่าทำไม และต้องทำอะไรถึงจะได้สิทธิ์ ("เข้าห้อง #Lounge เพื่อควบคุมเพลง")
9. **ตัวเลขทุกตัวต้องบอกเงื่อนไข** สถิติบอกช่วงเวลา ("7 วันล่าสุด") กราฟเริ่มที่ศูนย์ และบอกว่าทิศไหนดีกว่า
10. **ห้ามเด็ดขาด** ยึดการ scroll, เสียงที่เล่นเอง, ท่าเปิดตัวตอนโหลดหน้าในหน้าแอป, glass บนอะไรก็ตามที่ไม่ใช่แถบ sticky, ตัวอักษรไล่สี และแถบสีเน้นที่กว้างเกิน 1px

## 3. Token

บล็อก `:root` เต็มอยู่ในภาคผนวก และอยู่ในโค้ดที่ `apps/dashboard/src/styles/tokens.css` สรุป:

| กลุ่ม | ค่า |
|---|---|
| สว่าง | bg `#f5f5f7` · surface `#ffffff` · ink `#131316` · accent `#0a62d6` · ok `#1a8a4a` · warn `#b26a00` · danger `#c4302b` |
| มืด | bg `#0b0b0d` · surface `#151518` · ink `#f1f1f3` · accent `#5aa2ff` · ok `#4cc380` · warn `#f0a640` · danger `#ff6b62` |
| รัศมี | r1 8 · r2 12 · r3 16 · window 20 · stage 28 · pill 999 |
| การเคลื่อนไหว | t1 160 · t2 320 · t3 600 · glide 420 · stagger 38 (ms) |
| เลย์เอาต์ | gutter `clamp(16px,3vw,32px)` · nav 60px · sidebar 240px · คอลัมน์คิว `--queue-w` `clamp(320px,28vw,380px)` · max 1320px · เมนูล่าง `--menu-h` 56px + safe area เมื่อจอ ≤ 900px นอกนั้นเป็น 0 · แถบเพลง `--bar-h` 88px หรือ 64px เมื่อจอ ≤ 900px · `--dock-h` = ทุกอย่างที่เกาะขอบล่างอยู่ตอนนั้น |
| จุดเปลี่ยนจอ | 520 · 700 · 900 · 1020 |

`--warn` กับ `--danger` เป็นของที่ Narze เพิ่มเอง ก่อนเอาไปใช้เป็นสีตัวอักษรต้องวัด contrast ให้ได้ ≥ 4.5:1 ก่อน

**เทคโนโลยีที่ใช้จัดสไตล์:** CSS ธรรมดา มี `tokens.css` กลางหนึ่งไฟล์ และ CSS Modules แยกตาม component ไม่ใช้ Tailwind (Strata-xeno ไม่มี และ component ที่รับมาทุกตัวก็เป็น CSS ธรรมดา)

**เกาะสีมืด:** token ที่คำนวณจากหมึก (`--ink-2 --ink-3 --line --fill`) ถูกคำนวณที่ `:root` ครั้งเดียว ลูกที่ประกาศ `--ink` ใหม่จะไม่ได้ค่าใหม่ตาม พื้นผิวไหนที่มืดตลอดต้องประกาศค่าพวกนี้ใหม่เป็นค่าตายตัว (ดู `.deep` ใน `tokens.css`)

ธีมมีสามแบบ คือตามระบบ / สว่าง / มืด เก็บไว้ใต้คีย์ `narze.theme` แล้วมีสคริปต์รันก่อนวาดหน้าจอเป็นตัวตั้งค่า **`--mood`** เป็น property ชนิด `<color>` ที่ลงทะเบียนไว้ ค่ามาจากภาพที่เพลงที่เล่นอยู่แสดง (ปกจริง หรือภาพแทน) ใช้ได้แค่ในแสง Aurora กับ `color` ของ avatar และเปลี่ยนค่าแบบค่อย ๆ ไล่ใน 800 ms

## 4. เลย์เอาต์

- **โครงแอป:** แถบบนแบบ glass สูง 60px ติดขอบบน (ชื่อแบรนด์, เซิร์ฟเวอร์ปัจจุบัน, pill สั่งงานด้วยเสียง, บัญชี) + เมนูซ้ายกว้าง 240px ติดขอบ + พื้นที่เนื้อหา กด pill บัญชีแล้วไปหน้าตั้งค่า
- **เซิร์ฟเวอร์ปัจจุบัน (#186):** ไอคอนกับชื่ออยู่ใน pill บนแถบบนของทุกหน้า เพราะทุกหน้าสั่งงานเซิร์ฟเวอร์นี้ กดแล้วเปิดหน้าต่างเลือกเซิร์ฟเวอร์ เปลี่ยนได้โดยไม่ต้องออกจากหน้าเดิม ยกเว้นหน้าของเซิร์ฟเวอร์เองที่จะย้ายไปเซิร์ฟเวอร์ใหม่ด้วย ชื่อยาวตัดด้วยจุดไข่ปลาและยอมหดก่อนส่วนอื่น ที่ความกว้างไม่เกิน 520px จะแสดงแทนชื่อแบรนด์ ถ้ายังไม่มีเซิร์ฟเวอร์ปัจจุบันจะไม่มี pill นี้ และจะถามให้เลือกครั้งเดียวตอนเพิ่มเพลงแรก เมื่อ Admin เปิดหน้าของเซิร์ฟเวอร์ที่ตัวเองไม่ได้อยู่ ตรงนี้แสดงไอคอนกับชื่อของเซิร์ฟเวอร์นั้นแทน กดไม่ได้
- **หน้าหลัก (#185):** มีสี่หน้า แตะหรือคลิกครั้งเดียวถึงเสมอ คือ Home (`/` บนมือถือเขียนว่า หน้าแรก ส่วนจอกว้าง เมนูซ้ายมี เพลง แทน และ `/` จะพาไปเซิร์ฟเวอร์ปัจจุบัน), ค้นหา (`/search`), ที่ถูกใจ (`/library` มีเพลงที่ถูกใจก่อน แล้วตามด้วย playlist), ประวัติ (`/sessions`) ส่วนหน้าตั้งค่า (`/settings`) รวมบัญชีกับปุ่มออกจากระบบ, ให้คนอื่นเห็นเพลงที่ฉันเปิดหรือไม่ (#195), เลย์เอาต์หน้าเพลงบนจอกว้าง (#199), ตั้งค่าของแต่ละเซิร์ฟเวอร์ และทางเข้าแอดมินสำหรับ Admin
  - **เมนูซ้าย** (> 900px): แถวไอคอนคู่กับชื่อ ตามด้วยรายการเซิร์ฟเวอร์ (`BranchedMenu`) ตั้งค่าอยู่ล่างสุด มีเส้น 1px ทางขวา เลื่อนเฉพาะรายการเซิร์ฟเวอร์ ถ้าจอเตี้ยเกินไป (สูงไม่เกิน 520px) จะเลื่อนทั้งเมนู แถว เพลง พาไปหน้า player ของเซิร์ฟเวอร์ปัจจุบัน และรายการเซิร์ฟเวอร์ทำเครื่องหมายที่เซิร์ฟเวอร์นั้นในทุกหน้า
  - **เมนูล่าง** (≤ 900px): สี่หน้าหลัก พื้นทึบสี `--bg` ให้อ่านชื่อเล็ก ๆ ได้แม้มีภาพเลื่อนอยู่ข้างใต้ ติดขอบล่าง มีเส้น 1px ด้านบน ไปหน้าตั้งค่าได้จาก pill บัญชี อะไรที่เกาะขอบล่างเพิ่ม และท้ายของทุกหน้า ต้องเว้นที่ให้เมนูนี้ด้วย `--dock-h`
- **แถบเพลงที่กำลังเล่น (#187):** เพลงที่เล่นอยู่ในเซิร์ฟเวอร์ปัจจุบัน มีทุกหน้ายกเว้นหน้าของเซิร์ฟเวอร์นั้นเอง ติดขอบล่าง (ที่ ≤ 900px อยู่บนเมนูล่าง) พื้นทึบสี `--bg` มีเส้น 1px ด้านบน ถ้าไม่มีเพลงเล่นก็ไม่มีแถบ จอกว้าง: ปก ชื่อเพลงและศิลปิน · พักและข้าม อยู่เหนือแถบเลื่อนเวลา · เสียง ส่วน ≤ 900px: ปก ชื่อเพลงและศิลปิน · พักและข้าม โดยความคืบหน้าเป็นเส้น 2px ที่ขอบบน กดที่เพลงแล้วเปิดหน้าเพลง ส่วนที่ ≤ 900px จะกางหน้าเพลงบนมือถือขึ้นมาทับหน้าเดิม ถ้าไม่มี Control Permission จะแสดงเหตุผลแทนชื่อศิลปินและไม่มีปุ่มควบคุม คำสั่งที่ถูกปฏิเสธก็บอกเหตุผลตรงนั้น 5 วินาที แถบนี้ไม่พูดถึงเรื่องบอทออฟไลน์
- **คอลัมน์คิว (#187):** แท็บ Queue / Search อยู่ขวาของทุกหน้าเมื่อจอกว้างกว่า 900px ติดอยู่กับที่และ scroll ในตัวเอง หน้าค้นหามีเฉพาะคิว หน้าเพลงมีปุ่มซ่อนและแสดงคิว อยู่ตรงนั้นตลอดไม่ว่าจะมีเพลงหรือไม่ เบราว์เซอร์นี้จำค่าที่เลือกไว้ และไม่กระทบหน้าอื่น (#189) ที่ ≤ 900px จะเป็นแผ่นในหน้าเพลงบนมือถือ และอยู่ใต้เวทีตอนไม่มีเพลงในหน้าของเซิร์ฟเวอร์ แถบเพลงและคอลัมน์คิวอยู่ในโครงแอป นอกส่วนที่มีท่าเปลี่ยนหน้า จึงอยู่เหมือนเดิมตอนเปลี่ยนหน้า ช่วง 901 ถึง 1120px รายการต่าง ๆ ใช้เลย์เอาต์แบบมือถือ เพราะคอลัมน์คิวใช้ที่ไป
  - **หน้าที่เปิดอยู่:** ใช้สี ink กับน้ำหนัก 600 และมีพื้น `--fill` หลังแถวในเมนูซ้าย ไม่ใช้สี accent บอก screen reader ด้วย `aria-current` เป็น `page` เมื่ออยู่หน้านั้นพอดี และเป็น `true` เมื่ออยู่หน้าย่อยของมัน (เซิร์ฟเวอร์อยู่ใต้ Home, เซสชันอยู่ใต้ประวัติ)
  - ทุกปุ่มในเมนูสูงอย่างน้อย 44px
- **คิวที่ไม่มีเพลง (#195, #196):** ทั้งในคอลัมน์คิวและแผ่นคิวบนมือถือ ไม่ใช้คำว่า "ถัดไป" หรือ "คิวว่าง" หัวข้อของคิวเปลี่ยนเป็นคำชวน (`เปิดเพลงแรกกัน` หรือ `เพลงต่อไปเอาอะไรดี` ตอนมีเพลงเล่นอยู่) ตามด้วยข้อความบรรทัดเดียวที่บอกว่าทำอะไรได้ และบอทจะทำอะไรเมื่อเพลงจบ ด้านล่างเป็นเพลงที่แต่ละคนในห้องเสียงเปิดบ่อยสุดในเซิร์ฟเวอร์นี้ (คนที่เพลงตรงกันอยู่แถวเดียวกัน) แล้วเป็นสามเพลงล่าสุดที่เล่นไป พร้อมชื่อคนเลือกและเวลาที่ผ่านมา เพลงหนึ่งขึ้นครั้งเดียว และไม่ขึ้นตอนที่กำลังเล่นอยู่ ท้ายแถวมีปุ่มกลม 44px เป็นปุ่มเล่นถ้าไม่มีเพลงเล่น ถ้ามีจะเป็น "+" ถ้าไม่มี Control Permission หัวข้อเป็น `ยังไม่มีเพลงต่อไป` ข้อความบอกว่าต้องเข้าห้องเสียงไหน และแถวแสดงความยาวเพลงแทนปุ่ม รายการที่ไม่มีเพลงจะไม่ขึ้น รายการที่โหลดไม่ได้จะบอกพร้อมปุ่มลองใหม่ โดยอีกรายการยังอยู่ เมื่อแถวที่ focus อยู่หายไป focus ย้ายไปที่หัวข้อ
- **ประวัติ (#197):** มีปุ่มสลับอยู่บนสุด "ห้องนี้" (เส้นเวลาของเซิร์ฟเวอร์ปัจจุบัน) หรือ "ที่ฉันฟัง" (Listening Session ที่ฉันร่วมฟัง, `/sessions?view=mine`) ค่าที่เลือกอยู่ใน URL
  - **เส้นเวลา:** ใหม่สุดอยู่บน แบ่งด้วยหัวข้อวันตามเขตเวลาของเบราว์เซอร์ วันนี้กับเมื่อวานเรียกเป็นชื่อ แต่ละแถวมีเวลาเริ่มเป็น mono, ปกที่มีเส้น 2px ลากต่อกันจากปกถึงปก, ชื่อเพลง, ศิลปินกับคนที่ขอ (ไม่แสดงชื่อถ้าคนนั้นปิดการแชร์ไว้) และปุ่มกลม "+" เพลงที่เล่นไปแล้วใช้ `--ink-2` กับปกสีอ่อนลง เพลงเก่าโหลดเพิ่มก่อนเลื่อนถึงท้าย และมีปุ่มตรงนั้นที่ทำแบบเดียวกัน ใช้ลองใหม่ได้เมื่อโหลดไม่สำเร็จ
  - **การ์ด "ตอนนี้"** มีเฉพาะจอกว้างกว่า 900px: เพลงที่เล่นอยู่ กว้างไม่เกิน 460px มีปก (16:9) กับหัวใจ แสดงแทนแถวของเพลงนั้น ไม่มีปุ่มควบคุมเพราะแถบเพลงมีแล้ว และไม่แสดงเมื่อไม่มีเพลงเล่น ไม่แสดงเพลงที่กำลังจะเล่น เพราะคิวอยู่ข้างหน้านี้แล้ว
  - ถ้ายังไม่มีเซิร์ฟเวอร์ปัจจุบัน หน้านี้จะบอก และมีปุ่มเปิดตัวเลือกเซิร์ฟเวอร์
- **หน้าเข้าสู่ระบบ (#192):** ผู้มาเยือนที่ยังไม่เข้าสู่ระบบเห็นหน้านี้ในทุกที่อยู่ โดยที่อยู่ไม่เปลี่ยน เข้าสู่ระบบจากลิงก์ของเซิร์ฟเวอร์แล้วจึงอยู่ที่เซิร์ฟเวอร์นั้นต่อ แถบบนมีแค่ชื่อแบรนด์
  - **หลังเข้าสู่ระบบ (#193):** ถ้าเข้าสู่ระบบจาก `/` จะเปิดเซิร์ฟเวอร์ที่ผู้ใช้อยู่ในห้องเสียง ถ้าไม่ได้อยู่ห้องไหน เปิดเซิร์ฟเวอร์ปัจจุบัน (ที่ใช้ล่าสุด) เหมือนกันทุกขนาดจอ ถ้าไม่มีทั้งคู่ Home แสดงรายชื่อเซิร์ฟเวอร์ หน้าที่เปิดมี `Toast` บอกเหตุผลหนึ่งประโยค เกิดครั้งเดียวต่อการเข้าสู่ระบบหนึ่งครั้ง โหลดหน้าใหม่ กลับมาที่ `/` ทีหลัง หรือแท็บอื่น จะไม่ถูกพาไปไหน
  - ภาพสี่เหลี่ยมจัตุรัสสองแถว แถวละแปดใบ เต็มความกว้างจอ เลื่อนช้า ๆ สวนทางกัน ใต้ภาพมีหัวข้อเดียว ข้อความบรรทัดเดียว ปุ่ม Discord ขนาดใหญ่ปุ่มเดียว และข้อความบอกว่า Narze ได้ข้อมูลอะไรจากบัญชี Discord เมื่อจอกว้างกว่า 900px ข้อความอยู่ซ้าย ปุ่มอยู่ขวา
  - **สามสถานะ:** พร้อม, รอ Discord พร้อมปุ่มยกเลิก, ไม่สำเร็จพร้อมปุ่มลองใหม่ ข้อความสถานะกับปุ่มสลับกันอยู่ที่เดิม และ focus ของคีย์บอร์ดย้ายตามไปด้วย
  - **ไม่มีช่องว่าง:** แต่ละแถวมีภาพชุดเดิมสามรอบ และเลื่อนไปหนึ่งในสาม ภาพจึงห้ามแคบกว่า 6.25vw ปกติภาพสูงตามพื้นที่ที่เหลือจากข้อความ แต่ไม่ต่ำกว่า 96px
  - ปุ่มขนาด 44px บนภาพใช้หยุดภาพ ชี้เมาส์ค้างแล้วภาพหยุดชั่วคราว ถ้าตั้งลดการเคลื่อนไหว ภาพจะอยู่นิ่งและไม่มีปุ่มนี้
  - **ภาพไม่ได้อยู่ใน repo นี้** เพราะ repo เป็นสาธารณะ และภาพเป็นงานของศิลปินคนอื่น ใช้ได้แค่ส่วนตัวในวง LAN ก่อน build ให้ก๊อป `art-01.jpg` ถึง `art-16.jpg` ไปไว้ที่ `apps/dashboard/public/art/` (git ไม่ติดตาม) จุดครอปของแต่ละภาพอยู่ใน `apps/dashboard/src/lib/art.ts` ถ้า build โดยมีภาพไม่ครบสิบหกใบ หน้านี้จะแสดง Bot Avatar ปกเพลงจะแสดงลายเรียบ และหน้าเว็บจะไม่ขอไฟล์ภาพเลย
- **สถานะบอท:** เป็นการ์ดบน Home และเหนือเพลงในหน้าเพลงบนจอกว้าง เพราะที่นั่น Home พาข้ามไปหน้าเพลง (#199) ขึ้นเฉพาะตอนมีปัญหา (บอทออฟไลน์ หรือต่อไม่ติดเกิน 5 วินาที) ถ้าบอทปกติดีจะไม่กินที่เลย
- **หน้า player ของ guild:** เวที Now Playing (รัศมี 28, มี Aurora อยู่ข้างหลัง) โดยมีคอลัมน์คิวของโครงแอปอยู่ข้าง ๆ ตอนมีเพลงเล่น ทั้งเวทีพอดีหนึ่งจอ เรียงเป็นแถวบน (Bot Avatar, สถานะ, ปุ่มซ่อนคิว, ตั้งค่าเซิร์ฟเวอร์) ปก ชื่อเพลงที่มีกระดิ่งกับหัวใจอยู่ข้าง ๆ แถบเลื่อนเวลา แล้วเป็น สลับคิว · เริ่มใหม่ · พัก · ข้าม · วนซ้ำ ตามด้วยเสียง และช่องเพิ่มเพลง ถ้าที่ไม่พอ ปกหดก่อน (สี่เหลี่ยมจัตุรัส ไม่เกิน 480px) ปุ่มควบคุมการเล่นห้ามอยู่ในกล่องที่ scroll ได้
- **เลย์เอาต์หน้าเพลง (#199):** บนจอกว้างกว่า 900px เลือกได้หนึ่งในสามแบบจากหน้าตั้งค่า เบราว์เซอร์นี้จำค่าที่เลือกไว้ (`narze.songLayout`) ส่วนมือถือใช้หน้าเพลงของตัวเองเสมอ โหลดโค้ดเฉพาะแบบที่เลือก
  - **แผ่นเลื่อน** (ค่าเริ่มต้น): เวทีกับคอลัมน์คิวข้าง ๆ ตามที่อธิบายไว้ข้างบน
  - **จอแบ่งครึ่ง:** เวที คิว และเพิ่มเพลง เป็นสามคอลัมน์สูงเท่าเวที คั่นด้วยเส้น 1px แต่ละคอลัมน์เลื่อนในตัวเอง แบบนี้จะไม่มีคอลัมน์คิวของโครงแอป ปุ่มซ่อนคิว และช่องเพิ่มเพลงใต้เวทีซ้ำอีก
  - **รวมห้อง** (`/rooms` ซึ่งแถว เพลง จะพาไปแทน): ทุกเซิร์ฟเวอร์ของผู้ใช้ที่มีเพลงอยู่ รวมที่พักไว้ แต่ละห้องเป็นการ์ดที่มีไอคอนกับชื่อ ปก ชื่อเพลง จำนวนเพลงที่รอ ปุ่มพักกับข้าม และเส้นความคืบหน้า 2px ที่ขอบล่าง เซิร์ฟเวอร์ที่ว่างเป็นแถวอยู่ข้างล่าง ใช้ได้แม้ไม่มีเซิร์ฟเวอร์ปัจจุบัน ไม่แสดงเซิร์ฟเวอร์ที่ผู้ใช้ไม่ได้อยู่ (Admin ก็เช่นกัน) และไม่มีแถบเพลง ถ้าไม่มี Control Permission จะบอกเหตุผลแทนปุ่ม กดการ์ดแล้วเปิดหน้าของเซิร์ฟเวอร์นั้น มีรายการห้อง แล้วตามด้วยเพลงที่มีคิวอยู่ข้างใต้
  - ที่ความกว้างไม่เกิน 1180px เมนูซ้ายของสองแบบนี้เหลือแค่ไอคอน (72px) และเปลี่ยนเซิร์ฟเวอร์จากแถบบน
- **หน้าเพลงบนมือถือ (#188):** ที่ ≤ 900px ใช้เวทีเดียวกันแต่ไม่มีกรอบการ์ด ไม่มี avatar และไม่มีช่องเพิ่มเพลง เต็มจอใต้แถบบน ซึ่งยังใช้เปลี่ยนเซิร์ฟเวอร์ สั่งด้วยเสียง และเข้าบัญชีได้ แถวบนมีปุ่มย่ออยู่ฝั่งหนึ่ง และปุ่มโหมดสองปุ่ม (ดูด้านล่าง) อยู่อีกฝั่ง ส่วนด้านล่างมีขอบของแผ่นคิว
  - เปิดอยู่แล้วในหน้าของเซิร์ฟเวอร์เอง ย่อจากตรงนั้นจะไปหน้าแรก ส่วนหน้าอื่นกางขึ้นมาจากแถบเพลง และกดย้อนกลับเพื่อย่อได้
  - ย่อด้วยการปัดลง ปุ่มย่อ หรือ Escape กางด้วยการปัดแถบเพลงขึ้น หรือกดที่เพลง ต้องปัดเกิน 90px หรือสะบัดเร็ว ๆ และหน้าจอเลื่อนตามนิ้ว ถ้าเริ่มลากบนแถบเลื่อนเวลาหรือเสียง ถือว่าใช้ตัวนั้น และค่าจะเปลี่ยนเฉพาะตอนที่เริ่มลากไปทางข้าง
  - **แผ่นคิว (#189):** พื้น `--surface` ตอนปิดจะโผล่ให้เห็น 72px ใต้เพลง มีขีดจับ เพลงถัดไป จำนวนเพลงในคิว และปุ่มเพิ่มเพลง กดที่ขอบ หรือปัดขึ้นจากตรงนั้นหรือจากตัวเพลง แผ่นจะขึ้นมาทับหน้าเพลง ปิดด้วยขีดจับ ปัดลงตรงไหนก็ได้ที่ไม่ใช่รายการ หรือ Escape ตอนเปิดมีเพลงที่เล่นอยู่ในแถวเดียวพร้อมปุ่มพักกับข้าม รายการคิว และที่ขอบล่างเป็นวนซ้ำ สุ่ม ความดัง (เปิดเป็น dialog) และเพิ่มเพลง เลื่อนได้เฉพาะรายการ การลากในรายการไม่ทำให้แผ่นขยับเลย ขึ้นลงคือเลื่อน จับที่ขีดหน้าแถวคือจัดลำดับ ปัดข้างคือลบ ถือจอแนวนอนจะไม่มีขอบแผ่น ให้เปิดจากปุ่มคิวที่แถวบน ถ้าไม่มี Control Permission ก็เปิดดูได้ โดยมีเหตุผลแทนปุ่ม
  - หน้าที่ถูกทับเลื่อนไม่ได้และรับโฟกัสไม่ได้ รวมถึงหน้าเพลงที่อยู่ใต้แผ่นคิว ถือจอแนวนอน ปกจะย้ายไปอยู่ข้างปุ่มควบคุม ถ้าจอเตี้ยจนไม่พอ ชื่อคนขอเพลงหายไปก่อน
  - **โหมด (#198):** แถวบนมีปุ่มรีโมตที่กดเปิดหรือปิด และปุ่มที่เปิดรายการโหมด โหมดที่เลือกจำไว้ใน browser นี้ ทุกโหมดย่อ กดย้อนกลับ และปัดได้เหมือนข้างบน ใช้คำสั่งและเหตุผลชุดเดียวกัน และมีปุ่มพักกับข้ามบนจอเสมอ โดยโหลดเฉพาะโค้ดของโหมดที่เลือก
    - *แผ่นเลื่อน* คือค่าเริ่มต้นตามที่อธิบายข้างบน
    - *รีโมต:* พัก ข้าม เบาลง และดังขึ้น เป็นปุ่มใหญ่อย่างน้อย 88px ทั้งกว้างและสูง แผ่นคิวเหมือนเดิม
    - *จอแบ่งครึ่ง:* เพลงกับปุ่มควบคุมอยู่ด้านบน แท็บคิวและค้นหาอยู่ด้านล่าง ถือจอแนวนอนจะอยู่ข้างกัน
    - *เส้นเวลา:* เพลงที่เล่นไปแล้ว ตอนนี้ และคิว แต่ละเพลงมีเวลาที่เริ่ม ถ้าบอกไม่ได้จะเป็น `–` (วนเพลงเดียวอยู่ หรือไม่รู้ความยาว) ตอนพักเพลง ทุกเพลงที่รออยู่จะขึ้นว่าพักอยู่แทนเวลา และท้ายเส้นเป็น `–` เพลงที่รออยู่มีปุ่มเลื่อนขึ้นและลบ ปุ่มควบคุมอยู่ล่างจอตลอด ส่วนแถบเลื่อนเวลากับเสียงเป็นส่วนหนึ่งของ "ตอนนี้" และเลื่อนไปด้วยกัน เป็นข้อยกเว้นเดียวของกฎข้างบน
    - *ค้นหานำ:* ช่องค้นหาอยู่ขอบล่าง ผลค้นหาอยู่เหนือช่อง เพลงอยู่แถวเดียวด้านบน ช่องจะขึ้นมาอยู่เหนือแป้นพิมพ์ของมือถือ ปุ่มที่แถวบนใช้เปิดแผ่นคิว
    - จอแบ่งครึ่งกับเส้นเวลามีคิวอยู่บนจอแล้ว จึงไม่มีแผ่นคิว และปัดขึ้นจะไม่เกิดอะไร ส่วนที่เลื่อนได้รับการลากขึ้นลงที่เริ่มในส่วนนั้นไว้เองทั้งหมด รวมถึงที่เริ่มบนแถบเลื่อนค่า
- grid ใช้ track แบบ `minmax(0, …)` ทุกครั้ง และลูกของ grid ใส่ `min-width: 0` overflow ที่อยู่ติดกับของ sticky ใช้ `clip` ห้ามใช้ `hidden`

## 5. แผนที่ component

component ที่เราสร้างเอง (สไตล์ Strata):

| Component | รูปแบบ |
|---|---|
| `Button` | pill สูง 44px (ghost 40, ใหญ่ 56, ไอคอนวงกลม 36) ปุ่มหลักเติมหมึก กดแล้ว `translateY(1px)` |
| `Pill` | ตัวเดียวใช้ทั้งแท็บ, chip, segmented, ตัวกรอง มีขนาด sm/md สถานะเลือกดูจาก `aria-selected`/`aria-pressed` แล้วเติมหมึก |
| `Field` | ช่องกรอกแบบ pill สูง 48px พื้น surface ชี้แล้วขอบเป็น `--ink-3` |
| `Slider` | range ของเบราว์เซอร์ ราง 4px แถบเติมสีเน้นผ่าน `--p` ปุ่มจับ 24px (เลื่อนเวลา, เสียง) |
| `Row` | แถวคั่นเส้นบาง ใช้กับคิว, ประวัติ, ผลค้นหา เข้าฉากแบบ `row` (360 ms, จาก −6px) เพลงที่เจอใน Catalog มีปุ่มเขียนว่า "เล่นถัดไป" กับปุ่มกลม "+" สำหรับเพิ่มเข้าคิวอยู่ท้ายแถว (#190) |
| ผลลัพธ์ที่ตรงที่สุด (ค้นหา) | ผลแรกเป็นการ์ดใหญ่ (#190) รัศมี 28 พื้น surface เส้น 1px ปก 104px บนมือถือ และใหญ่ได้ถึง 208px ถ้ามีที่พอ ตามด้วยปุ่มสูง 48px ที่มีข้อความ (เล่นเลย แบบเติมหมึก, เพิ่มต่อคิว, เล่นถัดไป) และบรรทัดที่บอกชื่อเพลงที่เล่นเลยจะตัด (#191) ถ้าเป็นศิลปินหรืออัลบั้มจะลิงก์ไปหน้าของมัน เพลงนี้ไม่แสดงซ้ำในแถวด้านล่าง การจัดวางขึ้นกับความกว้างของพื้นที่ค้นหา ไม่ใช่ความกว้างของจอ |
| `Cover` | ภาพของเพลง ใช้ปกจริงก่อน ถ้าไม่มีหรือโหลดไม่ขึ้นใช้ภาพแทนจากชุดภาพของหน้าเข้าสู่ระบบ เพลงเดิมได้ภาพเดิมเสมอ ถ้าไม่มีชุดภาพใช้ลายเส้นสีหมึก ไม่มีตัวอักษรและไม่มีสี ใช้แสดงผลอย่างเดียว ไม่บันทึกเป็นปกของเพลง |
| `Badge` | pill ตัว mono 0.6875rem สีสถานะได้จากขอบ 55 % / ตัวอักษร 80 % ชุดสถานะปิดตายไว้ที่ `live idle offline ok warn danger` |
| `Card` | r3, พื้น surface, เส้น 1px, ไม่มีเงา |
| `Dialog` / `Sheet` | ใช้ `<dialog>` เข้าฉาก 200 ms y 8→0, scale .98→1 ม่านดำ 45 % sheet เลื่อนจากขวา 300 ms กว้าง `min(92vw, 380px)` |
| `Toast` | 240 ms y 8, scale .98 พื้น surface, r2, เงาแบบเมนู, `aria-live="polite"` อยู่ 3.2 วินาที หรือ 10 วินาทีเมื่อมีปุ่มขีดเส้นใต้สูง 44px หนึ่งปุ่ม (เลิกทำ, #191) และไม่หายไประหว่างที่ปุ่มถูกโฟกัสหรือชี้อยู่ อยู่เหนือขอบล่างและสิ่งที่เกาะขอบล่าง ส่วนข้อความหลังเข้าสู่ระบบ (#193) และข้อความที่ขึ้นบนหน้าเพลงหรือบนหน้าเล่นเพลงของมือถือ อยู่ใต้แถบบน เพื่อไม่บังปุ่มควบคุมตรงนั้น ผลของการเพิ่มเพลงบอกด้วย toast เดียวใน app shell ข้อความและปุ่มเลิกทำจึงยังอยู่เมื่อเปลี่ยนหน้า ส่วนช่องค้นหาที่อยู่ในแผงหรือ sheet บอกผลตรงนั้นเอง |
| `Chart` | แท่ง HTML/CSS เริ่มที่ศูนย์ เขียนค่ากำกับ มี `<table>` ซ่อนไว้ให้ screen reader |

component ที่รับมา (`bot-avatars` กับ `thinking-orbs` เป็นแพ็กเกจ npm ส่วนที่เหลือคัดลอกมาไว้ใน `apps/dashboard/src/components/vendor/` ทุกตัวคงไว้ตามที่ได้มา แต่ map สีเข้า token ของ Strata ผ่านตัวแปร CSS ของมันเอง):

| Component | ใช้ตรงไหนใน Narze |
|---|---|
| `BotAvatar` (`bot-avatars`) | ตัวตนของบอท (ไม่ใช่ของเซิร์ฟเวอร์) ทั้งมุมของ Now Playing, หน้าว่าง/หน้าพัง/หน้าออฟไลน์, หน้าเข้าสู่ระบบตอนไม่มีชุดภาพ และรายชื่อ node ในหน้า admin สถานะ: กำลังเล่น → `working`; หยุด/ว่าง/ค้างห้องแบบ 24/7 → `default`; ออฟไลน์/หลุด → `sleeping` แต่ละ guild แต่งตัว avatar ได้เอง (รูปทรง, หมวก, แว่น, หูฟัง, โบว์, สีเครื่องประดับ) ในหน้า Guild Settings |
| `GuildIcon` (ของแอป) | ตัวตนของเซิร์ฟเวอร์ในทุกรายการเซิร์ฟเวอร์ (sidebar, แถบบน, รายการหน้าแรก, หน้าต่างเลือกเซิร์ฟเวอร์, เซสชัน, admin) ใช้รูป Discord ของ guild เป็นสี่เหลี่ยมมุมโค้ง รัศมี ¼ ของขนาด ถ้าไม่มีรูปหรือ CDN โหลดไม่ขึ้นใช้ตัวอักษรแรกแทน (#170) |
| `ThinkingOrb` (`thinking-orbs`) | ใช้แทน spinner ทุกตัวตอนรอขั้นตอนที่ไปคุยกับข้างนอก `searching` (ค้นหา), `connecting` (เข้าห้องเสียง / แปลง URL), `weaving` (นำเข้า playlist), `listening` (กำลังฟังคำสั่งเสียง), `composing` (สร้างเพลงแนะนำ autoplay) ขนาด 20px ในบรรทัด และ 64px ใน sheet |
| `LatticeLoader` | งานที่จับเวลาและมีผลลัพธ์ เช่น นำเข้า playlist, กู้คิว, ต่อใหม่ แสดงเวลาที่ผ่านไปแล้วจบด้วยเครื่องหมายสำเร็จหรือพลาด |
| `BranchedMenu` | รายการเซิร์ฟเวอร์ในเมนูซ้าย (#185) ส่วนหน้าหลักรอบ ๆ เป็นแถวธรรมดา |
| `BellToggle` | ปุ่ม "แจ้งเตือนฉัน" สำหรับประกาศเพลงที่เล่นอยู่ แยกตาม guild (ใช้การแจ้งเตือนของเบราว์เซอร์) แจ้งได้จากทุกหน้าตราบใดที่ guild นั้นเป็นเซิร์ฟเวอร์ปัจจุบัน (#187) |
| `PulseHeart` | กดถูกใจเพลง (ไหลเข้า playlist Liked) ตัวเลขคือยอดถูกใจทั้งเซิร์ฟเวอร์ |
| `SquishSwitch` | สวิตช์ตั้งค่า guild (24/7, autoplay, ประกาศเพลง) และการแชร์เพลงในหน้าตั้งค่า (#195) ปรับขนาดเป็น 38×22 ให้ตรงกับ Strata กดที่ข้อความของสวิตช์ได้ด้วย |
| `SwipeRow` | แถวคิวบนจอสัมผัส ปัดซ้ายเพื่อลบ / เล่นถัดไป ส่วนทางคีย์บอร์ดยังมีเมนูของแถวให้ใช้ |
| `VoicePill` | สั่งงานด้วยเสียงจากแถบบน ("เล่นเพลง …", "ข้าม", "หยุด", "เสียง 40") |
| `SloshGauge` | ปรับเสียงตอนขยาย player (กดเลื่อนได้) และมาตรวัด CPU / memory ในหน้า admin (ดูอย่างเดียว) |
| `Aurora` | canvas พื้นหลังตัวเดียวของหน้า player สีมาจาก `--mood` |
| `Strands` | อยู่ใน sheet สั่งงานด้วยเสียงตอนกำลังฟัง (Aurora หยุดก่อน) |
| `HalftoneReveal` | ส่วนหัวหน้าศิลปินและอัลบั้ม (ชี้เมาส์เพื่อเผยรูปจริง) |

## 6. งบเอฟเฟกต์

- **หนึ่งหน้าจอมี canvas ที่ขยับต่อเนื่องได้ไม่เกินหนึ่งตัว** เปิด sheet เสียงแล้ว Aurora หยุด เลื่อนพ้นจอแล้วทุกตัวหยุด (component ที่รับมาทุกตัวคอยดูการมองเห็นของตัวเองอยู่แล้ว)
- canvas โหลดฝั่ง client เท่านั้นผ่าน `next/dynamic({ ssr: false })` canvas ที่เป็น **WebGL** (Aurora, Strands, HalftoneReveal) ต้องรอตรวจว่ามี WebGL2 ก่อนด้วย และถ้าเจอ `?fx=0`, `prefers-reduced-motion`, `deviceMemory ≤ 2` หรือ Save-Data จะแสดงภาพนิ่งแทน (พื้นสี `--mood` เรียบ ๆ) ส่วน `BotAvatar` กับ `ThinkingOrb` วาดบน canvas 2D ไม่ต้องตรวจ WebGL และรองรับการลดการเคลื่อนไหวในตัวเอง
- จำกัด DPR ไว้ที่ 2 สำหรับ orb/avatar และ 1.5 สำหรับ canvas เต็มจอ
- BotAvatar ขยับพร้อมกันได้ไม่เกิน 6 ตัว หน้ารายชื่อส่ง `seed` ให้กะพริบตาไม่พร้อมกัน ตัวที่พ้นจอหยุดเอง

## 7. สูตรการเคลื่อนไหว

| จังหวะ | สูตร |
|---|---|
| เปลี่ยนหน้า | `page`: 260 ms, เบลอ 6px → 0, scale .985 → 1 |
| ย่อหรือกางหน้าเพลงบนมือถือ | เลื่อน 420 ms ด้วย `--ease` ระหว่างเต็มจอกับแถบเพลง ระหว่างปัดเลื่อนตามนิ้ว |
| เปิดหรือปิดแผ่นคิว | เลื่อน 420 ms ด้วย `--ease` ระหว่างปัดเลื่อนตามนิ้ว |
| ชื่อเพลงเปลี่ยน | `swap`: 280 ms, เบลอแล้วคมขึ้น |
| ปกเปลี่ยน | crossfade 420 ms |
| เพิ่มเพลงเข้าคิว | `row`: 360 ms จาก −6px |
| สลับลำดับคิว | ย้ายตำแหน่ง 320 ms `--ease` |
| ตัวนับเปลี่ยน (ความยาวคิว, คนฟัง) | ตัวเลขเด้ง 320 ms บน `--ease-digit` ห่างกันหลักละ 38 ms |
| พับ / กาง | `grid-template-rows 0fr → 1fr`, 420 ms `--ease-soft` |
| สลับไฟสถานะ | `orb`: 450 ms, เบลอ 3px, scale .82 → 1 |
| ภาพในหน้าเข้าสู่ระบบ | `drift`: เลื่อนหนึ่งในสามของแถวใน 90 วินาที ความเร็วคงที่ วนไม่จบ แถวที่สองเลื่อนกลับทาง |

## 8. Checklist ความประณีต (ทุก PR ที่แตะ UI)

- [ ] วง `:focus-visible` สีเน้น 2px เว้นระยะ 3px ช่อง range ให้วงอยู่ที่ปุ่มจับ
- [ ] พื้นที่กด ≥ 44px (ตัวควบคุมเล็กใช้ `::after` ขยายออกด้วยค่าติดลบ)
- [ ] โฟกัสของคีย์บอร์ดไม่หาย สิ่งที่หายไปจากหน้าต้องส่งโฟกัสให้สิ่งที่มาแทน
- [ ] ใส่ `.num` ทุกระยะเวลา, ตัวนับ, เปอร์เซ็นต์ และใช้ mono กับ metadata
- [ ] เอฟเฟกต์ตอนชี้เมาส์ครอบด้วย `@media (hover: hover)`
- [ ] กล่องที่โหลดทีหลัง (ปก, avatar) จองขนาดไว้ก่อน ให้ CLS เป็น 0
- [ ] 320 / 390 / 1024 / 1440px × สว่าง / มืด × th / en ต้องไม่มี scroll แนวนอน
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
  --ease-digit: cubic-bezier(0.34, 1.45, 0.64, 1);
  --t1: 160ms; --t2: 320ms; --t3: 600ms; --t-glide: 420ms; --stagger: 38ms;
  --r1: 8px; --r2: 12px; --r3: 16px; --r-window: 20px; --r-stage: 28px; --r-pill: 999px;
  --gutter: clamp(16px, 3vw, 32px); --nav-h: 60px; --side-w: 240px; --max: 1320px;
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
