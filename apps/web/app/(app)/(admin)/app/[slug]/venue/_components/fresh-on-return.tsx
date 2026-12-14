"use client";

import { useRouter } from "next/navigation";
import { useLayoutEffect, useRef, useState, useTransition, type ReactNode } from "react";

/**
 * With Cache Components, Next hides a page you leave (`<Activity>`) and keeps its state, so a later
 * visit would show what was read and typed back then, and a save would write it back (BUG-020).
 * On return this reads the page again from the server and only then hands it to the user.
 *
 * With `fallback`, the children are dropped on leaving and start afresh with the new data: for a
 * page that is one form. Without it they stay mounted (filters survive) but can't be used until the
 * data is in.
 */
export function FreshOnReturn({
  children,
  fallback,
}: {
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const router = useRouter();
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
    if (left.current) {
      // Offline a refresh would end on the browser's error page: wait for the connection.
      if (navigator.onLine) read();
      else window.addEventListener("online", read, { once: true });
    }
    return () => {
      window.removeEventListener("online", read);
      left.current = true;
      setStale(true);
    };
  }, [router]);

  if (fallback !== undefined) return stale ? fallback : children;
  return <div inert={stale}>{children}</div>;
}
