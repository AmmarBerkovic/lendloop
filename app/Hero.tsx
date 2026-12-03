"use client";

import Link from "next/link";
import { SignInButton } from "@clerk/nextjs";
import { Authenticated, AuthLoading, Unauthenticated } from "convex/react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function Hero() {
  return (
    <section className="py-16 sm:py-24">
      <h1 className="max-w-2xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
        Borrow what you need. Lend what you don&apos;t.
      </h1>
      <p className="mt-4 max-w-xl text-lg text-pretty text-muted-foreground">
        LendLoop is a board where neighbors share tools. List the drill gathering dust, or
        borrow a ladder for the weekend.
      </p>
      <div className="mt-8 min-h-9">
        <Unauthenticated>
          <SignInButton mode="modal">
            <Button size="lg" className="h-10 px-4 text-base">
              Sign in to lend or borrow
            </Button>
          </SignInButton>
        </Unauthenticated>
        <Authenticated>
          <Link
            href="/tools"
            className={cn(buttonVariants({ size: "lg" }), "h-10 px-4 text-base")}
          >
            Go to tools
          </Link>
        </Authenticated>
        <AuthLoading>
          <div className="h-10 w-48 animate-pulse rounded-lg bg-muted" aria-hidden />
        </AuthLoading>
      </div>
    </section>
  );
}
