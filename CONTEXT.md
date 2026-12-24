<!-- lang:en -->
# Narze v7 — System Context

Glossary for the whole repo (single-context). When a term appears in **bold**, use it exactly — in identifiers, issue titles, test names and PRs. The full behavioural spec inherited from v5 is `docs/research/v5-feature-inventory.md`; ADRs live in `docs/adr/`.

## Processes

**Bot** — `apps/bot`. The discord.js + `lavalink-client` process. Pure music engine: slash commands, voice, the **Player**, now-playing messages, **Queue Snapshot**. Works with or without the **Backend** (ADR-0003). _Avoid_: server, worker.

**Backend** — `apps/backend`. The NestJS process. Verifies identity, enforces **Control Permission** and admin roles, serves REST for reads, relays commands to the **Bot** over Redis and fans **Player State** out to the **Dashboard** over Socket.io (ADR-0001, ADR-0002). Owns the **Hot Cache**. Optional for playback. _Avoid_: API server, gateway (gateway is a NestJS class, not a process).

**Dashboard** — `apps/dashboard`. The Next.js web app. Talks only to the **Backend** (REST + Socket.io) and to Supabase Auth. Never calls the **Bot** directly. _Avoid_: frontend, web panel.

**Connected Mode / Standalone Mode** — how the **Bot** runs depending on whether Redis is reachable at startup (ADR-0003). Playback works in both; only Connected Mode syncs the **Dashboard**. Together they are the Bot's **Runtime Mode** (`RuntimeMode` in code).

## Music

**Guild** — a Discord server. Every piece of state (player, queue, settings, sessions) is scoped by `guildId`.

**Player** — the **Bot**'s audio session in one **Guild**; at most one per Guild. **Active Player** has a current track or queued tracks; **Idle Player** holds the voice connection with nothing playing because **24/7** is on.

**24/7** — guild flag that keeps the **Bot** in voice after the queue ends. Without it the Bot leaves on queue end.

**Queue** — the ordered list of upcoming tracks owned by the **Player**. Source of truth for order. Every mutation increments the **Queue Revision**.

**Queue Revision** — monotonic integer per **Guild**, bumped by every queue mutation and carried on every queue event so clients can drop stale or out-of-order updates and refetch on a gap.

