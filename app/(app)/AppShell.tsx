"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserButton } from "@clerk/nextjs";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { UserGate } from "./UserGate";
import { Wordmark } from "../SiteHeader";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/tools", label: "Tools" },
  { href: "/my/listings", label: "My listings" },
  { href: "/my/requests", label: "My requests" },
  { href: "/my/incoming", label: "Incoming requests" },
];

function Nav() {
  const pathname = usePathname();
  const me = useQuery(api.users.me);
  const links = me?.role === "admin" ? [...LINKS, { href: "/admin", label: "Admin" }] : LINKS;

  return (
    <nav aria-label="Main" className="-mx-1 flex gap-1 overflow-x-auto px-1">
      {links.map(({ href, label }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
              active
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b bg-background/80">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2 sm:px-6">
          <Wordmark />
          <div className="order-last w-full sm:order-none sm:w-auto sm:flex-1">
            <Authenticated>
              <Nav />
            </Authenticated>
          </div>
          <div className="ml-auto sm:ml-0">
            <Authenticated>
              <UserButton />
            </Authenticated>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">
        <AuthLoading>
          <div className="h-40 animate-pulse rounded-xl bg-muted" aria-busy="true" />
        </AuthLoading>
        <Unauthenticated>
          <p className="text-muted-foreground">
            Please <Link href="/" className="underline">sign in</Link> to continue.
          </p>
        </Unauthenticated>
        <Authenticated>
          <UserGate>{children}</UserGate>
        </Authenticated>
      </main>
    </div>
  );
}
