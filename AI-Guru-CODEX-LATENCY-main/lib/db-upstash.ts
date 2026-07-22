/**
 * Upstash Redis adapter — the "works on Netlify AND Vercel" database.
 *
 * WHY UPSTASH FOR THE TESTING STAGE:
 *   - Pure HTTPS REST (no TCP, no connection pooling) — exactly what
 *     serverless functions on both Netlify and Vercel want; both
 *     platforms even offer it in their integration marketplaces.
 *   - Free tier (500K commands/month) comfortably covers testing.
 *   - Two env vars and it's live — no service accounts, no key JSON,
 *     none of the GOOGLE_CLOUD_KEY_JSON setup pain.
 *
 * Implemented with plain fetch against the Upstash REST API — no npm
 * dependency added. Data model: one Redis HASH per collection
 * ("col:students", "col:subscriptions", …), field = record id, value =
 * the record as JSON. `where()` filters in memory after HGETALL, which
 * is exactly what the Firestore adapter's callers can afford at
 * school-testing scale (the largest collection is a few thousand rows).
 */
import { nanoid } from "nanoid";

function creds() {
  const url   = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error("Upstash is not configured.");
  return { url, token };
}

export function upstashConfigured(): boolean {
  return !!(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

/** One Redis command as a JSON array, e.g. ["HGET","col:students","abc"]. */
async function redis<T = any>(command: (string | number)[]): Promise<T> {
  const { url, token } = creds();
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
    cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(`Upstash: ${data.error || res.status}`);
  return data.result as T;
}

export function upstashCollection<T extends { id: string }>(collectionName: string) {
  const key = `col:${collectionName}`;

  return {
    async all(): Promise<T[]> {
      // HGETALL returns a flat [field, value, field, value, ...] array.
      const flat = await redis<string[]>(["HGETALL", key]);
      const out: T[] = [];
      for (let i = 1; i < (flat?.length || 0); i += 2) {
        try { out.push(JSON.parse(flat[i]) as T); } catch { /* skip a corrupt row rather than fail the list */ }
      }
      return out;
    },

    async byId(id: string): Promise<T | null> {
      const raw = await redis<string | null>(["HGET", key, id]);
      if (!raw) return null;
      try { return JSON.parse(raw) as T; } catch { return null; }
    },

    async create(data: Omit<T, "id">): Promise<T> {
      const id = nanoid(10);
      const record = { ...data, id } as T;
      await redis(["HSET", key, id, JSON.stringify(record)]);
      return record;
    },

    async put(record: T): Promise<T> {
      await redis(["HSET", key, record.id, JSON.stringify(record)]);
      return record;
    },

    async update(id: string, patch: Partial<T>): Promise<T | null> {
      const raw = await redis<string | null>(["HGET", key, id]);
      if (!raw) return null;
      const updated = { ...(JSON.parse(raw) as T), ...patch };
      await redis(["HSET", key, id, JSON.stringify(updated)]);
      return updated;
    },

    async remove(id: string): Promise<boolean> {
      const n = await redis<number>(["HDEL", key, id]);
      return n > 0;
    },

    async where(field: string, value: any): Promise<T[]> {
      const list = await this.all();
      return list.filter(r => (r as any)[field] === value);
    },
  };
}
