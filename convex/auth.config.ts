import type { AuthConfig } from "convex/server";

// Clerk is the identity provider (Clerk's Convex integration). Convex validates
// the Clerk session token against this issuer with applicationID "convex".
// The session token carries custom claims (configured in the Clerk dashboard):
// email, name, given_name, family_name, exposed as identity.email / name /
// givenName / familyName. The issuer is the Clerk Frontend API URL (not a
// secret); set it with `npx convex env set CLERK_JWT_ISSUER_DOMAIN <url>`.
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN!,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
