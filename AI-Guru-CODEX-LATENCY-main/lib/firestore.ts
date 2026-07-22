/**
 * Firestore connection — the single source of truth for every server-side
 * data store in the app (students, subscriptions, downloads, messages,
 * study materials).
 *
 * WHY FIRESTORE, NOT LOCAL JSON FILES:
 *   Serverless platforms (Vercel, Netlify) run functions with ephemeral,
 *   often read-only filesystems — anything written to disk during a
 *   request can vanish on the next cold start or deploy. A real hosted
 *   database is required regardless of where this app ends up deployed.
 *   Firestore was chosen because:
 *     - Works identically from serverless functions AND a VPS (plain
 *       HTTPS calls — no persistent connection or server process needed)
 *     - Free tier: 1 GB storage, 50K reads / 20K writes per day —
 *       comfortably covers a school-scale student base
 *     - Same GCP account already used for Cloud Storage materials
 *       (lib/storage/gcs.ts) — one service account, two permissions
 *
 * SETUP:
 *   1. Google Cloud Console → Firestore → Create database (Native mode)
 *   2. IAM → your service account → grant "Cloud Datastore User" role
 *      (can be the SAME service account used for GCS_KEY_JSON — just
 *      add this role to it — or a separate one, your choice)
 *   3. Put the service account JSON in GOOGLE_CLOUD_KEY_JSON (.env.local
 *      / Vercel / Netlify environment variables)
 *   4. Set GOOGLE_CLOUD_PROJECT_ID to your GCP project ID
 */

import { initializeApp, getApps, cert, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

let app: App | null = null;
let db: Firestore | null = null;

function getApp(): App {
  if (app) return app;
  if (getApps().length > 0) { app = getApps()[0]; return app; }

  const keyJson = process.env.GOOGLE_CLOUD_KEY_JSON;
  const projectId = process.env.GOOGLE_CLOUD_PROJECT_ID;
  if (!keyJson || !projectId) {
    throw new Error(
      "Firestore is not configured. Set GOOGLE_CLOUD_KEY_JSON (service account JSON) " +
      "and GOOGLE_CLOUD_PROJECT_ID in your environment variables.",
    );
  }

  const credentials = JSON.parse(keyJson);
  app = initializeApp({ credential: cert(credentials), projectId });
  return app;
}

export function firestore(): Firestore {
  if (db) return db;
  db = getFirestore(getApp());
  return db;
}
