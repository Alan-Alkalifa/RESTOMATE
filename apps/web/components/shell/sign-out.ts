/**
 * Signs out and then loads the next page as a new document. A client transition would keep the
 * earlier pages alive, hidden, with what the signed-in person typed and read (BUG-021).
 */
export async function signOutAndReload(signOut: () => unknown, to = "/login"): Promise<void> {
  try {
    await signOut();
  } catch (thrown) {
    // The action's redirect arrives as a rejection; anything else is a real failure.
    const digest = String((thrown as { digest?: unknown } | null)?.digest ?? "");
    if (!digest.startsWith("NEXT_REDIRECT")) throw thrown;
  }
  window.location.assign(to);
}
