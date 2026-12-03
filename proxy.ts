import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

// Next.js 16 uses proxy.ts (formerly middleware.ts). Signed-out visitors to the
// app routes are sent to Clerk's sign-in and returned afterwards. This is a UX
// gate only: every Convex function enforces its own authorization.
const isProtectedRoute = createRouteMatcher(["/tools(.*)", "/my(.*)", "/admin(.*)"]);

export default clerkMiddleware(async (auth, req) => {
  if (isProtectedRoute(req)) await auth.protect();
});

export const config = {
  matcher: [
    // Skip Next.js internals and static files, unless found in search params
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes
    "/(api|trpc)(.*)",
  ],
};
