import { clerkMiddleware } from "@clerk/nextjs/server";

// Next.js 16 uses proxy.ts (formerly middleware.ts). Runs Clerk on every
// non-static request so auth() / session state is available. Route protection
// is enforced in Convex functions; this does not gate any route yet.
export default clerkMiddleware();

export const config = {
  matcher: [
    // Skip Next.js internals and static files, unless found in search params
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes
    "/(api|trpc)(.*)",
  ],
};
