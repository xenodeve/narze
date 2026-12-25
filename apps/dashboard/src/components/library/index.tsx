"use client";

import { ArrowDown01Icon, ArrowUp01Icon, Cancel01Icon, PlayIcon } from "@hugeicons/core-free-icons";
import {
  type ImportPreview,
  LIKED_PLAYLIST,
  type Playlist,
  type PlaylistSummary,
  type PlaylistTrack,
} from "@narze/shared";
import { moveTrack } from "@narze/shared/queue";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CardLink } from "@/components/catalog";
import { SignedIn } from "@/components/catalog/browse";
import { Thinking } from "@/components/catalog/thinking";
import { Icon, IconButton } from "@/components/icon";
import { LikeButton } from "@/components/like-button";
import { LoadError } from "@/components/load-error";
import { extra } from "@/components/part";
import { PickRow, type PickSong } from "@/components/pick-row";
import type { PlayTarget } from "@/components/select-server";
import { TextField } from "@/components/text-field";
import { Toast, type ToastMessage, toastOf } from "@/components/toast";
import { isSpotifyLink, useSources } from "@/lib/catalog";
import {
  changePlaylist,
  createPlaylist,
  deletePlaylist,
  getPlaylist,
  listPlaylists,
  previewImport,
  retryLikes,
  useLibraryUpdates,
  useLikes,
  useLikesFailed,
} from "@/lib/library";
import { newest } from "@/lib/newest";
import { keysOf } from "@/lib/queue-keys";
import { useFade } from "@/lib/use-fade";
import { usePageGlide } from "@/lib/use-page-glide";
import { useLocked } from "@/lib/use-player";
import styles from "./library.module.css";

// The supplied LatticeLoader (DESIGN.md): a timed operation with an outcome — here, the import.
const LatticeLoader = extra(dynamic(() => import("@/components/vendor/lattice-loader/LatticeLoader"), { ssr: false }));

type Play = (target: PlayTarget) => void;

const pickOf = (t: PlaylistTrack): PickSong => ({
  title: t.title,
  uri: t.uri,
  artist: t.artist,
  artwork: t.thumbnail,
  durationMs: t.duration,
});

/** The Liked page (#185): the songs the user liked, then their playlists (#107, spec #89). */
export function LibraryPage() {
  return (
    <SignedIn>
      {(play, guild) => (
        <>
          <header className="titlerow">
            <h1 className="ptitle">เพลงที่ถูกใจ</h1>
            {/* The liked songs can be hundreds of rows; the playlists stay one press away. */}
            <a className="text" href="#playlists">
              ไปที่ Playlist
            </a>
          </header>
          <LikedSongs play={play} guildId={guild?.id}>
            <Playlists />
          </LikedSongs>
        </>
      )}
    </SignedIn>
  );
}

/** The rows of `list` glide to a new place. A PickRow does not say which song it is, so that is put on it here. */
function useRowGlide(box: RefObject<HTMLElement | null>, list: RefObject<HTMLElement | null>, keys: string[]): void {
  useLayoutEffect(() => {
    for (const [i, key] of keys.entries()) list.current?.children[i]?.setAttribute("data-key", key);
  });
  usePageGlide(box, keys);
}

/** Every track the user liked, newest first (AC4). `children` are what comes under them, and moves with them. */
function LikedSongs({ play, guildId, children }: { play: Play; guildId?: string; children: ReactNode }) {
  const likes = useLikes();
  const failed = useLikesFailed();
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const shown = failed ? null : likes;
  useRowGlide(box, list, shown?.map((t) => t.uri) ?? []);
  return (
    <div ref={box} className={styles.glide}>
      {failed ? (
        <LoadError onRetry={retryLikes}>โหลดเพลงที่ถูกใจไม่ได้</LoadError>
      ) : likes === null ? (
        <Thinking label="กำลังโหลดเพลงที่ถูกใจ" />
      ) : likes.length === 0 ? (
        <p className="empty enter">กดหัวใจที่เพลง แล้วเพลงจะมาอยู่ตรงนี้</p>
      ) : (
        <ol ref={list} className="enter">
          {likes.map((t) => (
            <PickRow key={t.uri} guildId={guildId} song={pickOf(t)} onPlay={play} testId="library-track">
              <LikeButton track={t} />
            </PickRow>
          ))}
        </ol>
      )}
      {/* Not while they load: the first of them are not news. */}
      <div data-key={shown ? "playlists" : undefined}>{children}</div>
    </div>
  );
}

