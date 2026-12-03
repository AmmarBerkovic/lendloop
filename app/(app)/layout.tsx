import { Suspense } from "react";
import { AppShell } from "./AppShell";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  // Route protection happens in proxy.ts; AppShell also handles the client-side
  // signed-out state. Convex functions enforce real authorization.
  return (
    <Suspense>
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}