**Play Now** — starting a song at once in place of the current one, which is the **Cut Song**; the **Queue** keeps its order (`/skipplay`, and "เล่นเลย" on a **Catalog** search result, #191). With the Queue looping, the Cut Song goes to its end as in any skip. **Undo** brings the Cut Song back where it was and drops the song that cut it. The **Bot** remembers one Cut Song per **Player**, in memory only (not in the **Queue Snapshot**), and gives the undo id only to whoever pressed. Undo works once, and is refused when another song plays by then or the Queue changed. When the song that cut it cannot be loaded, the Cut Song comes back by itself if nothing was queued; otherwise the next song plays and Undo still works.

**Queue Snapshot** — local JSON file per **Guild** the **Bot** writes on every published change, every 10 s and on shutdown (queue, current track, position, volume, loop, **24/7**, voice and text channel, whether an **Operator Console** session is silent; tracks keep Lavalink's `encoded`, so they play again without a new search). Default location `.data/queue-snapshots/` (`QUEUE_SNAPSHOT_DIR`). Restored ~5 s after the Lavalink node is up (**Queue Recovery**, when the **Bot** itself restarted), cleared when the **Player** is destroyed (queue end without 24/7, `/leave`, kicked). Not stored in Redis or Supabase, so it works in both modes. A hard kill restores the last write, at most ~10 s old. When only Lavalink restarts, the **Player** stays in the Bot (#209): its song stands still, the **Player State** says `recovering`, commands answer that the Bot is not ready, and the song goes on where it was as soon as the node is back, however long that takes.

**Player State** — the published snapshot: current track, position + sync time, paused, volume, loop mode, **24/7**, queue, **Queue Revision**, voice channel. **Invalid Player State** = a snapshot with malformed track identity (missing uri, source or requester); it is never published.

**Requester** — the Discord user who added a track (from Discord or the Dashboard). Required on every track.

**Track Resolution** — turning a query or URL into playable tracks: Spotify search by default (market TH, mirrored to YouTube by ISRC then title), YouTube / YouTube Music, playlist URLs (every track carries its playlist, 1-based; a YouTube Mix is `สถานีวิทยุ…`), and, for a Spotify track link the node cannot load, the same song on YouTube Music (two of title, artist and length must agree; never one that only shares its name). Also each track's picture (music vs video, upgraded thumbnails) and the embed author icon. The Bot's own lookups and autocomplete are cached in-process with the spec's TTLs, so they work in both Runtime Modes.

**Music Channel** — optional text channel per **Guild** where now-playing and recovery notices go.

**Guild Settings** — per-**Guild** settings in Supabase (`guild_settings`, #106): the **Bot Owner**, the **Music Channel** and the **Bot Avatar** outfit. The **Bot** creates the row when it joins and reads it directly in both Runtime Modes; the **Dashboard** changes them through the **Backend**, and only the **Server Owner** or the **Bot Owner** may. Kept after the Bot leaves.

**Now-Playing Notice** — the embed the **Bot** posts when a track starts; suppressed for the cases listed in the spec (first `/play` track, skipplay, play-next immediate, loop repeats, terminal playback).

## People and permission

**View Permission** — any member of the **Guild** may view its **Player State**.

**Control Permission** — the right to change playback, evaluated server-side in this order: **Server Owner** → **Bot Owner** → (no Player: member in any voice channel) → (Player exists: member in the Bot's voice channel). The reason string is shown to the user.

**Server Owner** — the Discord guild owner, as the **Bot** reports it now (`bot:guild-owners`, #141); the sign-in snapshot only for a guild the Bot has not reported. **Bot Owner** — the user who invited the Bot (audit log), stored in guild settings; falls back to the Server Owner.

**Admin / Developer** — Dashboard roles from the **Admin Whitelist** (`admin_whitelist` in Supabase, keyed by Discord ID, #110), enforced by the **Backend**: one guard on every `/api/admin` route, the same role check before a tab joins the admin socket rooms (stats, and the live log), and removal from the whitelist takes the user's open tabs out of those rooms at once. Both reach the admin area (stats, the Bot's live log); only a Developer manages the whitelist. `NARZE_DEVELOPER_IDS` (env) are always Developers: the way in on a fresh database, not changeable from the Dashboard.

**Admin Query** — a question the **Backend** asks the **Bot** for the admin area over Redis (`bot:admin-queries` → `bot:admin-results`, answered by id, #111): the guild list, one guild, its readable channels, the last 50 messages of a channel, and restart / shutdown. Only the Bot holds the Discord token (ADR-0003), so Discord data never comes from the Backend directly; the Backend caches the answers. Restart exits 75 and shutdown exits 0; `bun run start:supervised` (apps/bot) starts the Bot again only after a restart.

**Operator Console** — the prompt on the **Bot** process's own terminal (#112, spec #119): `play`, `stop`, `skip`, `leave`, `status`, `list`, `find`, `help`, `clear`, `exit`, with guilds and channels by ID or name. Its playback is **silent**: the Player posts nothing to Discord for the rest of its session, even after a restart. It needs only Discord and Lavalink, so it works in both **Runtime Modes**; with no terminal on stdin it stays off.

**Mutual Guild** — a **Guild** both the signed-in user and the **Bot** are in: the user's guild snapshot (taken from Discord at sign-in, `public.user_guilds`) intersected with the Bot's guild set in Redis. The Dashboard lists only these. All rooms (`/rooms`, #199) shows those with a current song, paused included: the **Backend** answers `GET /api/me/playing` from the **Hot Cache** for the caller's own Mutual Guilds, an Admin's too, and **Player State** events keep the list live.

**Current Guild** — the one **Mutual Guild** a Dashboard tab acts on (#186): every page shows its name, a song added from Search, Liked or History goes there, and the playing bar and the Queue on every page are its **Player**'s (#187). Opening a Guild's page sets it; so does the server list: the left menu, or on a phone the server name in the top bar. A row of that list shows the title of the Guild's current song, which the Bot sends in its Player summary (`title`, #207). Each tab keeps its own across reloads (`sessionStorage`), and a new tab starts from the browser's last one (`narze.lastGuild`). Signing in from the root page opens the Guild where the user is in a voice channel (`inVoice` in the Guild summary), else the Current Guild (#193). A remembered Guild that is no longer a Mutual Guild counts as none; then the first song added asks for one, once, showing per Guild whether the user may play and why not.

**Permission Badge** — the one-word summary of **Control Permission** on a server-list row: `owner` · `in-voice` (in the Bot's voice channel) · `can-play` (no Player yet, member in voice) · `view-only`. Computed by `controlPermission()` in `packages/shared`.

**Presence** — whether a user has at least one Dashboard tab open. Each signed-in socket counts one tab (Redis `presence:tabs`); the user turns active on the first and inactive when the last closes (`users.active`). Reset on Backend start.

**Acting User** — the signed-in user a Dashboard command runs as. Taken from the verified token, never from the request; carried to the **Bot** with every command and recorded as the **Requester** of web-added tracks (ADR-0008).

**Voice-Channel Picker** — the Dashboard dialog where a **Server Owner** or **Bot Owner** with no **Player** chooses the voice channel the Bot joins; lists only channels every member can see, with who is in them, live. Other members start playback in their own channel.

## History

**Listening Session** — one per **Guild**, from the first track until the Bot leaves voice (#108). After a Bot restart a new one starts with the song that Queue Recovery brings back, which it does not record again: the ended session has it (#212). An ended session without songs is not listed. Records every started track with its **Requester**, and every participant: the non-bot members in the Bot's voice channel at each track start plus remote requesters. Only participants can see a session or receive its events (`session:update`, `session:end`). Each started track is its own row (`listening_session_tracks`, #194), which also records whether every member could see the voice channel at that moment (unknown for tracks from before #194, or when the Bot could not look the channel up); that flag is never sent to the Dashboard. The **Bot** saves every change to Supabase as it happens, and tries a failed save again within 5 minutes or with the next song (#195); a local file (`listening-sessions.json` in `HISTORY_DIR`) holds the summary of each open session and the tracks not saved yet. A restart ends the sessions left active, with the restart time.

**Guild Songs** — the songs played in a **Guild**, newest first, for any of its members (#195, #197): the empty **Queue**'s recent songs and the History page's timeline. Read from the Listening Session's song rows, one entry per play. Left out: songs whose voice channel was hidden or unknown when they started, and songs from before this existed (`guild_songs_start`). The same rows give the server's top-played list on Search and each person's most-played song in the voice channel (#196; nobody, when the channel is hidden from any role or person), never **Likes** or **Play History**. The rules live in SQL (the `guild_songs` view and its functions), so what is left out never reaches the **Backend**. _Avoid_: Play History (counts, no person or channel).

**Song Sharing** — a user's own setting, on by default (`song_sharing`, #195). Off: their **Guild Songs** stay, old ones too, but without their id, name and picture, and their most-played song is not shown. It does not change the **Requester** shown on the current and queued tracks, or a Listening Session, which only its participants see.

**Play History** — play counts per guild-user, per user and per guild (`play_history`, #108), keyed by `trackKey(title, author)` (v5's base64 id) so one song from two sources counts once, with `isMusic`/`isVideo`. Every track start counts, in hidden voice channels too, so only the user's own list (Search, before anything is typed, #185) and the admin pages read it. A server's list for its members comes from **Guild Songs** (#195).

**Like** — a user marking a track (the heart on Now Playing, the **Queue**, the **Catalog** and the **Library**); liked tracks form the user's Liked playlist, newest first (`likes`, #107).

**Library** — a user's own playlists and their Likes (#107), in Supabase (`playlists`, `playlist_tracks`, `likes`), shown together on the Liked page (`/library`, #185); each user reads and changes only their own, and another user's playlist answers as not found. A playlist is created empty or imported from a Spotify or YouTube playlist link (preview first, then saved under a name the user picks). A change pushes `library:update` to every tab the user has open. Play all uses the source playlist's link when it has one.

## Cross-cutting

**Catalog** — the Dashboard's browse side (#105): search in four source modes (Spotify Web API by default, Spotify through Lavalink, YouTube, YouTube Music), a best match shown first in a large card (#190), and artist, album and YouTube channel pages. A song from the Catalog goes to the **Current Guild**, at the end of the **Queue** or right after the current song; the best match can also **Play Now**. The Backend asks Lavalink's REST API for tracks (ADR-0009).

**Chart** — a ranked list of songs on the Search page, before anything is typed (#109, #185): Apple Music "Top Songs" for Thailand and the United States (ADR-0010), refreshed every 3 days. Rank movement is measured against the previous update. When the source is down the last copy is shown marked as such; with none, the Dashboard says the chart cannot load. A chart song plays like a typed `title artist`.

**Hot Cache** — the two-tier read cache: an in-process LRU in the **Backend** in front of Redis. Holds **Player State** snapshots, search results and metadata with the TTLs from the spec. Never authoritative. The **Bot**'s own lookups (autocomplete, YouTube categories, Spotify artists) use a separate in-process cache with the same TTLs, because the Bot runs without the Backend (ADR-0003).

**Bot Avatar** — the per-Guild plush character (`bot-avatars`) whose state mirrors the **Player** (`working` playing · `default` idle · `sleeping` offline). Its outfit is a guild setting.

**Voice Command** — a spoken instruction captured in the **Dashboard** (Web Speech API, `th-TH`/`en-US`) and mapped to the same player actions as buttons. Not a Discord voice feature.

**Mood** — colour sampled from the picture the current track shows (its artwork, or its stand-in); drives the glow behind the song and the wash of the voice sheet only.

## Relationships

```
Dashboard ──REST/Socket.io──▶ Backend ──Redis pub/sub──▶ Bot ──▶ Lavalink
                                 │                        │
                                 └──── Supabase ◀─────────┘ (source of truth)
```
<!-- lang:end -->

<!-- lang:th -->
# Narze v7 — System Context

อภิธานศัพท์ของทั้ง repo (แบบ single-context) คำที่เป็น **ตัวหนา** ต้องใช้ตามนี้ทุกตัวอักษร ทั้งใน identifier, ชื่อ issue, ชื่อ test และ PR สเปกพฤติกรรมฉบับเต็มที่รับมาจาก v5 อยู่ที่ `docs/research/v5-feature-inventory.md` ส่วน ADR อยู่ใน `docs/adr/`

## Process

**Bot** — `apps/bot` คือ process ของ discord.js + `lavalink-client` เป็นเครื่องเล่นเพลงล้วน ๆ ดูแล slash command, เสียง, **Player**, ข้อความเพลงที่กำลังเล่น และ **Queue Snapshot** ทำงานได้ทั้งมีและไม่มี **Backend** (ADR-0003) _เลี่ยงคำว่า_: server, worker

**Backend** — `apps/backend` คือ process ของ NestJS ทำหน้าที่ยืนยันตัวตน, บังคับ **Control Permission** และสิทธิ์ admin, ให้บริการ REST สำหรับอ่านข้อมูล, ส่งต่อคำสั่งไป **Bot** ผ่าน Redis และกระจาย **Player State** ไป **Dashboard** ผ่าน Socket.io (ADR-0001, ADR-0002) เป็นเจ้าของ **Hot Cache** ส่วนการเล่นเพลงไม่ต้องพึ่ง Backend _เลี่ยงคำว่า_: API server, gateway (gateway เป็นคลาสของ NestJS ไม่ใช่ process)

**Dashboard** — `apps/dashboard` คือเว็บแอป Next.js คุยกับ **Backend** (REST + Socket.io) และ Supabase Auth เท่านั้น ไม่เรียก **Bot** ตรง ๆ _เลี่ยงคำว่า_: frontend, web panel

**Connected Mode / Standalone Mode** — โหมดการทำงานของ **Bot** ตามว่าตอนเริ่มต่อ Redis ได้หรือไม่ (ADR-0003) เล่นเพลงได้ทั้งสองโหมด แต่มีแค่ Connected Mode ที่ซิงก์กับ **Dashboard** สองโหมดนี้รวมกันเรียกว่า **Runtime Mode** ของ Bot (`RuntimeMode` ในโค้ด)

## เพลง

**Guild** — เซิร์ฟเวอร์ Discord หนึ่งตัว state ทุกชิ้น (player, คิว, การตั้งค่า, session) แยกกันด้วย `guildId`

**Player** — session เสียงของ **Bot** ในหนึ่ง **Guild** มีได้มากสุดหนึ่งตัวต่อ Guild **Active Player** คือมีเพลงที่กำลังเล่นหรือเพลงในคิว **Idle Player** คือยังค้างอยู่ในห้องเสียงโดยไม่มีอะไรเล่น เพราะเปิด **24/7** ไว้

**24/7** — ค่าตั้งของ guild ที่ให้ **Bot** อยู่ในห้องเสียงต่อหลังคิวหมด ถ้าไม่เปิด Bot จะออกจากห้องทันทีที่คิวหมด

**Queue** — รายการเพลงถัดไปตามลำดับที่ **Player** เป็นเจ้าของ ลำดับยึดตามนี้ การแก้คิวทุกครั้งจะเพิ่ม **Queue Revision**

**Queue Revision** — ตัวเลขที่เพิ่มขึ้นอย่างเดียวต่อ **Guild** เพิ่มทุกครั้งที่แก้คิว และแนบไปกับทุก event ของคิว ให้ฝั่ง client ทิ้งข้อมูลเก่าหรือที่มาผิดลำดับได้ และดึงใหม่ทั้งชุดเมื่อเลขกระโดด

**Play Now** — การเริ่มเพลงทันทีแทนเพลงปัจจุบัน เพลงที่ถูกแทนเรียกว่า **Cut Song** ส่วน **Queue** ยังเรียงเหมือนเดิม (`/skipplay` และปุ่ม "เล่นเลย" ในผลค้นหาของ **Catalog**, #191) ถ้าวนทั้งคิวอยู่ Cut Song จะไปต่อท้ายคิวเหมือนการข้ามเพลงทั่วไป **Undo** พา Cut Song กลับมาที่ตำแหน่งเดิม และทิ้งเพลงที่มาแทน **Bot** จำ Cut Song ได้หนึ่งเพลงต่อ **Player** ในหน่วยความจำเท่านั้น (ไม่อยู่ใน **Queue Snapshot**) และให้ id สำหรับ Undo เฉพาะคนที่กด ใช้ได้ครั้งเดียว และจะถูกปฏิเสธถ้าตอนนั้นเป็นเพลงอื่นแล้วหรือคิวเปลี่ยนไป ถ้าเพลงที่มาแทนโหลดไม่ได้และไม่มีเพลงรออยู่ Cut Song จะกลับมาเอง แต่ถ้ามีเพลงรออยู่ เพลงถัดไปจะเล่นต่อ และยังกด Undo ได้

**Queue Snapshot** — ไฟล์ JSON ในเครื่องหนึ่งไฟล์ต่อ **Guild** ที่ **Bot** เขียนทุกครั้งที่ publish การเปลี่ยนแปลง ทุก 10 วินาที และตอนปิด (คิว, เพลงปัจจุบัน, ตำแหน่ง, ระดับเสียง, ลูป, **24/7**, ห้องเสียงและห้องข้อความ เพลงเก็บ `encoded` ของ Lavalink ไว้ จึงเล่นซ้ำได้โดยไม่ต้องค้นใหม่) ที่เก็บเริ่มต้นคือ `.data/queue-snapshots/` (`QUEUE_SNAPSHOT_DIR`) กู้คืนประมาณ 5 วินาทีหลัง node ของ Lavalink พร้อม (**Queue Recovery** เมื่อตัว **Bot** เอง restart) และลบทิ้งเมื่อ **Player** ถูกทำลาย (คิวหมดโดยไม่เปิด 24/7, `/leave` หรือถูกเตะออก) ไม่เก็บใน Redis หรือ Supabase จึงใช้ได้ทั้งสองโหมด ถ้าถูก kill ฉับพลันจะได้สิ่งที่เขียนไว้ครั้งล่าสุด เก่าไม่เกินประมาณ 10 วินาที ถ้า restart แค่ Lavalink **Player** ยังอยู่ใน Bot (#209) เพลงจะหยุดอยู่กับที่ **Player State** บอกว่า `recovering` คำสั่งต่าง ๆ ตอบว่าบอทยังไม่พร้อม และเพลงเล่นต่อจากที่เดิมทันทีที่ node กลับมา ไม่ว่าจะหายไปนานแค่ไหน

**Player State** — snapshot ที่ประกาศออกไป ได้แก่ เพลงปัจจุบัน, ตำแหน่งพร้อมเวลาที่ซิงก์, หยุดอยู่หรือไม่, ระดับเสียง, โหมดวน, **24/7**, คิว, **Queue Revision** และห้องเสียง **Invalid Player State** คือ snapshot ที่ข้อมูลระบุตัวเพลงเสีย (ไม่มี uri, source หรือ requester) จะไม่ถูกประกาศเด็ดขาด

**Requester** — ผู้ใช้ Discord ที่เพิ่มเพลงนั้น (จาก Discord หรือ Dashboard) ทุกเพลงต้องมี

**Track Resolution** — การแปลงคำค้นหรือ URL เป็นเพลงที่เล่นได้ ค่าเริ่มต้นค้นใน Spotify (ตลาด TH แล้วหาคู่ใน YouTube ด้วย ISRC ก่อน ตามด้วยชื่อเพลง) รองรับ YouTube / YouTube Music, URL ของ playlist (ทุกเพลงจำว่ามาจาก playlist ไหน นับลำดับจาก 1 ส่วน YouTube Mix ใช้ชื่อ `สถานีวิทยุ…`) และถ้า node โหลดลิงก์เพลงของ Spotify ไม่ได้ จะหาเพลงเดียวกันบน YouTube Music (ชื่อเพลง ศิลปิน และความยาวต้องตรงกันสองในสาม ไม่เอาเพลงที่แค่ชื่อเหมือน) รวมถึงภาพของแต่ละเพลง (แยกเพลงกับวิดีโอ และอัปเกรดภาพปก) และไอคอนผู้เขียนใน embed การค้นข้อมูลและ autocomplete ของ Bot ใช้ cache ใน process ตาม TTL ในสเปก จึงทำงานได้ทั้งสองโหมด

**Music Channel** — ช่องข้อความที่เลือกได้ต่อ **Guild** สำหรับประกาศเพลงที่เล่นและแจ้งการกู้คิว

**Guild Settings** — ค่าตั้งของแต่ละ **Guild** ที่เก็บใน Supabase (`guild_settings`, #106) ได้แก่ **Bot Owner**, **Music Channel** และชุดของ **Bot Avatar** **Bot** สร้างแถวนี้ตอนเข้าเซิร์ฟเวอร์ และอ่านเองโดยตรงได้ทั้งสอง Runtime Mode ส่วน **Dashboard** แก้ผ่าน **Backend** และแก้ได้เฉพาะ **Server Owner** หรือ **Bot Owner** เท่านั้น ค่าตั้งยังอยู่แม้ Bot ออกจากเซิร์ฟเวอร์แล้ว

**Now-Playing Notice** — embed ที่ **Bot** โพสต์ตอนเพลงเริ่ม และจะไม่โพสต์ในกรณีที่สเปกระบุ (เพลงแรกของ `/play`, skipplay, play-next ที่เล่นทันที, เพลงวนซ้ำ, เพลงที่สั่งจาก terminal)

## คนและสิทธิ์

**View Permission** — สมาชิกทุกคนใน **Guild** ดู **Player State** ของ guild นั้นได้

**Control Permission** — สิทธิ์เปลี่ยนการเล่น ตรวจที่ฝั่ง server ตามลำดับนี้ **Server Owner** → **Bot Owner** → (ไม่มี Player: สมาชิกที่อยู่ห้องเสียงใดก็ได้) → (มี Player แล้ว: สมาชิกที่อยู่ห้องเสียงเดียวกับ Bot) และแสดงข้อความเหตุผลให้ผู้ใช้เห็น

**Server Owner** — เจ้าของ guild ใน Discord ตามที่ **Bot** รายงานตอนนี้ (`bot:guild-owners`, #141) ใช้ snapshot ตอน login เฉพาะ guild ที่ Bot ยังไม่ได้รายงาน **Bot Owner** — คนที่เชิญ Bot เข้ามา (ดูจาก audit log) เก็บไว้ในค่าตั้งของ guild ถ้าหาไม่เจอใช้ Server Owner แทน

**Admin / Developer** — บทบาทใน Dashboard จาก **Admin Whitelist** (`admin_whitelist` ใน Supabase ใช้ Discord ID เป็นกุญแจ, #110) **Backend** เป็นผู้บังคับใช้ ด้วย guard ตัวเดียวที่ครอบทุก route ใต้ `/api/admin` ใช้การตรวจบทบาทแบบเดียวกันก่อนให้แท็บเข้าห้อง socket ของ admin (สถิติ กับ log สด) และพอถอดใครออกจาก whitelist แท็บที่เปิดอยู่ของคนนั้นก็หลุดจากห้องทันที ทั้งสองบทบาทเข้าหน้า admin ได้ (สถิติ, log สดของ Bot) แต่เฉพาะ Developer ที่จัดการ whitelist ได้ ส่วน `NARZE_DEVELOPER_IDS` (env) เป็น Developer เสมอ เป็นทางเดียวที่จะเข้าได้เมื่อฐานข้อมูลยังว่าง และแก้จาก Dashboard ไม่ได้

**Admin Query** — คำถามที่ **Backend** ถาม **Bot** เพื่อใช้ในหน้าแอดมิน ส่งผ่าน Redis (`bot:admin-queries` → `bot:admin-results` ตอบกลับตาม id, #111) ได้แก่ รายชื่อ guild, ข้อมูล guild เดียว, ช่องที่อ่านได้, 50 ข้อความล่าสุดของช่อง และ restart / shutdown มีแค่ Bot ที่ถือ token ของ Discord (ADR-0003) ข้อมูลจาก Discord จึงไม่เคยมาจาก Backend โดยตรง ฝั่ง Backend cache คำตอบไว้ restart ออกด้วยรหัส 75 ส่วน shutdown ออกด้วยรหัส 0 ถ้ารันด้วย `bun run start:supervised` (apps/bot) Bot จะเปิดใหม่เองเฉพาะหลัง restart

**Operator Console** — prompt บน terminal ของ process **Bot** เอง (#112, spec #119) มีคำสั่ง `play`, `stop`, `skip`, `leave`, `status`, `list`, `find`, `help`, `clear`, `exit` ใส่ guild และช่องได้ทั้ง ID และชื่อ การเล่นจาก console เป็นแบบ **เงียบ** คือ Player จะไม่โพสต์อะไรลง Discord จนจบ session แม้ Bot จะ restart ไปแล้ว ใช้แค่ Discord กับ Lavalink จึงทำงานได้ในทั้งสอง **Runtime Mode** ถ้า stdin ไม่ใช่ terminal console จะไม่เปิด

**Mutual Guild** — **Guild** ที่ทั้งผู้ใช้ที่ login อยู่และ **Bot** อยู่ด้วยกัน คือ snapshot รายชื่อ guild ของผู้ใช้ (ดึงจาก Discord ตอน login เก็บใน `public.user_guilds`) ตัดกับชุด guild ของ Bot ใน Redis Dashboard แสดงเฉพาะ guild กลุ่มนี้ หน้ารวมห้อง (`/rooms`, #199) แสดง Guild เหล่านี้ที่มีเพลงอยู่ รวมที่พักไว้ โดย **Backend** ตอบ `GET /api/me/playing` จาก **Hot Cache** เฉพาะ Mutual Guild ของผู้เรียกเอง Admin ก็เช่นกัน แล้ว event ของ **Player State** ทำให้รายการเป็นปัจจุบันเสมอ

**Current Guild** — **Mutual Guild** หนึ่งเดียวที่แท็บของ Dashboard สั่งงานอยู่ (#186) ทุกหน้าแสดงชื่อ เพลงที่เพิ่มจากหน้าค้นหา ที่ถูกใจ หรือประวัติจะไปที่นั่น และแถบเพลงกับ Queue ในทุกหน้าก็เป็นของ **Player** ใน Guild นี้ (#187) ตั้งค่าได้ด้วยการเปิดหน้าของ Guild, เลือกจากรายการเซิร์ฟเวอร์ คือเมนูซ้าย หรือชื่อเซิร์ฟเวอร์ในแถบบนบนโทรศัพท์ แถวในรายการนี้แสดงชื่อเพลงที่ Guild เล่นอยู่ ซึ่ง Bot ส่งมาในข้อมูลสรุปของ Player (`title`, #207) แต่ละแท็บจำของตัวเองแม้โหลดหน้าใหม่ (`sessionStorage`) แท็บใหม่เริ่มจาก Guild ล่าสุดของเบราว์เซอร์ (`narze.lastGuild`) เข้าสู่ระบบจากหน้าแรกแล้วจะเปิด Guild ที่ผู้ใช้อยู่ในห้องเสียง (`inVoice` ในข้อมูลสรุปของ Guild) ถ้าไม่ได้อยู่ห้องไหนจะเปิด Current Guild (#193) ถ้า Guild ที่จำไว้ไม่ใช่ Mutual Guild แล้ว ถือว่าไม่มี และจะถามให้เลือกครั้งเดียวตอนเพิ่มเพลงแรก โดยบอกว่าเล่นใน Guild ไหนได้บ้าง และถ้าไม่ได้เป็นเพราะอะไร

**Permission Badge** — คำเดียวที่สรุป **Control Permission** บนแถวของรายการเซิร์ฟเวอร์: `owner` · `in-voice` (อยู่ห้องเสียงเดียวกับ Bot) · `can-play` (ยังไม่มี Player และผู้ใช้อยู่ในห้องเสียง) · `view-only` คำนวณโดย `controlPermission()` ใน `packages/shared`

**Presence** — ผู้ใช้เปิดแท็บ Dashboard อยู่อย่างน้อยหนึ่งแท็บหรือไม่ ทุก socket ที่ login แล้วนับเป็นหนึ่งแท็บ (Redis `presence:tabs`) ผู้ใช้เป็น active ตอนแท็บแรกเปิด และกลับเป็นไม่ active ตอนแท็บสุดท้ายปิด (`users.active`) ล้างค่าทุกครั้งที่ Backend เริ่มทำงาน

**Acting User** — ผู้ใช้ที่ login อยู่ซึ่งเป็นเจ้าของคำสั่งจาก Dashboard ได้มาจาก token ที่ตรวจแล้วเท่านั้น ไม่ใช่จากคำขอ ถูกส่งไปพร้อมทุกคำสั่งถึง **Bot** และบันทึกเป็น **Requester** ของเพลงที่เพิ่มจากเว็บ (ADR-0008)

**Voice-Channel Picker** — กล่องใน Dashboard ที่ **Server Owner** หรือ **Bot Owner** ใช้เลือกห้องเสียงให้บอทเข้าเมื่อยังไม่มี **Player** แสดงเฉพาะห้องที่สมาชิกทุกคนมองเห็น พร้อมรายชื่อคนในห้องแบบสด ส่วนสมาชิกคนอื่นเริ่มเล่นได้ในห้องของตัวเองเท่านั้น

## ประวัติ

**Listening Session** — มีหนึ่งตัวต่อ **Guild** เริ่มที่เพลงแรกและจบเมื่อ Bot ออกจากห้องเสียง (#108) หลัง Bot restart จะเริ่มตัวใหม่ที่เพลงที่ Queue Recovery เอากลับมา โดยไม่จดเพลงนั้นซ้ำ เพราะ session ที่จบไปมีอยู่แล้ว (#212) และ session ที่จบแล้วโดยไม่มีเพลงจะไม่อยู่ในรายการ เก็บทุกเพลงที่เริ่มเล่นพร้อม **Requester** และผู้ร่วมฟังทุกคน คือสมาชิกที่ไม่ใช่บอทในห้องเสียงของ Bot ตอนแต่ละเพลงเริ่ม รวมกับคนที่ขอเพลงจากระยะไกล เฉพาะผู้ร่วมฟังเท่านั้นที่เห็น session และได้รับ event ของมัน (`session:update`, `session:end`) แต่ละเพลงที่เริ่มเล่นเป็นแถวของตัวเอง (`listening_session_tracks`, #194) ซึ่งจดด้วยว่าตอนนั้นสมาชิกทุกคนมองเห็นห้องเสียงหรือไม่ (เป็นไม่ทราบ ถ้าเป็นเพลงก่อน #194 หรือ Bot หาห้องไม่เจอ) ค่านี้ไม่ถูกส่งไปที่ Dashboard เลย **Bot** บันทึกทุกการเปลี่ยนลง Supabase ทันที ถ้าบันทึกไม่สำเร็จจะลองใหม่ภายใน 5 นาทีหรือพร้อมเพลงถัดไป (#195) ไฟล์ในเครื่อง (`listening-sessions.json` ใน `HISTORY_DIR`) เก็บข้อมูลสรุปของ session ที่ยังเปิดอยู่ กับเพลงที่ยังไม่ได้บันทึก พอ restart ก็ปิด session ที่ค้างอยู่ด้วยเวลาที่ restart

**Guild Songs** — เพลงที่เล่นใน **Guild** เรียงจากล่าสุดก่อน สมาชิกทุกคนดูได้ (#195, #197) ใช้ทำรายการเพลงล่าสุดตอน **Queue** ว่าง และเส้นเวลาในหน้าประวัติ อ่านจากแถวเพลงของ Listening Session เล่นหนึ่งครั้งนับเป็นหนึ่งรายการ ไม่รวมเพลงที่ตอนเริ่มเล่นห้องเสียงถูกซ่อนหรือไม่ทราบ และเพลงก่อนมีฟีเจอร์นี้ (`guild_songs_start`) แถวชุดเดียวกันใช้ทำรายการเพลงฮิตของเซิร์ฟเวอร์ในหน้าค้นหา และหาเพลงที่แต่ละคนในห้องเสียงเปิดบ่อยสุด (#196 ถ้าห้องถูกซ่อนจากยศหรือคนใดคนหนึ่งจะไม่แสดงใครเลย) โดยไม่ใช้ **Like** หรือ **Play History** เลย กฎทั้งหมดอยู่ใน SQL (view `guild_songs` กับ function ของมัน) สิ่งที่ไม่แสดงจึงไม่มาถึง **Backend** _เลี่ยงคำว่า_: Play History (เป็นยอดนับ ไม่รู้ว่าใครเปิดหรือห้องไหน)

**Song Sharing** — การตั้งค่าของผู้ใช้แต่ละคน ค่าแรกคือเปิด (`song_sharing`, #195) เมื่อปิด เพลงของเขาใน **Guild Songs** ยังอยู่ รวมเพลงเก่าด้วย แต่ไม่มี id ชื่อ และรูป และไม่แสดงเพลงที่เขาเปิดบ่อยสุด ไม่มีผลกับ **Requester** ของเพลงที่กำลังเล่นกับเพลงในคิว และไม่มีผลกับ Listening Session ซึ่งเห็นเฉพาะผู้ร่วมฟัง

**Play History** — จำนวนครั้งที่เล่น แยกราย guild-user, รายผู้ใช้ และราย guild (`play_history`, #108) ใช้ `trackKey(title, author)` (id แบบ base64 ของ v5) เป็นกุญแจ เพลงเดียวกันจากสองแหล่งจึงนับรวมกัน มี `isMusic`/`isVideo` ด้วย ทุกครั้งที่เพลงเริ่มนับหนึ่งครั้ง รวมห้องเสียงที่ซ่อนด้วย จึงใช้แค่รายการเพลงที่ผู้ใช้เล่นบ่อยของตัวเอง (หน้าค้นหา ตอนยังไม่ได้พิมพ์อะไร, #185) กับหน้าแอดมิน ส่วนรายการของเซิร์ฟเวอร์ที่สมาชิกเห็นมาจาก **Guild Songs** (#195)

**Like** — การที่ผู้ใช้กดถูกใจเพลง (หัวใจในหน้า Now Playing, **Queue**, **Catalog** และ **Library**) เพลงที่ถูกใจรวมเป็น playlist Liked ของผู้ใช้คนนั้น เรียงจากล่าสุดก่อน (`likes`, #107)

**Library** — playlist ของผู้ใช้เองและเพลงที่ถูกใจ (#107) เก็บใน Supabase (`playlists`, `playlist_tracks`, `likes`) แสดงรวมกันในหน้าที่ถูกใจ (`/library`, #185) ผู้ใช้แต่ละคนอ่านและแก้ได้เฉพาะของตัวเอง ขอ playlist ของคนอื่นก็จะได้คำตอบว่าไม่พบ ส่วน playlist ใหม่จะสร้างแบบว่างหรือนำเข้าจากลิงก์ playlist ของ Spotify หรือ YouTube ก็ได้ (ดูตัวอย่างก่อน แล้วค่อยบันทึกด้วยชื่อที่ผู้ใช้ตั้งเอง) แก้อะไรเมื่อไหร่ ก็ส่ง `library:update` ไปทุกแท็บที่ผู้ใช้เปิดอยู่ ถ้า playlist มาจาก playlist ต้นทาง ปุ่มเล่นทั้งหมดก็ใช้ลิงก์ต้นทางนั้นเลย

## ใช้ข้ามส่วน

**Catalog** — ฝั่งเลือกดูเพลงของ Dashboard (#105): ค้นหาได้สี่แหล่ง (ค่าเริ่มต้นคือ Spotify Web API, Spotify ผ่าน Lavalink, YouTube, YouTube Music) แสดงผลลัพธ์ที่ตรงที่สุดก่อนในการ์ดใหญ่ (#190) และมีหน้าศิลปิน หน้าอัลบั้ม และหน้าช่อง YouTube เพลงจาก Catalog จะเข้า **Current Guild** โดยต่อท้าย **Queue** หรือเล่นต่อจากเพลงปัจจุบัน ส่วนผลลัพธ์ที่ตรงที่สุดใช้ **Play Now** ได้ด้วย Backend ขอรายการเพลงจาก REST API ของ Lavalink (ADR-0009)

**Chart** — รายการเพลงจัดอันดับในหน้าค้นหา ตอนยังไม่ได้พิมพ์อะไร (#109, #185) ใช้ "Top Songs" ของ Apple Music สำหรับไทยและสหรัฐฯ (ADR-0010) รีเฟรชทุก 3 วัน การขยับอันดับวัดเทียบกับรอบอัปเดตก่อนหน้า ถ้าแหล่งข้อมูลล่มจะแสดง copy ล่าสุดพร้อมบอกว่าเป็นของเก่า ถ้าไม่มีเลย Dashboard จะบอกว่าชาร์ตโหลดไม่ได้ กดเพลงในชาร์ตแล้วเล่นเหมือนพิมพ์ `title artist` เอง

**Hot Cache** — cache สำหรับอ่านสองชั้น ชั้นแรกเป็น LRU ใน process ของ **Backend** ชั้นถัดไปเป็น Redis เก็บ snapshot ของ **Player State**, ผลค้นหา และ metadata ตาม TTL ในสเปก ไม่ใช่แหล่งข้อมูลจริง ส่วนการค้นข้อมูลของ **Bot** เอง (autocomplete, หมวดหมู่ YouTube, ศิลปินใน Spotify) ใช้ cache อีกตัวใน process ของ Bot ซึ่งใช้ TTL เดียวกัน เพราะ Bot ทำงานได้โดยไม่มี Backend (ADR-0003)

**Bot Avatar** — ตัวละครขนนุ่มประจำแต่ละ Guild (`bot-avatars`) สถานะของมันตามสถานะ **Player** (`working` กำลังเล่น · `default` ว่าง · `sleeping` ออฟไลน์) ชุดที่ใส่เป็นค่าตั้งของ guild

**Voice Command** — คำสั่งพูดที่ **Dashboard** รับมา (Web Speech API, `th-TH`/`en-US`) แล้ว map ไปเป็นคำสั่ง player ชุดเดียวกับปุ่ม ไม่ใช่ฟีเจอร์เสียงของ Discord

**Mood** — สีที่ดูดมาจากภาพที่เพลงปัจจุบันแสดง (ปกจริง หรือภาพแทน) ใช้กับแสงหลังเพลงและพื้นสีจางในแผ่นสั่งด้วยเสียงเท่านั้น

## ความสัมพันธ์

ดูแผนภาพในฝั่งภาษาอังกฤษ: Dashboard คุยกับ Backend ผ่าน REST/Socket.io, Backend คุยกับ Bot ผ่าน Redis pub/sub, Bot คุยกับ Lavalink และทั้ง Backend กับ Bot ใช้ Supabase เป็นแหล่งข้อมูลจริง
<!-- lang:end -->