function Playlists() {
  const [playlists, setPlaylists] = useState<PlaylistSummary[] | null | "failed">(null);
  const [importing, setImporting] = useState(false);
  const [creating, setCreating] = useState(false);
  const [reads] = useState(newest);
  const load = useCallback(() => {
    const ask = reads.ask();
    void listPlaylists().then((list) => {
      if (list && !reads.counts(ask)) return;
      setPlaylists((shown) => list ?? (Array.isArray(shown) ? shown : "failed"));
    });
  }, [reads]);
  useEffect(load, [load]);
  useLibraryUpdates(
    useCallback(
      (changed?: string) => {
        if (changed !== LIKED_PLAYLIST) load();
      },
      [load],
    ),
  );
  return (
    <section id="playlists" className={styles.playlists} aria-labelledby="playlists-title">
      <header className={styles.head}>
        <h2 id="playlists-title" className="lead">
          Playlist
        </h2>
        <div className={styles.buttons}>
          <button type="button" className="btn slim" onClick={() => setCreating(true)}>
            สร้าง Playlist
          </button>
          <button type="button" className="btn slim ink" onClick={() => setImporting(true)}>
            นำเข้า Playlist
          </button>
        </div>
      </header>
      {playlists === null ? (
        <Thinking label="กำลังโหลด Playlist" />
      ) : playlists === "failed" ? (
        <LoadError
          onRetry={() => {
            setPlaylists(null);
            load();
          }}
        >
          โหลด Playlist ไม่ได้
        </LoadError>
      ) : playlists.length === 0 ? (
        <p className="empty enter">ยังไม่มี Playlist สร้างเองหรือนำเข้าจากลิงก์ก็ได้</p>
      ) : (
        <ul className={`${styles.grid} enter`}>
          {playlists.map((p) => (
            <li key={p.id}>
              <CardLink
                href={`/library/${p.id}`}
                image={p.thumbnail}
                name={p.name}
                sub={<span className="num">{p.trackCount} เพลง</span>}
              />
            </li>
          ))}
        </ul>
      )}
      <ImportDialog
        open={importing}
        onClose={() => setImporting(false)}
        onSaved={() => {
          setImporting(false);
          load();
        }}
      />
      <CreateDialog
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={() => {
          setCreating(false);
          load();
        }}
      />
    </section>
  );
}

