"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/browser";
import { subscribeToMenu, type MenuSubscription } from "@/lib/supabase/menu-realtime";

/** Several messages can arrive for one change: read once per burst. */
export const REFETCH_AFTER_MS = 300;

/**
 * Keeps the list current: any change on the location's menu channel, and the `resync` after a
 * dropped connection, reads the page again. A change to the shared menu reaches every location's
 * channel, so one location is enough. Returns `true` while the connection is being restored.
 */
export function useMenuLive(locationId: string | null): boolean {
  const router = useRouter();
  const [reconnecting, setReconnecting] = useState(false);

  useEffect(() => {
    if (!locationId) return;
    let stopped = false;
    let subscription: MenuSubscription | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refetch = () => {
      clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), REFETCH_AFTER_MS);
    };
    // Without a channel the page still works from its normal reads, so a failure stays quiet.
    void (async () => {
      const made = await subscribeToMenu(createClient(), locationId, refetch, (status) => {
        if (!stopped) setReconnecting(status === "reconnecting");
      });
      if (stopped) await made.unsubscribe();
      else subscription = made;
    })().catch(() => {});
    return () => {
      stopped = true;
      clearTimeout(timer);
      void subscription?.unsubscribe();
    };
  }, [locationId, router]);

  return reconnecting;
}
