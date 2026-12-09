import { eq } from "drizzle-orm";
import { db } from "./db.js";
import { userSettings } from "./schema.js";

export async function getMemoryModelId(userId) {
  const [row] = await db
    .select({ memoryModelId: userSettings.memoryModelId })
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);
  return row?.memoryModelId || null;
}

export async function setMemoryModelId(userId, modelId) {
  const value = String(modelId || "").trim() || null;
  await db
    .insert(userSettings)
    .values({ userId, memoryModelId: value, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: userSettings.userId,
      set: { memoryModelId: value, updatedAt: new Date() },
    });
  return value;
}
