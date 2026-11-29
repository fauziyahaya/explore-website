import { appendAuditEvent, GENESIS_HASH, type AuditEvent } from '@smartspend/core';
import type { Transaction as FsTransaction } from 'firebase-admin/firestore';
import { db, paths } from './firebase';

type AuditInput = Omit<AuditEvent, 'hash' | 'prevHash' | 'sequence'>;

/**
 * Append audit events inside the caller's Firestore transaction so the record
 * change and its audit entry commit atomically. The chain head (sequence +
 * last hash) is a single document, which serialises appends per workspace.
 * Must be called after all reads in the transaction have completed — pass in
 * the head snapshot obtained with readAuditHead().
 */
export async function readAuditHead(t: FsTransaction, workspaceId: string): Promise<{ sequence: number; hash: string }> {
  const snap = await t.get(db.doc(paths.auditHead(workspaceId)));
  return snap.exists ? (snap.data() as { sequence: number; hash: string }) : { sequence: 0, hash: GENESIS_HASH };
}

export function writeAuditEvents(
  t: FsTransaction,
  workspaceId: string,
  head: { sequence: number; hash: string },
  inputs: AuditInput[],
): AuditEvent[] {
  const out: AuditEvent[] = [];
  let prev = head.sequence ? ({ sequence: head.sequence, hash: head.hash } as AuditEvent) : undefined;
  for (const input of inputs) {
    const e = appendAuditEvent(prev ? [prev] : [], input);
    t.create(db.collection(paths.audit(workspaceId)).doc(String(e.sequence).padStart(10, '0')), e);
    out.push(e);
    prev = e;
  }
  if (prev) t.set(db.doc(paths.auditHead(workspaceId)), { sequence: prev.sequence, hash: prev.hash, updatedAt: prev.at });
  return out;
}
