// Only identifiers belong in the recovery marker. SQLite owns content.
const key = "thinkspace.creation.1";
export function pendingCreation() {
  try {
    const value = JSON.parse(sessionStorage.getItem(key));
    if (
      typeof value?.workspace === "string" &&
      (value.destination === undefined || typeof value.destination === "string")
    )
      return value;
  } catch {
    /* Storage may be unavailable. */
  }
  return null;
}
function remember(marker) {
  try {
    if (marker) sessionStorage.setItem(key, JSON.stringify(marker));
    else sessionStorage.removeItem(key);
  } catch {
    /* In-session reconciliation still works. */
  }
}

// The write queue stays reserved until we know the outcome. A retry of
// verification can only read. It never repeats a write or calls a provider.
async function reconcile(marker, api, waitForCheck) {
  for (;;) {
    try {
      const id = marker.workspace;
      // A tab may reconnect to a different database, including after Compose.
      // Only a successful, well-formed list can establish workspace absence.
      const rows = await api("list");
      if (!Array.isArray(rows) || rows.some(row => typeof row?.id !== "string"))
        throw Error("Missing workspace list");
      if (!rows.some(row => row.id === id)) return null;
      const record = await api("read", { id });
      if (record?.value?.id !== id || !Number.isInteger(record.revision))
        throw Error("Missing workspace receipt");
      if (marker.destination && !record.value.conversations.some((c) => c.id === marker.destination))
        return null;
      return record;
    } catch {
      await waitForCheck();
    }
  }
}

export async function commitCreation(marker, write, api, waitForCheck) {
  remember(marker);
  try {
    return await write();
  } catch (error) {
    if (error.rejected) throw error;
    const record = await reconcile(marker, api, waitForCheck);
    if (!record) throw Error("No saved destination was found. Your input is still here. Try again.");
    return { ...record, recovered: true };
  } finally {
    remember(null);
  }
}

export async function restoreCreation(marker, api, waitForCheck) {
  const record = await reconcile(marker, api, waitForCheck);
  remember(null);
  return record;
}
