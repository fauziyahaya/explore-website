import { can, type Member, type Permission, type Role, type Workspace } from '@smartspend/core';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { db, paths } from './firebase';

export function requireAuth(req: CallableRequest<unknown>): string {
  if (!req.auth?.uid) throw new HttpsError('unauthenticated', 'Please sign in.');
  return req.auth.uid;
}

export interface MemberContext {
  uid: string;
  role: Role;
  member: Member;
  workspace: Workspace;
}

/**
 * Role-based access control enforced on the server. Every callable that reads
 * or writes workspace data goes through here; the client UI hides actions but
 * is never trusted.
 */
export async function requireMember(uid: string, workspaceId: unknown, permission?: Permission): Promise<MemberContext> {
  if (typeof workspaceId !== 'string' || !/^[A-Za-z0-9_-]{3,64}$/.test(workspaceId)) {
    throw new HttpsError('invalid-argument', 'Invalid workspace.');
  }
  const [wsSnap, memberSnap] = await db.getAll(db.doc(paths.workspace(workspaceId)), db.doc(paths.member(workspaceId, uid)));
  if (!wsSnap!.exists || !memberSnap!.exists) throw new HttpsError('permission-denied', 'You are not a member of this workspace.');
  const member = memberSnap!.data() as Member;
  if (!member.active) throw new HttpsError('permission-denied', 'Your membership is inactive.');
  if (permission && !can(member.role, permission)) {
    throw new HttpsError('permission-denied', `Your role (${member.role}) cannot perform this action.`);
  }
  return { uid, role: member.role, member, workspace: { ...(wsSnap!.data() as Workspace), id: workspaceId } };
}

export function str(v: unknown, field: string, max = 500): string {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new HttpsError('invalid-argument', `${field} is required.`);
  return v.trim();
}

export function optStr(v: unknown, max = 500): string | null {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || v.length > max) throw new HttpsError('invalid-argument', 'Invalid text value.');
  return v.trim();
}

export function isoDate(v: unknown, field: string): string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new HttpsError('invalid-argument', `${field} must be YYYY-MM-DD.`);
  return v;
}
