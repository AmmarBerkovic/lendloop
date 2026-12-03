import { Suspense } from "react";
import { SiteHeader } from "./SiteHeader";
import { Hero } from "./Hero";
import { AvailableTools } from "./AvailableTools";

export default function Home() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-16 sm:px-6">
        <Hero />
        <Suspense>
          <AvailableTools />
        </Suspense>
      </main>
      <footer className="border-t py-6 text-center text-sm text-muted-foreground">
        LendLoop, a neighborhood tool-lending board.
      </footer>
    </div>
  );
}
