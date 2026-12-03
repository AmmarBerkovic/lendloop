const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function unit(n: number, name: string): string {
  return `${n} ${name}${n === 1 ? "" : "s"} ago`;
}

/** Human-friendly age of `ts` relative to `now` (both epoch ms). Future timestamps read as "just now". */
export function formatRelative(ts: number, now: number): string {
  const diff = now - ts;
  if (diff < MINUTE) return "just now";
  if (diff < HOUR) return unit(Math.floor(diff / MINUTE), "minute");
  if (diff < DAY) return unit(Math.floor(diff / HOUR), "hour");
  return unit(Math.floor(diff / DAY), "day");
}
