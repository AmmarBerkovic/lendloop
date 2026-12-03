const DATE = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * Formats a plain calendar date (YYYY-MM-DD) as "Dec 3, 2026". Forced to UTC
 * so the day never shifts with the viewer's time zone.
 */
export function formatDate(iso: string): string {
  return DATE.format(new Date(`${iso}T00:00:00Z`));
}

/** "Dec 3, 2026 to Dec 5, 2026", or a single date when the range is one day. */
export function formatRange(start: string, end: string): string {
  return start === end ? formatDate(start) : `${formatDate(start)} to ${formatDate(end)}`;
}