/** Spec #89: link → preview → name/description → save; the timed load shows the LatticeLoader. */
function ImportDialog({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [link, setLink] = useState("");
  const [status, setStatus] = useState<"idle" | "working" | "done" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  /** With the link it is of: the field can change afterwards (#210). */
  const [preview, setPreview] = useState<(ImportPreview & { link: string }) | null>(null);
  const [saving, setSaving] = useState(false);
  /** Counts the openings: what was asked for in an earlier one says nothing about this one. */
  const opening = useRef(0);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const answer = useFade<HTMLDivElement>(preview);
  const spotifyOff = useSources()?.spotify === false;
  useEffect(() => {
    if (open) {
      opening.current++;
      setSaving(false);
      setLink("");
      setPreview(null);
      setStatus("idle");
      setError(null);
      dialog.current?.showModal();
    } else dialog.current?.close();
  }, [open]);

  const load = async () => {
    // #157: a Spotify playlist needs Spotify, which is not set up yet.
    if (spotifyOff && isSpotifyLink(link)) {
      setPreview(null);
      setStatus("error");
      setError("Spotify รองรับเร็ว ๆ นี้ ตอนนี้ใช้ได้เฉพาะ Playlist ของ YouTube");
      return;
    }
    setStatus("working");
    setError(null);
    const asked = link.trim();
    const mine = opening.current;
    const result = await previewImport(asked);
    if (mine !== opening.current) return;
    if ("error" in result) {
      setStatus("error");
      setError(result.error);
      return;
    }
    setStatus("done");
    setPreview({ ...result, link: asked });
    setName(result.playlist.name);
  };
  const save = async () => {
    if (!preview || saving) return;
    setSaving(true);
    const mine = opening.current;
    const saved = await createPlaylist({
      name: name.trim() || preview.playlist.name,
      description: description.trim() || null,
      thumbnail: preview.playlist.thumbnail,
      tracks: preview.tracks,
      sourcePlatform: preview.platform,
      sourceUrl: preview.link,
    });
    if (mine !== opening.current) return;
    setSaving(false);
    if (saved) onSaved();
    else setError("บันทึกไม่สำเร็จ ลองอีกครั้ง");
  };

  return (
    <dialog ref={dialog} className={styles.dialog} onClose={onClose} aria-labelledby="import-title">
      <h2 id="import-title" className={styles.dialogTitle}>
        นำเข้า Playlist
      </h2>
      {/* A form, so Enter in the link previews it (#176). */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (link.trim() && status !== "working") void load();
        }}
      >
        <TextField
          label={
            spotifyOff ? "ลิงก์ Playlist ของ YouTube (Spotify รองรับเร็ว ๆ นี้)" : "ลิงก์ Playlist ของ Spotify หรือ YouTube"
          }
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder={spotifyOff ? "https://www.youtube.com/playlist?list=…" : "https://open.spotify.com/playlist/…"}
        />
        <div className={styles.buttons}>
          <button type="submit" className="btn" disabled={!link.trim() || status === "working"}>
            ดูตัวอย่าง
          </button>
          {status === "idle" ? null : (
            <LatticeLoader
              label="กำลังโหลด Playlist"
              doneLabel="โหลดเสร็จใน"
              errorLabel="ไม่สำเร็จหลัง"
              status={status}
              color="var(--ink-2)"
            />
          )}
        </div>
      </form>
      {error ? (
        <p role="alert" className={`${styles.error} enter`}>
          {error}
        </p>
      ) : null}
      {preview ? (
        <div ref={answer} className={styles.preview}>
          <p>
            <strong>{preview.playlist.name}</strong> · {preview.playlist.owner} ·{" "}
            <span className="num">{preview.playlist.trackCount} เพลง</span>
          </p>
          <ol className={styles.previewList}>
            {preview.tracks.slice(0, 5).map((t) => (
              <li key={t.uri}>
                {t.title} — {t.artist}
              </li>
            ))}
          </ol>
          <TextField label="ชื่อ" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
          <TextField
            label="คำอธิบาย"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={300}
          />
        </div>
      ) : null}
      {preview ? null : (
        <p id="import-wait" className="by">
          ดูตัวอย่างก่อน แล้วจึงบันทึกได้
        </p>
      )}
      <div className={styles.actions}>
        <button type="button" className="btn" onClick={onClose}>
          ยกเลิก
        </button>
        <button
          type="button"
          className="btn ink"
          onClick={() => void save()}
          disabled={!preview || saving}
          aria-describedby={preview ? undefined : "import-wait"}
        >
          {saving ? "กำลังบันทึก" : "บันทึก"}
        </button>
      </div>
    </dialog>
  );
}

const ARROW = 'button[title^="เลื่อน"]';

/** A playlist's songs, each with what changes the list. */
function TrackRows({
  tracks,
  guildId,
  onPlay,
  onRemove,
  onMove,
}: {
  tracks: PlaylistTrack[];
  guildId?: string;
  onPlay: Play;
  onRemove: (index: number) => void;
  /** Moves a row one place: `to` is the index it ends up at. */
  onMove: (from: number, to: number) => void;
}) {
  const keys = keysOf(tracks);
  const list = useRef<HTMLOListElement>(null);
  useRowGlide(list, list, keys);
  /** The button pressed last: a row that is moved in the page loses its focus. */
  const pressed = useRef<HTMLButtonElement | null>(null);
  const order = keys.join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: once the rows have moved
  useLayoutEffect(() => {
    const button = pressed.current;
    if (!button?.isConnected || document.activeElement !== document.body) return;
    // At either end one of the arrows is off: the other one takes it.
    const next = button.disabled ? button.parentElement?.querySelector<HTMLElement>(`${ARROW}:enabled`) : button;
    next?.focus({ preventScroll: true });
  }, [order]);
  return (
    <ol
      ref={list}
      className={styles.tracks}
      onClickCapture={(e) => {
        pressed.current = (e.target as Element).closest(ARROW);
      }}
    >
      {tracks.map((t, i) => (
        <PickRow
          key={keys[i]}
          guildId={guildId}
          song={pickOf(t)}
          note={t.album ? `${t.artist}, ${t.album}` : t.artist}
          onPlay={onPlay}
          testId="library-track"
        >
          <span className={styles.edit}>
            <LikeButton track={t} />
            <IconButton
              icon={ArrowUp01Icon}
              label={`เลื่อน ${t.title} ขึ้น`}
              title="เลื่อนขึ้น"
              disabled={i === 0}
              onClick={() => onMove(i, i - 1)}
            />
            <IconButton
              icon={ArrowDown01Icon}
              label={`เลื่อน ${t.title} ลง`}
              title="เลื่อนลง"
              disabled={i === tracks.length - 1}
              onClick={() => onMove(i, i + 1)}
            />
            <IconButton
              icon={Cancel01Icon}
              size={18}
              label={`ลบ ${t.title} ออกจาก Playlist`}
              title="ลบออกจาก Playlist"
              onClick={() => onRemove(i)}
            />
          </span>
        </PickRow>
      ))}
    </ol>
  );
}

