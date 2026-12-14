"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/browser";
import { subscribeToMenu, type MenuSubscription } from "@/lib/supabase/menu-realtime";

/** Several messages can arrive for one change: read once per burst. */
export const REFETCH_AFTER_MS = 150;

/**
 * Joins and leaves run one after another. Supabase hands out the same channel for the same topic,
 * so leaving late (a screen left, the next one opened) would close the new screen's channel.
 */
let turn: Promise<unknown> = Promise.resolve();
const inTurn = (step: () => Promise<unknown>) => {
  turn = turn.then(step).catch(() => {});
};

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
    inTurn(async () => {
      if (stopped) return;
      subscription = await subscribeToMenu(createClient(), locationId, refetch, (status) => {
        if (!stopped) setReconnecting(status === "reconnecting");
      });
    });
    return () => {
      stopped = true;
      clearTimeout(timer);
      inTurn(async () => subscription?.unsubscribe());
    };
  }, [locationId, router]);

  return reconnecting;
}
