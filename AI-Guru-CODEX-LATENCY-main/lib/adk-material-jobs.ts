import { nanoid } from "nanoid";
import { firestore } from "@/lib/firestore";

export type AdkJobStatus = "queued" | "processing" | "completed" | "failed" | "cancelled";
export type AdkMaterialJob = {
  id: string;
  ownerId: string;
  status: AdkJobStatus;
  stage: string;
  progress: number;
  input: Record<string, unknown>;
  prompt: string;
  result?: unknown;
  error?: string;
  taskName?: string;
  lockExpiresAt?: string;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
};

const collection = () => firestore().collection("adkMaterialJobs");
export const adkMaterialJobs = {
  async create(record: Omit<AdkMaterialJob, "id">): Promise<AdkMaterialJob> {
    const full = { ...record, id: nanoid(16) } as AdkMaterialJob;
    await collection().doc(full.id).set(full);
    return full;
  },
  async byId(id: string): Promise<AdkMaterialJob | null> {
    const snap = await collection().doc(id).get();
    return snap.exists ? (snap.data() as AdkMaterialJob) : null;
  },
  async update(id: string, patch: Partial<AdkMaterialJob>): Promise<AdkMaterialJob | null> {
    const ref = collection().doc(id);
    const snap = await ref.get();
    if (!snap.exists) return null;
    await ref.set(patch, { merge: true });
    return (await ref.get()).data() as AdkMaterialJob;
  },
};
