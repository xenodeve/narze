/** Text helpers shared by the Dashboard's pages (#111). */

/** A name's first letter; a Thai leading vowel (เ แ โ ใ ไ) is not a letter on its own. */
export const initial = (name: string) => Array.from(name.replace(/^[เแโใไ]/, ""))[0] ?? "?";

// One formatter each, built once: toLocaleString with options builds a new one on every call.
const day = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "numeric" });
const dayTime = new Intl.DateTimeFormat("th-TH", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const time = new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit" });
/** AC4 (#111): Thai dates, Buddhist year. */
export const thaiDate = (ms: number) => day.format(ms);
export const thaiDateTime = (ms: number) => dayTime.format(ms);
/** The time of day: "16:32". */
export const thaiTime = (ms: number) => time.format(ms);

/** A length, or a place in a song: "3:05", "1:02:09". */
export function formatTime(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

/** How long ago, in short: "เมื่อกี้", "5 นาทีก่อน", "2 ชม.ก่อน", "3 วันก่อน". */
export function ago(ms: number, now = Date.now()): string {
  const minutes = Math.floor((now - ms) / 60_000);
  if (minutes < 1) return "เมื่อกี้";
  if (minutes < 60) return `${minutes} นาทีก่อน`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} ชม.ก่อน` : `${Math.floor(hours / 24)} วันก่อน`;
}

export const kb = (bytes: number) =>
  bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