/** A playlist (#107, spec #89): play all, play a track, rename, edit tracks, delete. */
export function PlaylistPage({ id }: { id: string }) {
  return <SignedIn>{(play, guild) => <PlaylistBody id={id} play={play} guildId={guild?.id} />}</SignedIn>;
}

/** A change of a playlist, and what to say once it is saved. */
type Edit = { change: Partial<Pick<Playlist, "name" | "tracks">>; done: string };

function PlaylistBody({ id, play, guildId }: { id: string; play: Play; guildId?: string }) {
  const router = useRouter();
  const locked = useLocked(guildId ?? "");
  const [playlist, setPlaylist] = useState<Playlist | "missing" | "failed" | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const clearToast = useCallback(() => setToast(null), []);
  /** Edits (#210): while one is on its way, those after it wait together as one. */
  const edits = useRef<{ sending: boolean; next: Edit | null }>({ sending: false, next: null });
  /** What the server has, as far as it is known here. */
  const stored = useRef<Playlist | "missing" | null>(null);
  const [reads] = useState(newest);
  const load = useCallback(() => {
    const ask = reads.ask();
    void getPlaylist(id).then((found) => {
      if (found && !reads.counts(ask)) return;
      if (found) stored.current = found;
      // The page keeps showing the edits until they are answered.
      if (found === "missing" || !edits.current.sending) setPlaylist(found ?? stored.current ?? "failed");
    });
  }, [id, reads]);
  useEffect(load, [load]);
  // AC3: a change saved in another tab arrives here.
  useLibraryUpdates(
    useCallback(
      (changed?: string) => {
        if (!changed || changed === id) load();
      },
      [id, load],
    ),
  );
  if (playlist === null) return <Thinking label="กำลังโหลด Playlist" />;
  if (playlist === "missing")
    return (
      <p role="alert" className="empty">
        ไม่พบ Playlist นี้
      </p>
    );
  if (playlist === "failed")
    return (
      <LoadError
        onRetry={() => {
          setPlaylist(null);
          load();
        }}
      >
        โหลด Playlist ไม่สำเร็จ
      </LoadError>
    );

  const save = async (change: Edit["change"], done: string) => {
    const mine = edits.current;
    // Shown at once, so the next edit starts from this one.
    setPlaylist({ ...playlist, ...change });
    mine.next = { change: { ...mine.next?.change, ...change }, done };
    if (mine.sending) return;
    mine.sending = true;
    let message = "";
    while (mine.next) {
      const sent: Edit = mine.next;
      mine.next = null;
      const updated = await changePlaylist(id, sent.change);
      const later = edits.current.next;
      if (updated) {
        reads.counts(reads.ask());
        stored.current = updated;
        // Refused, but there is a later edit: it is tried again with that one.
      } else if (later) mine.next = { ...later, change: { ...sent.change, ...later.change } };
      message = updated ? sent.done : "บันทึกไม่สำเร็จ ลองอีกครั้ง";
    }
    mine.sending = false;
    if (stored.current) setPlaylist(stored.current);
    setToast(toastOf(message));
    // What was read before the last answer was dropped, and with it what another tab changed.
    load();
  };
  // Spec #89: play-all plays the source playlist, so it is only for an imported one.
  const playAll = () => {
    if (playlist.sourceUrl) play({ title: playlist.name, query: playlist.sourceUrl });
  };

  return (
    <div className="enter">
      <header className={styles.detailHead}>
        {renaming ? (
          <form
            className={styles.buttons}
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              setRenaming(false);
              void save({ name }, "เปลี่ยนชื่อแล้ว");
            }}
          >
            <TextField label="ชื่อ Playlist" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
            <button type="submit" className="btn ink" disabled={!name.trim()}>
              บันทึกชื่อ
            </button>
          </form>
        ) : (
          <h1 className={`ptitle ${styles.title}`}>{playlist.name}</h1>
        )}
        {playlist.description ? <p className={`sub ${styles.title}`}>{playlist.description}</p> : null}
        <p className="by">
          {playlist.sourceUrl
            ? "เล่นทั้งหมดจะเล่นจาก Playlist ต้นทาง ส่วนเพลงที่แก้ไว้ในนี้ กดเล่นทีละเพลงได้"
            : "Playlist นี้สร้างในแอป กดเล่นทีละเพลงได้"}
        </p>
        <div className={styles.buttons}>
          <button type="button" className="btn ink" onClick={playAll} disabled={locked || !playlist.sourceUrl}>
            <Icon icon={PlayIcon} fill />
            เล่นทั้งหมด
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setName(playlist.name);
              setRenaming(true);
            }}
          >
            เปลี่ยนชื่อ
          </button>
          <button type="button" className={`btn ${styles.danger}`} onClick={() => setConfirming(true)}>
            ลบ Playlist
          </button>
        </div>
      </header>
      <Toast message={toast} onDone={clearToast} />
      <TrackRows
        tracks={playlist.tracks}
        guildId={guildId}
        onPlay={play}
        onRemove={(index) =>
          void save({ tracks: playlist.tracks.filter((_, i) => i !== index) }, "ลบเพลงออกจาก Playlist แล้ว")
        }
        onMove={(from, to) => {
          // moveTrack inserts before `to` in the list it was taken from.
          const tracks = moveTrack(playlist.tracks, from, to > from ? to + 1 : to);
          if (tracks) void save({ tracks }, "จัดลำดับแล้ว");
        }}
      />
      <ConfirmDelete
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={async () => {
          setConfirming(false);
          if (await deletePlaylist(id)) router.push("/library");
          else setToast(toastOf("ลบไม่สำเร็จ ลองอีกครั้ง"));
        }}
      />
    </div>
  );
}

