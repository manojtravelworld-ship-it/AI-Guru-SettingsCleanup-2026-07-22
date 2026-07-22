import { NextResponse } from "next/server";
import { collectionHelpers } from "@/lib/firestore-collection";

export const dynamic = "force-dynamic";

interface StoredFile {
  id: string; name: string; contentType: string; dataB64: string; size: number; createdAt: string;
}
const filesCol = collectionHelpers<StoredFile>("stored_files");

/**
 * GET /api/files/[id] — serves testing-mode stored files (the DB-backed
 * fallback in lib/storage/gcs.ts). The id is base64url(objectName),
 * mirroring how GCS signed URLs are keyed by object name. Testing-stage
 * trade-off, stated plainly: unlike signed URLs these links don't
 * expire — acceptable for kitchen page photos and attachments during
 * testing; production should configure GCS (or serve via Drive links).
 */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const rec = await filesCol.byId(params.id);
  if (!rec) return NextResponse.json({ error: "File not found." }, { status: 404 });
  return new Response(Buffer.from(rec.dataB64, "base64"), {
    headers: {
      "Content-Type": rec.contentType,
      "Content-Disposition": "inline",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
