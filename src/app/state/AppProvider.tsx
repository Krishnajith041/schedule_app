import { useReducer, useEffect, useRef, useState, useCallback, type ReactNode } from 'react';
import { AppContext } from './AppContext';
import { useAuth } from './AuthContext';
import { reducer } from './reducer';
import { SEED_CATEGORIES, SEED_FOOD_ITEMS } from './seedData';
import { isFirebaseConfigured, getDefaultDatabaseUrl } from '../lib/firebase';
import {
  getInitialCloudConfig,
  saveCloudSyncConfig,
  fetchEventsFromCloud,
  fetchMenuFromCloud,
  pushMenuToCloud,
  onBroadcastUpdate,
} from '../lib/cloudSync';
import type { AppState, CloudSyncConfig } from '../types';

const STORAGE_KEY = 'catering_scheduler_v1';
const PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours

const defaultState: AppState = {
  categories: SEED_CATEGORIES,
  foodItems: SEED_FOOD_ITEMS,
  events: [],
};

function loadFromStorage(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState;
    const parsed = JSON.parse(raw) as Partial<AppState>;
    return {
      categories: parsed.categories ?? defaultState.categories,
      foodItems: parsed.foodItems ?? defaultState.foodItems,
      events: parsed.events ?? defaultState.events,
    };
  } catch {
    return defaultState;
  }
}