function CreateDialog({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const opening = useRef(0);
  useEffect(() => {
    if (open) {
      opening.current++;
      setSaving(false);
      setName("");
      setError(null);
      dialog.current?.showModal();
    } else dialog.current?.close();
  }, [open]);
  return (
    <dialog ref={dialog} className={styles.dialog} onClose={onClose} aria-labelledby="create-title">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (saving) return;
          setSaving(true);
          const mine = opening.current;
          void createPlaylist({ name: name.trim(), tracks: [] }).then((saved) => {
            if (mine !== opening.current) return;
            setSaving(false);
            if (saved) onSaved();
            else setError("สร้างไม่สำเร็จ ลองอีกครั้ง");
          });
        }}
      >
        <h2 id="create-title" className={styles.dialogTitle}>
          สร้าง Playlist
        </h2>
        <TextField label="ชื่อ" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
        {error ? (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        ) : null}
        <div className={styles.actions}>
          <button type="button" className="btn" onClick={onClose}>
            ยกเลิก
          </button>
          <button type="submit" className="btn ink" disabled={!name.trim() || saving}>
            {saving ? "กำลังบันทึก" : "สร้าง"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function ConfirmDelete({ open, onClose, onConfirm }: { open: boolean; onClose: () => void; onConfirm: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  return (
    <dialog ref={dialog} className={styles.dialog} onClose={onClose} aria-labelledby="delete-title">
      <h2 id="delete-title" className={styles.dialogTitle}>
        ลบ Playlist นี้?
      </h2>
      <p className="sub">ลบแล้วย้อนกลับไม่ได้</p>
      <div className={styles.actions}>
        <button type="button" className="btn" onClick={onClose}>
          ยกเลิก
        </button>
        <button type="button" className={`btn ${styles.danger}`} onClick={onConfirm}>
          ลบ
        </button>
      </div>
    </dialog>
  );
}
