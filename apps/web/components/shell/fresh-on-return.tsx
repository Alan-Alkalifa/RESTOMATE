"use client";

import { useRouter } from "next/navigation";
import { useLayoutEffect, useRef, useState, useTransition, type ReactNode } from "react";

/**
 * With Cache Components, Next hides a page you leave (`<Activity>`) and keeps its state, and browser
 * back and forward show it again without asking the server, so a form would save old values over
 * newer ones (BUG-020, BUG-022). On return this reads the page again and only then hands it over.
 *
 * With `fallback`, the children are dropped on leaving and start afresh with the new data: for a
 * page that is a form. Without it they stay mounted but can't be used until the data is in.
 */
export function FreshOnReturn({
  children,
  fallback,
}: {
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const router = useRouter();
  const gone = useRef(false);
  const left = useRef(false);
  const [stale, setStale] = useState(false);
  const [, startTransition] = useTransition();

  useLayoutEffect(() => {
    // Both updates are in one transition, so `stale` clears in the same commit as the new data.
    const read = () =>
      startTransition(() => {
        router.refresh();
        setStale(false);
      });
    gone.current = false;
    if (left.current) {
      // Offline a refresh would end on the browser's error page: wait for the connection.
      if (navigator.onLine) read();
      else window.addEventListener("online", read, { once: true });
    }
    return () => {
      window.removeEventListener("online", read);
      gone.current = true;
      // Development runs effects twice on mount; only a page that stays gone was left.
      queueMicrotask(() => {
        if (!gone.current) return;
        left.current = true;
        setStale(true);
      });
    };
  }, [router]);

  if (fallback !== undefined) return stale ? fallback : children;
  return <div inert={stale}>{children}</div>;
}