function purgeOldEvents(state: AppState): AppState {
  const today = new Date();
  const cutoff = new Date(today.getFullYear(), today.getMonth() - 3, today.getDate());
  const filtered = state.events.filter(e => {
    const [y, m, d] = e.date.split('-').map(Number);
    const eventDate = new Date(y, m - 1, d);
    return eventDate >= cutoff;
  });
  if (filtered.length === state.events.length) return state;
  return { ...state, events: filtered };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, refreshMembership } = useAuth();

  const [state, dispatch] = useReducer(reducer, undefined, () => {
    const loaded = loadFromStorage();
    return purgeOldEvents(loaded);
  });

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const [cloudConfig, setCloudConfig] = useState<CloudSyncConfig>(() => getInitialCloudConfig());
  const firebaseReady = isFirebaseConfigured();

  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error' | 'disabled'>(
    firebaseReady && cloudConfig.enabled ? 'idle' : 'disabled'
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string | undefined>(cloudConfig.lastSyncedAt);
  const [notification, setNotification] = useState<{
    id: string;
    message: string;
    staff?: string;
    type: 'info' | 'success';
  } | null>(null);

  // Persist to localStorage on every state change
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage quota exceeded - silently ignore
    }
  }, [state]);

  // Purge old events every 24h while the app is open
  useEffect(() => {
    const timer = setInterval(() => {
      dispatch({ type: 'PURGE_OLD_EVENTS' });
    }, PURGE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);

  const updateCloudConfig = useCallback(
    (newConfig: CloudSyncConfig) => {
      const prevWorkspace = cloudConfig.workspaceId;
      setCloudConfig(newConfig);
      saveCloudSyncConfig(newConfig);
      setSyncStatus(isFirebaseConfigured() && newConfig.enabled ? 'idle' : 'disabled');
      if (newConfig.workspaceId !== prevWorkspace) {
        refreshMembership(newConfig.workspaceId);
      }
    },
    [cloudConfig.workspaceId, refreshMembership]
  );

  const dismissNotification = () => setNotification(null);

  // Authenticated cloud sync: only executes when user has verified workspace membership
  const syncNow = useCallback(async () => {
    if (!isFirebaseConfigured() || !cloudConfig.enabled || !isAuthenticated || !user) {
      return;
    }

    setSyncStatus('syncing');
    try {
      const remoteEvents = await fetchEventsFromCloud(cloudConfig);
      if (remoteEvents !== null) {
        const currentLocal = stateRef.current.events;
        const currentMap = new Map(currentLocal.map(e => [e.id, e]));

        let hasChanges = remoteEvents.length !== currentLocal.length;
        let lastChangedEventTitle = '';
        let lastChangedStaff = '';

        if (!hasChanges) {
          for (const rem of remoteEvents) {
            const loc = currentMap.get(rem.id);
            if (!loc) {
              hasChanges = true;
              lastChangedEventTitle = rem.title;
              lastChangedStaff = rem.createdBy?.username || '';
              break;
            }
            if (
              loc.updatedAt !== rem.updatedAt ||
              loc.title !== rem.title ||
              loc.date !== rem.date ||
              loc.venue !== rem.venue
            ) {
              hasChanges = true;
              lastChangedEventTitle = rem.title;
              lastChangedStaff = rem.updatedBy?.username || rem.createdBy?.username || '';
              break;
            }
          }
        }

        if (hasChanges) {
          dispatch({ type: 'MERGE_REMOTE_EVENTS', payload: { events: remoteEvents } });
          if (lastChangedEventTitle) {
            setNotification({
              id: Math.random().toString(),
              message: `Updated: "${lastChangedEventTitle}"`,
              staff: lastChangedStaff,
              type: 'info',
            });
          }
        }

        const remoteMenu = await fetchMenuFromCloud(cloudConfig);
        if (remoteMenu && remoteMenu.categories && remoteMenu.foodItems) {
          const currentCategories = stateRef.current.categories;
          const currentFoodItems = stateRef.current.foodItems;
          const catChanged =
            remoteMenu.categories.length !== currentCategories.length ||
            JSON.stringify(remoteMenu.categories) !== JSON.stringify(currentCategories);
          const itemChanged =
            remoteMenu.foodItems.length !== currentFoodItems.length ||
            JSON.stringify(remoteMenu.foodItems) !== JSON.stringify(currentFoodItems);

          if (catChanged || itemChanged) {
            dispatch({
              type: 'MERGE_REMOTE_MENU',
              payload: {
                categories: remoteMenu.categories,
                foodItems: remoteMenu.foodItems,
              },
            });
            setNotification({
              id: Math.random().toString(),
              message: 'Food menu updated',
              staff: remoteMenu.updatedBy || 'Admin',
              type: 'info',
            });
          }
        } else if (
          remoteMenu === null &&
          user.role === 'admin' &&
          stateRef.current.categories.length > 0
        ) {
          // Only workspace admins can initialize menu data in RTDB
          pushMenuToCloud(
            stateRef.current.categories,
            stateRef.current.foodItems,
            cloudConfig,
            user.username
          );
        }

        const now = new Date().toISOString();
        setLastSyncedAt(now);
        setSyncStatus('synced');
      } else {
        setSyncStatus('error');
      }
    } catch (err) {
      console.warn('Sync error:', err);
      setSyncStatus('error');
    }
  }, [cloudConfig, isAuthenticated, user]);

  // Automatically connect previously logged-in, newly signed-in, and signed-up users
  // once authenticated; non-admin users always stay connected when Firebase is configured.
  const wasAuthenticatedRef = useRef(false);
  useEffect(() => {
    const justAuthenticated = isAuthenticated && !wasAuthenticatedRef.current;
    wasAuthenticatedRef.current = isAuthenticated;

    if (!isAuthenticated || !user || !isFirebaseConfigured()) {
      return;
    }

    if ((justAuthenticated || user.role !== 'admin') && !cloudConfig.enabled) {
      const autoConnected: CloudSyncConfig = {
        ...cloudConfig,
        enabled: true,
        firebaseUrl: getDefaultDatabaseUrl(),
      };
      setCloudConfig(autoConnected);
      saveCloudSyncConfig(autoConnected);
      setSyncStatus('idle');
    }
  }, [isAuthenticated, user, cloudConfig]);

  // Background auto-sync polling loop (authenticated workspace members only)
  useEffect(() => {
    if (!isFirebaseConfigured() || !cloudConfig.enabled || !isAuthenticated) {
      setSyncStatus(isFirebaseConfigured() && cloudConfig.enabled ? 'idle' : 'disabled');
      return;
    }

    syncNow();

    const interval = setInterval(() => {
      syncNow();
    }, cloudConfig.autoSyncIntervalMs || 5000);

    return () => clearInterval(interval);
  }, [cloudConfig.enabled, cloudConfig.workspaceId, cloudConfig.autoSyncIntervalMs, isAuthenticated, syncNow]);

  // Multi-tab broadcast channel listener for 0ms cross-tab updates
  useEffect(() => {
    const unsubscribe = onBroadcastUpdate((data) => {
      syncNow();
      if (data.type === 'EVENT_MUTATED' && data.event) {
        setNotification({
          id: Math.random().toString(),
          message: `${data.action === 'SAVE' ? 'Event saved' : 'Event deleted'}: "${data.event.title || 'Event'}"`,
          staff: data.staff,
          type: 'info',
        });
      } else if (data.type === 'MENU_MUTATED') {
        setNotification({
          id: Math.random().toString(),
          message: 'Food menu updated',
          staff: data.staff || 'Admin',
          type: 'info',
        });
      }
    });
    return unsubscribe;
  }, [syncNow]);

  return (
    <AppContext.Provider
      value={{
        state,
        dispatch,
        cloudConfig,
        syncStatus,
        lastSyncedAt,
        updateCloudConfig,
        syncNow,
        notification,
        dismissNotification,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}
