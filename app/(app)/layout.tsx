import { auth } from "@clerk/nextjs/server";
import { AppShell } from "./AppShell";

// Server-side gate (in addition to proxy.ts). Convex functions still enforce
// real authorization; this only keeps signed-out visitors out of the shell.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { userId, redirectToSignIn } = await auth();
  if (!userId) return redirectToSignIn();
  return <AppShell>{children}</AppShell>;
}
