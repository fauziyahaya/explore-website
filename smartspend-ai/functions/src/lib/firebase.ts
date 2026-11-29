import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

if (!getApps().length) initializeApp();

export const db: Firestore = getFirestore();
export const auth = () => getAuth();
export const bucket = () => getStorage().bucket();

/** Firestore paths — the single source of truth for the data model. */
export const paths = {
  user: (uid: string) => `users/${uid}`,
  workspace: (wid: string) => `workspaces/${wid}`,
  member: (wid: string, uid: string) => `workspaces/${wid}/members/${uid}`,
  members: (wid: string) => `workspaces/${wid}/members`,
  transaction: (wid: string, tid: string) => `workspaces/${wid}/transactions/${tid}`,
  transactions: (wid: string) => `workspaces/${wid}/transactions`,
  fingerprint: (wid: string, fp: string) => `workspaces/${wid}/fingerprints/${fp}`,
  extraction: (wid: string, eid: string) => `workspaces/${wid}/extractions/${eid}`,
  extractions: (wid: string) => `workspaces/${wid}/extractions`,
  categories: (wid: string) => `workspaces/${wid}/categories`,
  budgets: (wid: string) => `workspaces/${wid}/budgets`,
  dimensions: (wid: string) => `workspaces/${wid}/dimensions`,
  audit: (wid: string) => `workspaces/${wid}/audit`,
  auditHead: (wid: string) => `workspaces/${wid}/meta/auditHead`,
  categoryMemory: (wid: string) => `workspaces/${wid}/meta/categoryMemory`,
  sheetsState: (wid: string) => `workspaces/${wid}/meta/sheets`,
  reports: (wid: string) => `workspaces/${wid}/reports`,
  invites: (wid: string) => `workspaces/${wid}/invites`,
  /** Server-only. Never readable by clients (see firestore.rules). */
  googleToken: (uid: string) => `private_googleTokens/${uid}`,
  dataRequests: (uid: string) => `private_dataRequests/${uid}`,
};

export const storagePaths = {
  receipt: (wid: string, uid: string, fileId: string, ext: string) => `receipts/${wid}/${uid}/${fileId}.${ext}`,
  report: (wid: string, ref: string, ext: string) => `reports/${wid}/${ref}.${ext}`,
  export: (uid: string, id: string) => `exports/${uid}/${id}.zip`,
};

export const nowIso = () => new Date().toISOString();

/** Calendar date in Malaysia (UTC+8) — receipts and "today" are local dates. */
export function todayMY(d = new Date()): string {
  return new Date(d.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
}
