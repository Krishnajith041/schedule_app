import type {
  AccessRequest,
  CateringEvent,
  CloudSyncConfig,
  FoodCategory,
  FoodItem,
  WorkspaceMember,
} from '../types';
import {
  getCurrentIdToken,
  getDefaultDatabaseUrl,
  getDefaultWorkspaceId,
  isFirebaseConfigured,
} from './firebase';

const CLOUD_CONFIG_KEY = 'catering_cloud_config_v1';
const BROADCAST_CHANNEL_NAME = 'caterplan_sync_channel';

// Cross-tab broadcast channel for real-time updates within the same device
const broadcastChannel =
  typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel(BROADCAST_CHANNEL_NAME)
    : null;

export function cleanFirebaseUrl(url: string): string {
  if (!url) return '';
  let cleaned = url.trim();
  cleaned = cleaned.replace(/\.json\/?$/, '');
  cleaned = cleaned.replace(/\/+$/, '');
  return cleaned;
}

export function sanitizeWorkspaceId(ws: string | undefined): string {
  const cleaned = (ws || '').trim().replace(/[.#$[\]/]/g, '-');
  return cleaned || getDefaultWorkspaceId();
}

export function getInitialCloudConfig(): CloudSyncConfig {
  const defaultDbUrl = getDefaultDatabaseUrl();
  const defaultWorkspace = getDefaultWorkspaceId();
  const configured = isFirebaseConfigured();

  const defaultConfig: CloudSyncConfig = {
    enabled: configured,
    workspaceId: defaultWorkspace,
    firebaseUrl: defaultDbUrl,
    autoSyncIntervalMs: 5000,
  };

  if (typeof window === 'undefined') return defaultConfig;

  let requestedWorkspace = '';
  try {
    const currentUrl = new URL(window.location.href);
    requestedWorkspace = currentUrl.searchParams.get('ws') || '';
    if (!requestedWorkspace && window.location.hash.includes('?')) {
      const hashQuery = window.location.hash.substring(window.location.hash.indexOf('?') + 1);
      requestedWorkspace = new URLSearchParams(hashQuery).get('ws') || '';
    }
  } catch {
    // ignore invalid URL
  }

  try {
    const raw = localStorage.getItem(CLOUD_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CloudSyncConfig>;
      const resolvedWorkspace = requestedWorkspace
        ? sanitizeWorkspaceId(decodeURIComponent(requestedWorkspace))
        : sanitizeWorkspaceId(parsed.workspaceId || defaultWorkspace);

      const resolved: CloudSyncConfig = {
        enabled: configured ? (parsed.enabled ?? true) : false,
        workspaceId: resolvedWorkspace,
        // Always bind to the trusted project database URL from env config
        firebaseUrl: defaultDbUrl,
        autoSyncIntervalMs: parsed.autoSyncIntervalMs || 5000,
        lastSyncedAt: parsed.lastSyncedAt,
        lastSyncedStaff: parsed.lastSyncedStaff,
      };
      if (requestedWorkspace) {
        saveCloudSyncConfig(resolved);
      }
      return resolved;
    }
  } catch (err) {
    console.warn('Failed loading cloud sync config', err);
  }

  if (requestedWorkspace) {
    const wsConfig: CloudSyncConfig = {
      ...defaultConfig,
      workspaceId: sanitizeWorkspaceId(decodeURIComponent(requestedWorkspace)),
    };
    saveCloudSyncConfig(wsConfig);
    return wsConfig;
  }

  return defaultConfig;
}

export function saveCloudSyncConfig(config: CloudSyncConfig): void {
  try {
    const safeConfig: CloudSyncConfig = {
      ...config,
      workspaceId: sanitizeWorkspaceId(config.workspaceId),
      firebaseUrl: getDefaultDatabaseUrl(),
    };
    localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(safeConfig));
  } catch (err) {
    console.warn('Failed saving cloud sync config', err);
  }
}

export function enableCloudSyncConfig(workspaceId?: string): CloudSyncConfig {
  const current = getInitialCloudConfig();
  const next: CloudSyncConfig = {
    ...current,
    enabled: isFirebaseConfigured(),
    workspaceId: workspaceId ? sanitizeWorkspaceId(workspaceId) : current.workspaceId,
    firebaseUrl: getDefaultDatabaseUrl(),
  };
  saveCloudSyncConfig(next);
  return next;
}

async function authenticatedRtdbFetch(
  path: string,
  options: RequestInit = {}
): Promise<Response | null> {
  const baseUrl = cleanFirebaseUrl(getDefaultDatabaseUrl());
  if (!baseUrl || !isFirebaseConfigured()) return null;

  let token = await getCurrentIdToken(false);
  if (!token) return null;

  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const buildUrl = (t: string) => `${baseUrl}${cleanPath}.json?auth=${encodeURIComponent(t)}`;

  let res = await fetch(buildUrl(token), options);
  if (res.status === 401) {
    token = await getCurrentIdToken(true);
    if (!token) return res;
    res = await fetch(buildUrl(token), options);
  }
  return res;
}

// ─── Events ─────────────────────────────────────────────────────────────────

export async function pushEventToCloud(
  event: CateringEvent,
  config: CloudSyncConfig,
  currentStaff?: string
): Promise<boolean> {
  broadcastChannel?.postMessage({
    type: 'EVENT_MUTATED',
    action: 'SAVE',
    event,
    staff: currentStaff || event.updatedBy?.username || event.createdBy?.username || 'Staff',
  });

  if (!config.enabled || !isFirebaseConfigured()) return false;
  const ws = sanitizeWorkspaceId(config.workspaceId);

  try {
    const res = await authenticatedRtdbFetch(
      `/workspaces/${encodeURIComponent(ws)}/events/${encodeURIComponent(event.id)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(event),
      }
    );
    return !!res?.ok;
  } catch (err) {
    console.warn('Error pushing event to cloud', err);
    return false;
  }
}

export async function deleteEventFromCloud(
  eventId: string,
  config: CloudSyncConfig,
  currentStaff?: string
): Promise<boolean> {
  broadcastChannel?.postMessage({
    type: 'EVENT_MUTATED',
    action: 'DELETE',
    eventId,
    staff: currentStaff || 'Staff',
  });

  if (!config.enabled || !isFirebaseConfigured()) return false;
  const ws = sanitizeWorkspaceId(config.workspaceId);

  try {
    const res = await authenticatedRtdbFetch(
      `/workspaces/${encodeURIComponent(ws)}/events/${encodeURIComponent(eventId)}`,
      { method: 'DELETE' }
    );
    return !!res?.ok;
  } catch (err) {
    console.warn('Error deleting event from cloud', err);
    return false;
  }
}

export async function fetchEventsFromCloud(
  config: CloudSyncConfig
): Promise<CateringEvent[] | null> {
  if (!config.enabled || !isFirebaseConfigured()) return null;
  const ws = sanitizeWorkspaceId(config.workspaceId);

  try {
    const res = await authenticatedRtdbFetch(`/workspaces/${encodeURIComponent(ws)}/events`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (!res || !res.ok) return null;

    const data = await res.json();
    if (!data) return [];

    if (Array.isArray(data)) {
      return data.filter(Boolean) as CateringEvent[];
    }
    if (typeof data === 'object') {
      return Object.values(data).filter(Boolean) as CateringEvent[];
    }
    return [];
  } catch (err) {
    console.warn('Error fetching events from cloud', err);
    return null;
  }
}

// ─── Menu ───────────────────────────────────────────────────────────────────

export async function pushMenuToCloud(
  categories: FoodCategory[],
  foodItems: FoodItem[],
  config: CloudSyncConfig,
  currentStaff?: string
): Promise<boolean> {
  broadcastChannel?.postMessage({
    type: 'MENU_MUTATED',
    staff: currentStaff || 'Admin',
  });

  if (!config.enabled || !isFirebaseConfigured()) return false;
  const ws = sanitizeWorkspaceId(config.workspaceId);

  try {
    const res = await authenticatedRtdbFetch(`/workspaces/${encodeURIComponent(ws)}/menu`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        categories,
        foodItems,
        updatedAt: new Date().toISOString(),
        updatedBy: currentStaff || 'Admin',
      }),
    });
    return !!res?.ok;
  } catch (err) {
    console.warn('Error pushing menu to cloud', err);
    return false;
  }
}

export async function fetchMenuFromCloud(
  config: CloudSyncConfig
): Promise<{ categories: FoodCategory[]; foodItems: FoodItem[]; updatedAt?: string; updatedBy?: string } | null> {
  if (!config.enabled || !isFirebaseConfigured()) return null;
  const ws = sanitizeWorkspaceId(config.workspaceId);

  try {
    const res = await authenticatedRtdbFetch(`/workspaces/${encodeURIComponent(ws)}/menu`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (!res || !res.ok) return null;

    const data = await res.json();
    if (!data || typeof data !== 'object') return null;

    const categories: FoodCategory[] = Array.isArray(data.categories)
      ? data.categories.filter(Boolean)
      : typeof data.categories === 'object' && data.categories !== null
      ? Object.values(data.categories).filter(Boolean)
      : [];

    const foodItems: FoodItem[] = Array.isArray(data.foodItems)
      ? data.foodItems.filter(Boolean)
      : typeof data.foodItems === 'object' && data.foodItems !== null
      ? Object.values(data.foodItems).filter(Boolean)
      : [];

    return {
      categories,
      foodItems,
      updatedAt: data.updatedAt,
      updatedBy: data.updatedBy,
    };
  } catch (err) {
    console.warn('Error fetching menu from cloud', err);
    return null;
  }
}

// ─── Workspace Membership & Access Requests ─────────────────────────────────

export async function fetchMyMembership(
  workspaceId: string,
  uid: string
): Promise<{ status: 'ok'; member: WorkspaceMember | null } | { status: 'unauthenticated' | 'denied' | 'error' }> {
  const ws = sanitizeWorkspaceId(workspaceId);
  try {
    const res = await authenticatedRtdbFetch(
      `/workspaces/${encodeURIComponent(ws)}/members/${encodeURIComponent(uid)}`,
      { method: 'GET', headers: { Accept: 'application/json' } }
    );
    if (!res) return { status: 'unauthenticated' };
    if (res.status === 401) return { status: 'unauthenticated' };
    if (res.status === 403) return { status: 'denied' };
    if (!res.ok) return { status: 'error' };
    const data = await res.json();
    if (!data || typeof data !== 'object') return { status: 'ok', member: null };
    return { status: 'ok', member: data as WorkspaceMember };
  } catch {
    return { status: 'error' };
  }
}

export async function touchMyLastLogin(workspaceId: string, uid: string): Promise<void> {
  const ws = sanitizeWorkspaceId(workspaceId);
  try {
    await authenticatedRtdbFetch(
      `/workspaces/${encodeURIComponent(ws)}/members/${encodeURIComponent(uid)}/lastLoginAt`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(new Date().toISOString()),
      }
    );
  } catch {
    // Non-critical telemetry update
  }
}

export async function fetchWorkspaceMembers(workspaceId: string): Promise<WorkspaceMember[] | null> {
  const ws = sanitizeWorkspaceId(workspaceId);
  try {
    const res = await authenticatedRtdbFetch(`/workspaces/${encodeURIComponent(ws)}/members`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res || !res.ok) return null;
    const data = await res.json();
    if (!data || typeof data !== 'object') return [];
    return Object.values(data).filter(Boolean) as WorkspaceMember[];
  } catch (err) {
    console.warn('Error fetching workspace members', err);
    return null;
  }
}

export async function saveWorkspaceMember(
  workspaceId: string,
  member: WorkspaceMember
): Promise<{ ok: boolean; error?: string }> {
  const ws = sanitizeWorkspaceId(workspaceId);
  try {
    const res = await authenticatedRtdbFetch(
      `/workspaces/${encodeURIComponent(ws)}/members/${encodeURIComponent(member.uid)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(member),
      }
    );
    if (!res) return { ok: false, error: 'Not authenticated with Firebase.' };
    if (res.status === 401 || res.status === 403) {
      return { ok: false, error: 'Permission denied by Realtime Database Security Rules.' };
    }
    if (!res.ok) return { ok: false, error: `Server returned HTTP ${res.status}.` };

    broadcastChannel?.postMessage({ type: 'USERS_MUTATED' });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error.' };
  }
}

export async function removeWorkspaceMember(
  workspaceId: string,
  uid: string
): Promise<{ ok: boolean; error?: string }> {
  const ws = sanitizeWorkspaceId(workspaceId);
  try {
    const res = await authenticatedRtdbFetch(
      `/workspaces/${encodeURIComponent(ws)}/members/${encodeURIComponent(uid)}`,
      { method: 'DELETE' }
    );
    if (!res) return { ok: false, error: 'Not authenticated with Firebase.' };
    if (res.status === 401 || res.status === 403) {
      return { ok: false, error: 'Permission denied by Realtime Database Security Rules.' };
    }
    if (!res.ok) return { ok: false, error: `Server returned HTTP ${res.status}.` };

    broadcastChannel?.postMessage({ type: 'USERS_MUTATED' });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error.' };
  }
}

export async function fetchMyAccessRequest(
  workspaceId: string,
  uid: string
): Promise<AccessRequest | null> {
  const ws = sanitizeWorkspaceId(workspaceId);
  try {
    const res = await authenticatedRtdbFetch(
      `/workspaces/${encodeURIComponent(ws)}/accessRequests/${encodeURIComponent(uid)}`,
      { method: 'GET', headers: { Accept: 'application/json' } }
    );
    if (!res || !res.ok) return null;
    const data = await res.json();
    return data && typeof data === 'object' ? (data as AccessRequest) : null;
  } catch {
    return null;
  }
}

export async function submitAccessRequest(
  workspaceId: string,
  request: AccessRequest
): Promise<{ ok: boolean; error?: string }> {
  const ws = sanitizeWorkspaceId(workspaceId);
  try {
    const res = await authenticatedRtdbFetch(
      `/workspaces/${encodeURIComponent(ws)}/accessRequests/${encodeURIComponent(request.uid)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      }
    );
    if (!res) return { ok: false, error: 'Not authenticated with Firebase.' };
    if (res.status === 401 || res.status === 403) {
      return { ok: false, error: 'Unable to submit request (check database rules or existing membership).' };
    }
    if (!res.ok) return { ok: false, error: `Server returned HTTP ${res.status}.` };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error.' };
  }
}

export async function fetchAccessRequests(workspaceId: string): Promise<AccessRequest[] | null> {
  const ws = sanitizeWorkspaceId(workspaceId);
  try {
    const res = await authenticatedRtdbFetch(
      `/workspaces/${encodeURIComponent(ws)}/accessRequests`,
      { method: 'GET', headers: { Accept: 'application/json' } }
    );
    if (!res || !res.ok) return null;
    const data = await res.json();
    if (!data || typeof data !== 'object') return [];
    return Object.values(data).filter(Boolean) as AccessRequest[];
  } catch {
    return null;
  }
}

export async function deleteAccessRequest(
  workspaceId: string,
  uid: string
): Promise<boolean> {
  const ws = sanitizeWorkspaceId(workspaceId);
  try {
    const res = await authenticatedRtdbFetch(
      `/workspaces/${encodeURIComponent(ws)}/accessRequests/${encodeURIComponent(uid)}`,
      { method: 'DELETE' }
    );
    return !!res?.ok;
  } catch {
    return false;
  }
}

// ─── Connection Diagnostics & Invite Link ───────────────────────────────────

export async function testCloudConnection(
  workspaceId: string
): Promise<{ success: boolean; message: string; count?: number }> {
  if (!isFirebaseConfigured()) {
    return {
      success: false,
      message: 'Firebase Web App configuration (VITE_FIREBASE_*) is missing in environment variables.',
    };
  }

  const ws = sanitizeWorkspaceId(workspaceId);
  const token = await getCurrentIdToken();
  if (!token) {
    return {
      success: false,
      message: 'Sign in with Firebase Authentication first before testing the workspace connection.',
    };
  }

  try {
    const res = await authenticatedRtdbFetch(`/workspaces/${encodeURIComponent(ws)}/events`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (!res) {
      return { success: false, message: 'Firebase database URL or authentication session is missing.' };
    }

    if (res.status === 401) {
      return {
        success: false,
        message: 'Authentication failed (401). Please sign out and sign back in.',
      };
    }

    if (res.status === 403) {
      return {
        success: false,
        message: `Permission denied (403): Your signed-in account does not have workspace membership in "${ws}", or database.rules.json has not been deployed.`,
      };
    }

    if (!res.ok) {
      return { success: false, message: `Server returned HTTP status ${res.status} (${res.statusText})` };
    }

    const data = await res.json();
    let count = 0;
    if (Array.isArray(data)) count = data.filter(Boolean).length;
    else if (typeof data === 'object' && data !== null) count = Object.keys(data).length;

    return {
      success: true,
      message: `Authenticated connection verified. Found ${count} event(s) in workspace "${ws}".`,
      count,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      message: `Network error: Could not reach Firebase Realtime Database (${message}).`,
    };
  }
}

export function generateTeamInviteLink(config: CloudSyncConfig): string {
  if (typeof window === 'undefined') return '';
  const origin = window.location.origin;
  const pathname = window.location.pathname.replace(/\/+$/, '');
  const encodedWs = encodeURIComponent(sanitizeWorkspaceId(config.workspaceId));
  return `${origin}${pathname}/?ws=${encodedWs}#/login`;
}

export function onBroadcastUpdate(
  callback: (data: {
    type: 'EVENT_MUTATED' | 'MENU_MUTATED' | 'USERS_MUTATED';
    action?: 'SAVE' | 'DELETE';
    event?: CateringEvent;
    eventId?: string;
    staff?: string;
  }) => void
): () => void {
  if (!broadcastChannel) return () => {};

  const handler = (e: MessageEvent) => {
    if (
      e.data &&
      (e.data.type === 'EVENT_MUTATED' ||
        e.data.type === 'MENU_MUTATED' ||
        e.data.type === 'USERS_MUTATED')
    ) {
      callback(e.data);
    }
  };

  broadcastChannel.addEventListener('message', handler);
  return () => {
    broadcastChannel.removeEventListener('message', handler);
  };
}
