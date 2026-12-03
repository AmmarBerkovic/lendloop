/** Loading placeholder for card lists. Announced as busy to assistive tech. */
export function ListSkeleton({ rows = 3, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <ul className="grid gap-3" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="h-24 animate-pulse rounded-xl bg-muted" />
      ))}
    </ul>
  );
}
