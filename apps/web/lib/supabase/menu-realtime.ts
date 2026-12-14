import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyClient = SupabaseClient<any, any, any>;

/**
 * Browser helper for the menu channel (M2-BE-10). Safe in a client component: it holds no secret.
 * One private broadcast channel per location. A message carries IDs and a change kind only; the
 * caller refetches through the cached menu reads. After the connection drops and comes back, it
 * calls `onChange` once with kind `resync`, because messages sent while offline are not replayed.
 */

export type MenuChangeKind = "item" | "category" | "modifier_group" | "override" | "resync";
export type MenuChange = { kind: MenuChangeKind; id: string | null };

export const menuChannelTopic = (locationId: string) => `location:${locationId}:menu`;

const KINDS = new Set<string>(["item", "category", "modifier_group", "override"]);

/** Whatever arrives is checked: a malformed message is ignored, never passed on. */
export function parseMenuChange(payload: unknown): MenuChange | null {
  if (typeof payload !== "object" || payload === null) return null;
  const { kind, id } = payload as { kind?: unknown; id?: unknown };
  if (typeof kind !== "string" || !KINDS.has(kind)) return null;
  return { kind: kind as MenuChangeKind, id: typeof id === "string" ? id : null };
}

export type MenuSubscription = {
  unsubscribe: () => Promise<void>;
  /** The channel, for tests. */
  channel: RealtimeChannel;
};

/**
 * Join a location's menu channel. `client` must be signed in (the browser client). Refused for a
 * member without access to the location: `onStatus("error")` and no messages.
 * `onStatus` reports "connected" | "reconnecting" | "error" for the offline banner.
 */
export async function subscribeToMenu(
  client: AnyClient,
  locationId: string,
  onChange: (change: MenuChange) => void,
  onStatus?: (status: "connected" | "reconnecting" | "error") => void,
): Promise<MenuSubscription> {
  // The channel is private: Realtime checks the signed-in user against the policy on join.
  await client.realtime.setAuth();
  let joined = false;
  const channel = client
    .channel(menuChannelTopic(locationId), { config: { private: true } })
    .on("broadcast", { event: "menu_changed" }, (message) => {
      const change = parseMenuChange(message.payload);
      if (change) onChange(change);
    })
    .subscribe((status) => {
      if (status === "SUBSCRIBED") {
        onStatus?.("connected");
        // Not the first join: anything sent while away was missed.
        if (joined) onChange({ kind: "resync", id: null });
        joined = true;
      } else if (status === "TIMED_OUT" || status === "CLOSED") {
        onStatus?.("reconnecting");
      } else if (status === "CHANNEL_ERROR") {
        onStatus?.(joined ? "reconnecting" : "error");
      }
    });
  return {
    channel,
    unsubscribe: async () => {
      await client.removeChannel(channel);
    },
  };
}
