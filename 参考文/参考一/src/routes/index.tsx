import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { WorldApp } from "@/components/world/WorldApp";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  if (!ready) {
    return (
      <main className="flex h-dvh flex-col items-center justify-center bg-bg px-6 text-center text-fg">
        <p className="font-display text-4xl font-semibold tracking-wide">万物生</p>
        <p className="mt-3 max-w-xs text-sm text-muted">土地、水，和几个刚刚醒来的人。</p>
      </main>
    );
  }

  return <WorldApp />;
}
