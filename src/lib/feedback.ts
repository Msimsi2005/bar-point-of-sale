const SECRET = /bearer\s+\S+|eyJ[A-Za-z0-9_-]{8,}|service_role|password\s*[:=]|postgres:\/\/|supabase_service/i;

export function publicError(error: unknown, fallback = "Something went wrong. Try again.", online = true) {
  if (!online) return "You are offline. Check the connection and try again.";
  const status = typeof error === "object" && error && "status" in error ? Number((error as { status?: number }).status) : 0;
  if (status === 401 || status === 403) return "Your session has ended. Sign in again.";
  if (status === 409) return "That was saved by someone else. The till has the latest figures.";
  if (status === 429) return "Too many attempts. Wait a moment and try again.";
  const raw = error instanceof Error ? error.message.trim() : "";
  if (!raw || SECRET.test(raw) || raw.length > 180) return fallback;
  return raw;
}

export function reuseSaleId(current: string | null, created: string) {
  return current ? current : created;
}

export function createClickLock() {
  let held = false;
  return {
    claim() {
      if (held) return false;
      held = true;
      return true;
    },
    release() {
      held = false;
    },
  };
}
