import type { SyncStatus } from '../../types/user';
import { readUserStore, writeUserStore } from './offlineStore';

export type PendingMutationKind =
  | 'habit_entry_set'
  | 'habit_entry_delete'
  | 'daily_metric_upsert'
  | 'hero_banner_set'
  | 'calendar_planner_set';

export interface PendingMutation {
  id: string; // Deterministic dedup key
  kind: PendingMutationKind;
  payload: Record<string, unknown>;
  clientUpdatedAt: number; // Epoch ms for deterministic Last-Write-Wins resolution
}

const QUEUE_KEY = 'pending_mutations';

export function getPendingMutations(uid: string): PendingMutation[] {
  return readUserStore<PendingMutation[]>(uid, QUEUE_KEY, []);
}

export function enqueueMutation(uid: string, mutation: PendingMutation): PendingMutation[] {
  const existing = getPendingMutations(uid);
  const index = existing.findIndex((item) => item.id === mutation.id);
  const next = [...existing];
  if (index >= 0) {
    // Last-write-wins per deterministic document ID
    if (mutation.clientUpdatedAt >= existing[index].clientUpdatedAt) {
      next[index] = mutation;
    }
  } else {
    next.push(mutation);
  }
  writeUserStore(uid, QUEUE_KEY, next);
  return next;
}

export function removeMutation(
  uid: string,
  id: string,
  expectedClientUpdatedAt?: number
): PendingMutation[] {
  const next = getPendingMutations(uid).filter((item) => {
    if (item.id !== id) return true;
    if (
      typeof expectedClientUpdatedAt === 'number' &&
      item.clientUpdatedAt > expectedClientUpdatedAt
    ) {
      return true;
    }
    return false;
  });
  writeUserStore(uid, QUEUE_KEY, next);
  return next;
}

export function getPendingCount(uid: string | null): number {
  return uid ? getPendingMutations(uid).length : 0;
}

export function createInitialSyncStatus(uid: string | null): SyncStatus {
  const pendingCount = getPendingCount(uid);
  const isOnline =
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
      ? navigator.onLine
      : true;
  return {
    status: !isOnline ? 'offline' : pendingCount > 0 ? 'idle' : uid ? 'syncing' : 'idle',
    pendingCount,
    lastSyncedAt: null,
    errorMessage: null,
  };
}
