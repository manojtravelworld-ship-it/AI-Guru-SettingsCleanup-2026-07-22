/**
 * Collection helpers — the ONE data-access interface every store uses
 * (students, subscriptions, messages, materials, plans, coupons…),
 * now a DRIVER SWITCH instead of a hard Firestore dependency:
 *
 *   1. UPSTASH_REDIS_REST_URL + _TOKEN set  → Upstash Redis (REST).
 *      The testing-stage default: two env vars, works identically on
 *      Netlify and Vercel, zero Google Cloud setup.
 *   2. else GOOGLE_CLOUD_KEY_JSON set       → Firestore (the original
 *      adapter, kept intact but DEACTIVATED unless its env exists —
 *      the @google-cloud libraries are imported lazily inside this
 *      branch only, so they never even load in testing mode).
 *   3. else                                 → in-memory Map, with a
 *      loud warning: fine for `npm run dev` on localhost, but data
 *      VANISHES between serverless invocations — never deploy on it.
 *
 * Every store keeps calling collectionHelpers<T>(name) exactly as
 * before; swapping databases is an env-var change, not a code change.
 */
import { nanoid } from "nanoid";
import { upstashCollection, upstashConfigured } from "./db-upstash";

type Helpers<T extends { id: string }> = {
  all(): Promise<T[]>;
  byId(id: string): Promise<T | null>;
  create(data: Omit<T, "id">): Promise<T>;
  /** Write a record with a caller-chosen id (upsert). */
  put(record: T): Promise<T>;
  update(id: string, patch: Partial<T>): Promise<T | null>;
  remove(id: string): Promise<boolean>;
  where(field: string, value: any): Promise<T[]>;
};

// ── Driver 2: Firestore (lazy — Google Cloud code loads only if used) ──
function firestoreCollection<T extends { id: string }>(collectionName: string): Helpers<T> {
  const col = async () => {
    const { firestore } = await import("./firestore");
    return firestore().collection(collectionName);
  };
  return {
    async all() {
      const snap = await (await col()).get();
      return snap.docs.map(d => d.data() as T);
    },
    async byId(id) {
      const doc = await (await col()).doc(id).get();
      return doc.exists ? (doc.data() as T) : null;
    },
    async create(data) {
      const id = nanoid(10);
      const record = { ...data, id } as T;
      await (await col()).doc(id).set(record);
      return record;
    },
    async put(record) {
      await (await col()).doc(record.id).set(record);
      return record;
    },
    async update(id, patch) {
      const ref = (await col()).doc(id);
      const doc = await ref.get();
      if (!doc.exists) return null;
      await ref.set(patch, { merge: true });
      return (await ref.get()).data() as T;
    },
    async remove(id) {
      const ref = (await col()).doc(id);
      const doc = await ref.get();
      if (!doc.exists) return false;
      await ref.delete();
      return true;
    },
    async where(field, value) {
      const snap = await (await col()).where(field, "==", value).get();
      return snap.docs.map(d => d.data() as T);
    },
  };
}

// ── Driver 3: in-memory (local dev only) ──
const memory = new Map<string, Map<string, any>>();
let warned = false;
function memoryCollection<T extends { id: string }>(collectionName: string): Helpers<T> {
  if (!warned) {
    warned = true;
    console.warn(
      "[db] No database configured — using IN-MEMORY storage. Fine for localhost, " +
      "but all data vanishes between serverless invocations. Set UPSTASH_REDIS_REST_URL " +
      "+ UPSTASH_REDIS_REST_TOKEN (recommended for Netlify/Vercel testing) or GOOGLE_CLOUD_KEY_JSON.",
    );
  }
  const table = () => {
    if (!memory.has(collectionName)) memory.set(collectionName, new Map());
    return memory.get(collectionName)!;
  };
  return {
    async all() { return Array.from(table().values()); },
    async byId(id) { return table().get(id) ?? null; },
    async create(data) {
      const record = { ...data, id: nanoid(10) } as T;
      table().set(record.id, record);
      return record;
    },
    async put(record) { table().set(record.id, record); return record; },
    async update(id, patch) {
      const cur = table().get(id);
      if (!cur) return null;
      const next = { ...cur, ...patch };
      table().set(id, next);
      return next;
    },
    async remove(id) { return table().delete(id); },
    async where(field, value) { return (await this.all()).filter(r => (r as any)[field] === value); },
  };
}

export function collectionHelpers<T extends { id: string }>(collectionName: string): Helpers<T> {
  if (upstashConfigured()) return upstashCollection<T>(collectionName);
  if (process.env.GOOGLE_CLOUD_KEY_JSON) return firestoreCollection<T>(collectionName);
  return memoryCollection<T>(collectionName);
}
