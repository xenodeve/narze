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
| Layout | gutter `clamp(16px,3vw,32px)` · nav 60px · sidebar 240px · max 1320px · bottom menu `--dock-h` 56px + safe area at ≤ 900px, else 0 |
| Breakpoints | 520 · 700 · 900 · 1020 |

`--warn` and `--danger` are Narze additions; their text contrast must be measured ≥ 4.5:1 before use as text.

**Styling technology:** plain CSS — global `tokens.css` + CSS Modules per component. No Tailwind (Strata-xeno ships none, and every vendored component is plain CSS).

**Islands:** derived tokens (`--ink-2 --ink-3 --line --fill`) are computed on `:root` and do not re-derive when a descendant redefines `--ink`. Any always-dark surface must re-declare them as literals (see `.deep` in `tokens.css`).

Theme: system / light / dark, stored under `narze.theme`, applied by a pre-paint script. **`--mood`** is a registered `<color>` property set from the picture the current track shows (its artwork, or its stand-in); it is used only inside the Aurora glow and the avatar's `color`, transitioned over 800 ms.

## 4. Layout

- **App shell:** 60px sticky glass top bar (brand, voice-command pill, account) + 240px sticky left menu + content. The account pill opens Settings.
- **Main pages (#185):** four, always one tap or click away: Home (`/`, labelled เพลง in the left menu, หน้าแรก on a phone), Search (`/search`), Liked (`/library`: liked songs, then playlists), History (`/sessions`). Settings (`/settings`) holds the account and sign-out, each server's settings, and the Admin entry for Admins.
  - **Left menu** (> 900px): icon and label rows, then the servers (`BranchedMenu`), Settings at the foot, a 1px line on its right. The เพลง row goes to the last opened server's player.
  - **Bottom menu** (≤ 900px): the four pages, glass, fixed to the bottom edge with a 1px line on top. Settings is reached from the account pill. Anything else that docks there, and the end of every page, clears it with `--dock-h`.
  - **Current page:** ink and weight 600, with a `--fill` row behind it in the left menu; never the accent. `aria-current` says it: `page` on the page itself, `true` on a page under it (a server under Home, a session under History).
  - Every menu target is at least 44px.
- **Sign-in page (#192):** what a signed-out visitor sees at every address, which stays as it was, so signing in from a server's link lands on that server. The top bar holds only the brand.
  - Two rows of eight square pictures, edge to edge, drift slowly in opposite directions. Below them: one heading, one line, one large Discord button, and what Narze receives from the Discord account. Above 900px the words sit on the left and the button on the right.
  - **Three states:** ready; waiting for Discord, with a cancel button; failed, with a retry button. The state and its button take the same place, and keyboard focus follows them.
  - **No gap:** each row holds its pictures three times and moves by one third, so a tile is never narrower than 6.25vw. The tiles otherwise take the height the words leave, 96px at least.
  - A 44px button on the pictures stops them, pointing at them pauses them, and under reduced motion they are still and the button is gone.
  - **The pictures are not in this repo**, which is public: they are other artists' work, used on a private network only. `art-01.jpg` to `art-16.jpg` are copied into `apps/dashboard/public/art/` (ignored by git) before the build; the crop of each is in `apps/dashboard/src/lib/art.ts`. A build without all sixteen shows the Bot Avatar here and the plain pattern on covers, and asks for no picture.
- **Bot status:** a card on Home only when something is wrong (Bot offline, or no connection after 5 s). A healthy Bot takes no space.
- **Guild player page:** two columns `minmax(0,7fr) minmax(0,5fr)` — left: Now Playing stage (radius 28, artwork ≥ 240px, Aurora behind); right: Queue / Search / History tabs. Playback controls never sit inside a scroll container.
- Grids always use `minmax(0, …)` tracks; children get `min-width: 0`. Overflow next to sticky elements is `clip`, never `hidden`.

## 5. Component map

House components (built here, Strata-styled):

| Component | Treatment |
|---|---|
| `Button` | pill, 44px (ghost 40, large 56, icon 36 circle); primary = ink fill; press `translateY(1px)` |
| `Pill` | one implementation for tabs, chips, segmented, filters; sizes sm/md; selected via `aria-selected`/`aria-pressed` → ink fill |
| `Field` | 48px pill input, surface bg, hover `--ink-3` border |
| `Slider` | native range, 4px track, accent fill via `--p`, 24px knob (seek, volume) |
| `Row` | hairline-ruled list row; queue, history, search results; enter = `row` (360 ms, −6px) |
| `Cover` | a song's picture: its artwork; else, or when that fails to load, a stand-in from the sign-in pictures, always the same one for the same song; else ink stripes, with no letter and no hue. Only drawn, never saved as the song's artwork |
| `Badge` | mono 0.6875rem pill; status tint via 55 % border / 80 % text; closed set: `live idle offline ok warn danger` |
| `Card` | r3, surface, 1px line, no shadow |
| `Dialog` / `Sheet` | `<dialog>`; enter 200 ms y 8→0, scale .98→1; veil black 45 %; sheet from right 300 ms, `min(92vw, 380px)` |
| `Toast` | 240 ms y 8, scale .98; surface, r2, menu shadow, `aria-live="polite"` |
| `Chart` | HTML/CSS bars, zero-based, written values, hidden `<table>` |

Supplied components — `bot-avatars` and `thinking-orbs` are npm packages; the rest are vendored into `apps/dashboard/src/components/vendor/`. All are kept as supplied and re-tokenised to Strata colours through their CSS variables:

| Component | Where it lives in Narze |
|---|---|
| `BotAvatar` (`bot-avatars`) | Bot identity (never a server's): now-playing corner, empty/error/offline screens, the sign-in page when it has no pictures, admin node roster. State map: playing → `working`; paused/idle/24-7 hold → `default`; offline/disconnected → `sleeping`. Each guild can dress its avatar (type, hat, glasses, headphones, bow tie, accessory colour) in Guild Settings. |
| `GuildIcon` (app) | A server's identity in every list of servers (sidebar, home list, server picker, sessions, admin): the guild's Discord icon as a rounded square, radius ¼ of its size; its first letter when it has no icon or the CDN fails (#170). |
| `ThinkingOrb` (`thinking-orbs`) | Replaces every spinner for an in-flight AI-ish/remote step: `searching` (search), `connecting` (joining voice / resolving a URL), `weaving` (importing a playlist), `listening` (voice command capture), `composing` (building autoplay suggestions). 20px inline, 64px in sheets. |
| `LatticeLoader` | Timed operations with an outcome: playlist import, queue restore, reconnect — shows elapsed time then done/error mark. |
| `BranchedMenu` | The servers in the left menu (#185); the main pages around it are plain rows. |
| `BellToggle` | "Notify me" for now-playing announcements per guild (browser notifications). |
| `PulseHeart` | Like a track (feeds the Liked playlist); count shows server-wide likes. |
| `SquishSwitch` | Guild setting toggles (24/7, autoplay, announce), sized 38×22 to match Strata. |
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
| เลย์เอาต์ | gutter `clamp(16px,3vw,32px)` · nav 60px · sidebar 240px · max 1320px · เมนูล่าง `--dock-h` 56px + safe area เมื่อจอ ≤ 900px นอกนั้นเป็น 0 |
| จุดเปลี่ยนจอ | 520 · 700 · 900 · 1020 |

`--warn` กับ `--danger` เป็นของที่ Narze เพิ่มเอง ก่อนเอาไปใช้เป็นสีตัวอักษรต้องวัด contrast ให้ได้ ≥ 4.5:1 ก่อน

**เทคโนโลยีที่ใช้จัดสไตล์:** CSS ธรรมดา มี `tokens.css` กลางหนึ่งไฟล์ และ CSS Modules แยกตาม component ไม่ใช้ Tailwind (Strata-xeno ไม่มี และ component ที่รับมาทุกตัวก็เป็น CSS ธรรมดา)

**เกาะสีมืด:** token ที่คำนวณจากหมึก (`--ink-2 --ink-3 --line --fill`) ถูกคำนวณที่ `:root` ครั้งเดียว ลูกที่ประกาศ `--ink` ใหม่จะไม่ได้ค่าใหม่ตาม พื้นผิวไหนที่มืดตลอดต้องประกาศค่าพวกนี้ใหม่เป็นค่าตายตัว (ดู `.deep` ใน `tokens.css`)

ธีมมีสามแบบ คือตามระบบ / สว่าง / มืด เก็บไว้ใต้คีย์ `narze.theme` แล้วมีสคริปต์รันก่อนวาดหน้าจอเป็นตัวตั้งค่า **`--mood`** เป็น property ชนิด `<color>` ที่ลงทะเบียนไว้ ค่ามาจากภาพที่เพลงที่เล่นอยู่แสดง (ปกจริง หรือภาพแทน) ใช้ได้แค่ในแสง Aurora กับ `color` ของ avatar และเปลี่ยนค่าแบบค่อย ๆ ไล่ใน 800 ms

## 4. เลย์เอาต์

- **โครงแอป:** แถบบนแบบ glass สูง 60px ติดขอบบน (ชื่อแบรนด์, pill สั่งงานด้วยเสียง, บัญชี) + เมนูซ้ายกว้าง 240px ติดขอบ + พื้นที่เนื้อหา กด pill บัญชีแล้วไปหน้าตั้งค่า
- **หน้าหลัก (#185):** มีสี่หน้า แตะหรือคลิกครั้งเดียวถึงเสมอ คือ Home (`/` เมนูซ้ายเขียนว่า เพลง บนมือถือเขียนว่า หน้าแรก), ค้นหา (`/search`), ที่ถูกใจ (`/library` มีเพลงที่ถูกใจก่อน แล้วตามด้วย playlist), ประวัติ (`/sessions`) ส่วนหน้าตั้งค่า (`/settings`) รวมบัญชีกับปุ่มออกจากระบบ, ตั้งค่าของแต่ละเซิร์ฟเวอร์ และทางเข้าแอดมินสำหรับ Admin
  - **เมนูซ้าย** (> 900px): แถวไอคอนคู่กับชื่อ ตามด้วยรายการเซิร์ฟเวอร์ (`BranchedMenu`) ตั้งค่าอยู่ล่างสุด มีเส้น 1px ทางขวา แถว เพลง พาไปหน้า player ของเซิร์ฟเวอร์ที่เปิดล่าสุด
  - **เมนูล่าง** (≤ 900px): สี่หน้าหลัก แบบ glass ติดขอบล่าง มีเส้น 1px ด้านบน ไปหน้าตั้งค่าได้จาก pill บัญชี อะไรที่เกาะขอบล่างเพิ่ม และท้ายของทุกหน้า ต้องเว้นที่ให้เมนูนี้ด้วย `--dock-h`
  - **หน้าที่เปิดอยู่:** ใช้สี ink กับน้ำหนัก 600 และมีพื้น `--fill` หลังแถวในเมนูซ้าย ไม่ใช้สี accent บอก screen reader ด้วย `aria-current` เป็น `page` เมื่ออยู่หน้านั้นพอดี และเป็น `true` เมื่ออยู่หน้าย่อยของมัน (เซิร์ฟเวอร์อยู่ใต้ Home, เซสชันอยู่ใต้ประวัติ)
  - ทุกปุ่มในเมนูสูงอย่างน้อย 44px
- **หน้าเข้าสู่ระบบ (#192):** ผู้มาเยือนที่ยังไม่เข้าสู่ระบบเห็นหน้านี้ในทุกที่อยู่ โดยที่อยู่ไม่เปลี่ยน เข้าสู่ระบบจากลิงก์ของเซิร์ฟเวอร์แล้วจึงอยู่ที่เซิร์ฟเวอร์นั้นต่อ แถบบนมีแค่ชื่อแบรนด์
  - ภาพสี่เหลี่ยมจัตุรัสสองแถว แถวละแปดใบ เต็มความกว้างจอ เลื่อนช้า ๆ สวนทางกัน ใต้ภาพมีหัวข้อเดียว ข้อความบรรทัดเดียว ปุ่ม Discord ขนาดใหญ่ปุ่มเดียว และข้อความบอกว่า Narze ได้ข้อมูลอะไรจากบัญชี Discord เมื่อจอกว้างกว่า 900px ข้อความอยู่ซ้าย ปุ่มอยู่ขวา
  - **สามสถานะ:** พร้อม, รอ Discord พร้อมปุ่มยกเลิก, ไม่สำเร็จพร้อมปุ่มลองใหม่ ข้อความสถานะกับปุ่มสลับกันอยู่ที่เดิม และ focus ของคีย์บอร์ดย้ายตามไปด้วย
  - **ไม่มีช่องว่าง:** แต่ละแถวมีภาพชุดเดิมสามรอบ และเลื่อนไปหนึ่งในสาม ภาพจึงห้ามแคบกว่า 6.25vw ปกติภาพสูงตามพื้นที่ที่เหลือจากข้อความ แต่ไม่ต่ำกว่า 96px
  - ปุ่มขนาด 44px บนภาพใช้หยุดภาพ ชี้เมาส์ค้างแล้วภาพหยุดชั่วคราว ถ้าตั้งลดการเคลื่อนไหว ภาพจะอยู่นิ่งและไม่มีปุ่มนี้
  - **ภาพไม่ได้อยู่ใน repo นี้** เพราะ repo เป็นสาธารณะ และภาพเป็นงานของศิลปินคนอื่น ใช้ได้แค่ส่วนตัวในวง LAN ก่อน build ให้ก๊อป `art-01.jpg` ถึง `art-16.jpg` ไปไว้ที่ `apps/dashboard/public/art/` (git ไม่ติดตาม) จุดครอปของแต่ละภาพอยู่ใน `apps/dashboard/src/lib/art.ts` ถ้า build โดยมีภาพไม่ครบสิบหกใบ หน้านี้จะแสดง Bot Avatar ปกเพลงจะแสดงลายเรียบ และหน้าเว็บจะไม่ขอไฟล์ภาพเลย
- **สถานะบอท:** เป็นการ์ดบน Home ที่ขึ้นเฉพาะตอนมีปัญหา (บอทออฟไลน์ หรือต่อไม่ติดเกิน 5 วินาที) ถ้าบอทปกติดีจะไม่กินที่เลย
- **หน้า player ของ guild:** สองคอลัมน์ `minmax(0,7fr) minmax(0,5fr)` ฝั่งซ้ายเป็นเวที Now Playing (รัศมี 28, ปก ≥ 240px, มี Aurora อยู่ข้างหลัง) ฝั่งขวาเป็นแท็บ Queue / Search / History ปุ่มควบคุมการเล่นห้ามอยู่ในกล่องที่ scroll ได้
- grid ใช้ track แบบ `minmax(0, …)` ทุกครั้ง และลูกของ grid ใส่ `min-width: 0` overflow ที่อยู่ติดกับของ sticky ใช้ `clip` ห้ามใช้ `hidden`

## 5. แผนที่ component

component ที่เราสร้างเอง (สไตล์ Strata):

| Component | รูปแบบ |
|---|---|
| `Button` | pill สูง 44px (ghost 40, ใหญ่ 56, ไอคอนวงกลม 36) ปุ่มหลักเติมหมึก กดแล้ว `translateY(1px)` |
| `Pill` | ตัวเดียวใช้ทั้งแท็บ, chip, segmented, ตัวกรอง มีขนาด sm/md สถานะเลือกดูจาก `aria-selected`/`aria-pressed` แล้วเติมหมึก |
| `Field` | ช่องกรอกแบบ pill สูง 48px พื้น surface ชี้แล้วขอบเป็น `--ink-3` |
| `Slider` | range ของเบราว์เซอร์ ราง 4px แถบเติมสีเน้นผ่าน `--p` ปุ่มจับ 24px (เลื่อนเวลา, เสียง) |
| `Row` | แถวคั่นเส้นบาง ใช้กับคิว, ประวัติ, ผลค้นหา เข้าฉากแบบ `row` (360 ms, จาก −6px) |
| `Cover` | ภาพของเพลง ใช้ปกจริงก่อน ถ้าไม่มีหรือโหลดไม่ขึ้นใช้ภาพแทนจากชุดภาพของหน้าเข้าสู่ระบบ เพลงเดิมได้ภาพเดิมเสมอ ถ้าไม่มีชุดภาพใช้ลายเส้นสีหมึก ไม่มีตัวอักษรและไม่มีสี ใช้แสดงผลอย่างเดียว ไม่บันทึกเป็นปกของเพลง |
| `Badge` | pill ตัว mono 0.6875rem สีสถานะได้จากขอบ 55 % / ตัวอักษร 80 % ชุดสถานะปิดตายไว้ที่ `live idle offline ok warn danger` |
| `Card` | r3, พื้น surface, เส้น 1px, ไม่มีเงา |
| `Dialog` / `Sheet` | ใช้ `<dialog>` เข้าฉาก 200 ms y 8→0, scale .98→1 ม่านดำ 45 % sheet เลื่อนจากขวา 300 ms กว้าง `min(92vw, 380px)` |
| `Toast` | 240 ms y 8, scale .98 พื้น surface, r2, เงาแบบเมนู, `aria-live="polite"` |
| `Chart` | แท่ง HTML/CSS เริ่มที่ศูนย์ เขียนค่ากำกับ มี `<table>` ซ่อนไว้ให้ screen reader |

component ที่รับมา (`bot-avatars` กับ `thinking-orbs` เป็นแพ็กเกจ npm ส่วนที่เหลือคัดลอกมาไว้ใน `apps/dashboard/src/components/vendor/` ทุกตัวคงไว้ตามที่ได้มา แต่ map สีเข้า token ของ Strata ผ่านตัวแปร CSS ของมันเอง):

| Component | ใช้ตรงไหนใน Narze |
|---|---|
| `BotAvatar` (`bot-avatars`) | ตัวตนของบอท (ไม่ใช่ของเซิร์ฟเวอร์) ทั้งมุมของ Now Playing, หน้าว่าง/หน้าพัง/หน้าออฟไลน์, หน้าเข้าสู่ระบบตอนไม่มีชุดภาพ และรายชื่อ node ในหน้า admin สถานะ: กำลังเล่น → `working`; หยุด/ว่าง/ค้างห้องแบบ 24/7 → `default`; ออฟไลน์/หลุด → `sleeping` แต่ละ guild แต่งตัว avatar ได้เอง (รูปทรง, หมวก, แว่น, หูฟัง, โบว์, สีเครื่องประดับ) ในหน้า Guild Settings |
| `GuildIcon` (ของแอป) | ตัวตนของเซิร์ฟเวอร์ในทุกรายการเซิร์ฟเวอร์ (sidebar, รายการหน้าแรก, หน้าต่างเลือกเซิร์ฟเวอร์, เซสชัน, admin) ใช้รูป Discord ของ guild เป็นสี่เหลี่ยมมุมโค้ง รัศมี ¼ ของขนาด ถ้าไม่มีรูปหรือ CDN โหลดไม่ขึ้นใช้ตัวอักษรแรกแทน (#170) |
| `ThinkingOrb` (`thinking-orbs`) | ใช้แทน spinner ทุกตัวตอนรอขั้นตอนที่ไปคุยกับข้างนอก `searching` (ค้นหา), `connecting` (เข้าห้องเสียง / แปลง URL), `weaving` (นำเข้า playlist), `listening` (กำลังฟังคำสั่งเสียง), `composing` (สร้างเพลงแนะนำ autoplay) ขนาด 20px ในบรรทัด และ 64px ใน sheet |
| `LatticeLoader` | งานที่จับเวลาและมีผลลัพธ์ เช่น นำเข้า playlist, กู้คิว, ต่อใหม่ แสดงเวลาที่ผ่านไปแล้วจบด้วยเครื่องหมายสำเร็จหรือพลาด |
| `BranchedMenu` | รายการเซิร์ฟเวอร์ในเมนูซ้าย (#185) ส่วนหน้าหลักรอบ ๆ เป็นแถวธรรมดา |
| `BellToggle` | ปุ่ม "แจ้งเตือนฉัน" สำหรับประกาศเพลงที่เล่นอยู่ แยกตาม guild (ใช้การแจ้งเตือนของเบราว์เซอร์) |
| `PulseHeart` | กดถูกใจเพลง (ไหลเข้า playlist Liked) ตัวเลขคือยอดถูกใจทั้งเซิร์ฟเวอร์ |
| `SquishSwitch` | สวิตช์ตั้งค่า guild (24/7, autoplay, ประกาศเพลง) ปรับขนาดเป็น 38×22 ให้ตรงกับ Strata |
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
