export interface CloudHealth {
  firestore: { configured: boolean; ok: boolean; detail: string };
  storage: { configured: boolean; ok: boolean; detail: string };
  auth: { configured: boolean; ok: boolean; detail: string };
}

export async function checkCloudHealth(): Promise<CloudHealth> {
  const result: CloudHealth = {
    firestore: { configured: !!(process.env.GOOGLE_CLOUD_KEY_JSON && process.env.GOOGLE_CLOUD_PROJECT_ID), ok: false, detail: "Not checked" },
    storage: { configured: !!(process.env.GCS_KEY_JSON && process.env.GCS_BUCKET), ok: false, detail: "Not checked" },
    auth: { configured: !!process.env.SESSION_SECRET, ok: false, detail: "Not checked" },
  };

  result.auth.ok = result.auth.configured && (process.env.SESSION_SECRET?.length || 0) >= 32;
  result.auth.detail = result.auth.ok ? "Signed sessions configured." : "Set SESSION_SECRET to at least 32 random characters.";

  if (result.firestore.configured) {
    try {
      const { firestore } = await import("@/lib/firestore");
      await firestore().collection("_health").doc("ping").set({ checkedAt: new Date().toISOString() }, { merge: true });
      result.firestore.ok = true;
      result.firestore.detail = "Read/write connection succeeded.";
    } catch (error: any) {
      result.firestore.detail = error?.message || "Firestore connection failed.";
    }
  } else result.firestore.detail = "Set GOOGLE_CLOUD_KEY_JSON and GOOGLE_CLOUD_PROJECT_ID.";

  if (result.storage.configured) {
    try {
      const { Storage } = await import("@google-cloud/storage");
      const credentials = JSON.parse(process.env.GCS_KEY_JSON!);
      const [exists] = await new Storage({ credentials }).bucket(process.env.GCS_BUCKET!).exists();
      result.storage.ok = exists;
      result.storage.detail = exists ? "Bucket exists and credentials are accepted." : "Configured bucket was not found.";
    } catch (error: any) {
      result.storage.detail = error?.message || "Cloud Storage connection failed.";
    }
  } else result.storage.detail = "Set GCS_KEY_JSON and GCS_BUCKET.";

  return result;
}
