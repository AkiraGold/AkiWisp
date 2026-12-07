import { AsyncLocalStorage } from "node:async_hooks";
import { LOCAL_USER_ID } from "./user.js";

const storage = new AsyncLocalStorage();

/**
 * Resolve the caller’s user id for this request.
 * Today: always local. Later: session / JWT claim.
 */
export function getRequestUserId(_c) {
  return LOCAL_USER_ID;
}

export function runWithUserId(userId, fn) {
  return storage.run({ userId: userId || LOCAL_USER_ID }, fn);
}

export function currentUserId() {
  return storage.getStore()?.userId || LOCAL_USER_ID;
}
