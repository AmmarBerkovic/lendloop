"use client";

import { Authenticated, Unauthenticated } from "convex/react";
import { SignInButton, UserButton } from "@clerk/nextjs";

// Minimal placeholder; the real landing page is built in a later task.
export default function Home() {
  return (
    <main className="p-8">
      <h1 className="mb-4 text-2xl font-semibold">LendLoop</h1>
      <Unauthenticated>
        <SignInButton />
      </Unauthenticated>
      <Authenticated>
        <UserButton />
      </Authenticated>
    </main>
  );
}
