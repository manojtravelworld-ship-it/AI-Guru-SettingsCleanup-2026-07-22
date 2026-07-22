/**
 * File storage — same five exports as the original GCS adapter, now
 * SELF-DEACTIVATING:
 *
 *   GCS_KEY_JSON set  → real Google Cloud Storage (unchanged behaviour;
 *                       @google-cloud/storage is imported lazily inside
 *                       this branch only, so Google Cloud code never
 *                       loads without its env).
 *   otherwise         → TESTING MODE: small files (kitchen page photos,
 *                       message attachments, generated images) are
 *                       stored in the database itself ("stored_files"
 *                       collection, base64) and served by
 *                       /api/files/[id]. Large files belong on Google
 *                       Drive links (materials source "drive"), which
 *                       needs no credentials at all — that's the
 *                       "use Google Drive for students and admin" path.
 *
 * Call sites are untouched: uploadToGCS / signedDownloadUrl /
 * downloadFromGCS / listGCSFolder keep their signatures, they just do
 * the right thing for the configured backend.
 *
 * Testing-mode size cap: ~700 KB per file — Upstash's free-tier request
 * limit is 1 MB and base64 costs +33%. The kitchen's 2× page JPEGs are
 * ~150–400 KB, comfortably inside; anything bigger gets a clear error
 * telling the admin to use a Drive link or configure GCS.
 */
import { collectionHelpers } from "@/lib/firestore-collection";

const MAX_DB_FILE_BYTES = 700 * 1024;

interface StoredFile {
  id: string;          // base64url of the object name — derivable, so
                       // signedDownloadUrl(objectName) needs no lookup table
  name: string;
  contentType: string;
  dataB64: string;
  size: number;
  createdAt: string;
}

const filesCol = collectionHelpers<StoredFile>("stored_files");

function gcsConfigured() { return !!process.env.GCS_KEY_JSON; }

function nameToId(objectName: string): string {
  return Buffer.from(objectName, "utf8").toString("base64url");
}

async function getBucket() {
  const { Storage } = await import("@google-cloud/storage");
  const credentials = JSON.parse(process.env.GCS_KEY_JSON!);
  const bucket = process.env.GCS_BUCKET;
  if (!bucket) throw new Error("Set GCS_BUCKET in .env.local.");
  return new Storage({ credentials }).bucket(bucket);
}

export async function listGCSFolder(prefix = ""): Promise<{
  name: string; size: number; updated: string; contentType: string;
}[]> {
  if (gcsConfigured()) {
    const [files] = await (await getBucket()).getFiles({ prefix, delimiter: "/" });
    return files.map(f => ({
      name:        f.name,
      size:        Number(f.metadata.size || 0),
      updated:     f.metadata.updated || "",
      contentType: f.metadata.contentType || "application/octet-stream",
    }));
  }
  const all = await filesCol.all();
  return all
    .filter(f => f.name.startsWith(prefix))
    .map(f => ({ name: f.name, size: f.size, updated: f.createdAt, contentType: f.contentType }));
}

/** GCS: 1-hour signed URL. Testing mode: the app's own /api/files route. */
export async function signedDownloadUrl(objectName: string): Promise<string> {
  if (gcsConfigured()) {
    const [url] = await (await getBucket())
      .file(objectName)
      .getSignedUrl({ action: "read", expires: Date.now() + 60 * 60 * 1000 });
    return url;
  }
  return `/api/files/${nameToId(objectName)}`;
}

export async function uploadToGCS(
  objectName: string,
  bytes: Buffer,
  contentType: string,
  options?: { ownerId?: string; source?: string; cacheControl?: string },
): Promise<void> {
  if (gcsConfigured()) {
    await (await getBucket()).file(objectName).save(bytes, {
      contentType, resumable: false,
      validation: "crc32c",
      metadata: {
        cacheControl: options?.cacheControl || "private, max-age=0, no-store",
        metadata: { ownerId: options?.ownerId || "", source: options?.source || "ai-guru" },
      },
    });
    return;
  }
  if (bytes.length > MAX_DB_FILE_BYTES) {
    throw new Error(
      `Testing-mode storage caps files at ${Math.round(MAX_DB_FILE_BYTES / 1024)} KB ` +
      `(this one is ${Math.round(bytes.length / 1024)} KB). Use a Google Drive link for large files, ` +
      "or set GCS_KEY_JSON to enable Cloud Storage.",
    );
  }
  const id = nameToId(objectName);
  const record: StoredFile = {
    id, name: objectName, contentType,
    dataB64: bytes.toString("base64"),
    size: bytes.length,
    createdAt: new Date().toISOString(),
  };
  // Upsert by derived id — re-uploading the same object name overwrites,
  // matching GCS semantics.
  await filesCol.put(record);
}

export async function downloadFromGCS(objectName: string): Promise<{ bytes: Buffer; contentType: string }> {
  if (gcsConfigured()) {
    const file = (await getBucket()).file(objectName);
    const [bytes] = await file.download();
    const [metadata] = await file.getMetadata();
    return { bytes, contentType: metadata.contentType || "application/octet-stream" };
  }
  const rec = await filesCol.byId(nameToId(objectName));
  if (!rec) throw new Error(`File not found in testing-mode storage: ${objectName}`);
  return { bytes: Buffer.from(rec.dataB64, "base64"), contentType: rec.contentType };
}

export function gcsNameToFileType(name: string): "pdf" | "image" | "video" | "other" {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  if (ext === "pdf")                             return "pdf";
  if (["jpg","jpeg","png","webp"].includes(ext)) return "image";
  if (["mp4","webm","mkv"].includes(ext))        return "video";
  return "other";
}
