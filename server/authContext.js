import { AsyncLocalStorage } from "node:async_hooks";

const storage = new AsyncLocalStorage();

export function getRequestUserId(c) {
  const fromContext = c?.get?.("userId");
  if (fromContext) return fromContext;
  return currentUserId();
}

export function runWithUserId(userId, fn) {
  if (!userId) {
    throw new Error("runWithUserId requires a user id");
  }
  return storage.run({ userId }, fn);
}

export function currentUserId() {
  const userId = storage.getStore()?.userId;
  if (!userId) {
    throw new Error("No authenticated user in request context");
  }
  return userId;
}
