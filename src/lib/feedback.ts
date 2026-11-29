const SECRET = /bearer\s+\S+|eyJ[A-Za-z0-9_-]{8,}|service_role|password\s*[:=]|postgres:\/\/|supabase_service/i;

function safeMessage(error: unknown) {
  const raw = error instanceof Error ? error.message.trim() : "";
  if (!raw || SECRET.test(raw) || raw.length > 180) return "";
  return raw;
}

export function publicError(error: unknown, fallback = "Something went wrong. Try again.", online = true) {
  if (!online) return "You are offline. Check the connection and try again.";
  const status = typeof error === "object" && error && "status" in error ? Number((error as { status?: number }).status) : 0;
  if (status === 429) return "Too many attempts. Wait a moment and try again.";
  const safe = safeMessage(error);
  if (status === 401) return "Your session has ended. Sign in again.";
  if (status === 403) return safe || "You are not allowed to do that.";
  if (status === 409) return safe || "That was saved by someone else. The till has the latest figures.";
  return safe || fallback;
}

export function reuseSaleId(current: { id: string; key: string } | null, created: string, key: string) {
  if (current && current.key === key) return current.id;
  return created;
}

export function chargeKeyChanged(current: { key: string } | null, key: string) {
  return Boolean(current) && current.key !== key;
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
