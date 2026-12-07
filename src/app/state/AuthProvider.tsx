import { useState, useEffect, useCallback, useRef, type ReactNode } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  AuthContext,
  type AuthUser,
  type PendingAuthUser,
  type MembershipStatus,
  type AccessRequest,
  type WorkspaceMember,
  type UserRole,
  type LoginResult,
} from './AuthContext';
import {
  getFirebaseAuth,
  isFirebaseConfigured,
  provisionAuthUser,
} from '../lib/firebase';
import {
  getInitialCloudConfig,
  enableCloudSyncConfig,
  fetchMyMembership,
  touchMyLastLogin,
  fetchWorkspaceMembers,
  saveWorkspaceMember,
  removeWorkspaceMember,
  fetchMyAccessRequest,
  submitAccessRequest,
  fetchAccessRequests,
  deleteAccessRequest,
  onBroadcastUpdate,
} from '../lib/cloudSync';

const LEGACY_AUTH_KEY = 'catering_auth_user_v1';
const LEGACY_USERS_KEY = 'catering_registered_users_v1';

function normalizePhone(p: string): string {
  return p.replace(/[\s\-()]/g, '').replace(/^\+/, '');
}

function getAuthErrorMessage(err: unknown): { code: string; message: string } {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = String((err as { code: unknown }).code);
    switch (code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return { code, message: 'Incorrect email or password.' };
      case 'auth/invalid-email':
        return { code, message: 'Please enter a valid email address.' };
      case 'auth/email-already-in-use':
        return { code, message: 'An account with this email already exists. Try Sign In instead.' };
      case 'auth/weak-password':
        return { code, message: 'Password must be at least 6 characters.' };
      case 'auth/too-many-requests':
        return { code, message: 'Too many attempts. Please wait a moment and try again.' };
      case 'auth/operation-not-allowed':
        return {
          code,
          message: 'Email/Password sign-in is disabled in Firebase Console. Enable it under Authentication → Sign-in method.',
        };
      case 'auth/network-request-failed':
        return { code, message: 'Network error contacting Firebase Authentication.' };
      default:
        return { code, message: `Authentication failed (${code}).` };
    }
  }
  return {
    code: 'unknown',
    message: err instanceof Error ? err.message : 'Authentication failed.',
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const isFirebaseReady = isFirebaseConfigured();

  const [workspaceId, setWorkspaceId] = useState<string>(
    () => getInitialCloudConfig().workspaceId
  );
  const workspaceIdRef = useRef(workspaceId);
  useEffect(() => {
    workspaceIdRef.current = workspaceId;
  }, [workspaceId]);

  const [fbUser, setFbUser] = useState<FirebaseUser | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [pendingUser, setPendingUser] = useState<PendingAuthUser | null>(null);
  const [myAccessRequest, setMyAccessRequest] = useState<AccessRequest | null>(null);
  const [membershipStatus, setMembershipStatus] = useState<MembershipStatus>(() =>
    isFirebaseReady ? 'loading' : 'signed_out'
  );
  const [membershipError, setMembershipError] = useState<string | null>(null);

  const [allUsers, setAllUsers] = useState<WorkspaceMember[]>([]);
  const [accessRequests, setAccessRequests] = useState<AccessRequest[]>([]);

  // Remove legacy plaintext/Base64 auth storage keys on startup
  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_AUTH_KEY);
      localStorage.removeItem(LEGACY_USERS_KEY);
    } catch {
      // ignore storage access errors
    }
  }, []);

  const resolveMembership = useCallback(
    async (firebaseUser: FirebaseUser | null, targetWorkspaceId?: string) => {
      const ws = targetWorkspaceId || workspaceIdRef.current;

      if (!firebaseUser) {
        setUser(null);
        setPendingUser(null);
        setMyAccessRequest(null);
        setAllUsers([]);
        setAccessRequests([]);
        setMembershipError(null);
        setMembershipStatus('signed_out');
        return;
      }

      setMembershipError(null);
      const res = await fetchMyMembership(ws, firebaseUser.uid);

      if (res.status === 'ok' && res.member && res.member.role) {
        const now = new Date().toISOString();
        const authUser: AuthUser = {
          uid: firebaseUser.uid,
          email: firebaseUser.email || res.member.email,
          username: res.member.displayName || firebaseUser.displayName || firebaseUser.email || 'Staff',
          phoneNumber: res.member.phoneNumber || '',
          role: res.member.role,
          loginTime: now,
        };
        setUser(authUser);
        setPendingUser(null);
        setMyAccessRequest(null);
        setMembershipStatus('member');
        enableCloudSyncConfig(ws);
        touchMyLastLogin(ws, firebaseUser.uid);
        return;
      }

      if (res.status === 'ok' && !res.member) {
        setUser(null);
        setAllUsers([]);
        setAccessRequests([]);
        setPendingUser({
          uid: firebaseUser.uid,
          email: firebaseUser.email || '',
          displayName: firebaseUser.displayName || firebaseUser.email || 'User',
        });
        const existingReq = await fetchMyAccessRequest(ws, firebaseUser.uid);
        setMyAccessRequest(existingReq);
        setMembershipStatus('pending');
        return;
      }

      if (res.status === 'denied') {
        setUser(null);
        setAllUsers([]);
        setAccessRequests([]);
        setPendingUser({
          uid: firebaseUser.uid,
          email: firebaseUser.email || '',
          displayName: firebaseUser.displayName || firebaseUser.email || 'User',
        });
        const existingReq = await fetchMyAccessRequest(ws, firebaseUser.uid);
        setMyAccessRequest(existingReq);
        setMembershipStatus('pending');
        setMembershipError(
          `Your account does not yet have membership in workspace "${ws}". Ask an admin to grant access.`
        );
        return;
      }

      // Network / transient / unauthenticated error
      setUser(null);
      setPendingUser({
        uid: firebaseUser.uid,
        email: firebaseUser.email || '',
        displayName: firebaseUser.displayName || firebaseUser.email || 'User',
      });
      setMembershipStatus('error');
      setMembershipError(
        res.status === 'unauthenticated'
          ? 'Firebase Auth session expired. Please sign in again.'
          : 'Could not verify workspace membership. Check your connection and Firebase Database URL.'
      );
    },
    []
  );

  // Subscribe to real Firebase Auth state
  useEffect(() => {
    const auth = getFirebaseAuth();
    if (!auth) {
      setMembershipStatus('signed_out');
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, (current) => {
      setFbUser(current);
      if (current) {
        setMembershipStatus('loading');
      }
      resolveMembership(current);
    });

    return () => unsubscribe();
  }, [resolveMembership]);

  const refreshMembership = useCallback(
    async (overrideWorkspaceId?: string) => {
      const nextWs = overrideWorkspaceId || getInitialCloudConfig().workspaceId;
      if (nextWs !== workspaceIdRef.current) {
        setWorkspaceId(nextWs);
        workspaceIdRef.current = nextWs;
      }
      const auth = getFirebaseAuth();
      const current = auth?.currentUser ?? fbUser;
      await resolveMembership(current, nextWs);
    },
    [fbUser, resolveMembership]
  );

  const refreshUsers = useCallback(async () => {
    if (!user || user.role !== 'admin') {
      setAllUsers([]);
      setAccessRequests([]);
      return;
    }
    const ws = workspaceIdRef.current;
    const [members, requests] = await Promise.all([
      fetchWorkspaceMembers(ws),
      fetchAccessRequests(ws),
    ]);
    if (members !== null) {
      setAllUsers(
        members.slice().sort((a, b) => a.displayName.localeCompare(b.displayName))
      );
    }
    if (requests !== null) {
      setAccessRequests(
        requests.slice().sort((a, b) => (a.requestedAt < b.requestedAt ? 1 : -1))
      );
    }
  }, [user]);

  useEffect(() => {
    if (!user || user.role !== 'admin') return;

    refreshUsers();
    const interval = setInterval(() => {
      refreshUsers();
    }, 5000);

    const unsubscribe = onBroadcastUpdate((data) => {
      if (data.type === 'USERS_MUTATED') {
        refreshUsers();
      }
    });

    return () => {
      clearInterval(interval);
      unsubscribe();
    };
  }, [user, refreshUsers]);

  const login = useCallback(
    async (credentials: { email: string; password: string }): Promise<LoginResult> => {
      const auth = getFirebaseAuth();
      if (!auth) {
        return {
          success: false,
          reason: 'not_configured',
          message: 'Firebase Authentication is not configured. Set VITE_FIREBASE_* environment variables first.',
        };
      }

      const trimmedEmail = credentials.email.trim();
      const password = credentials.password;

      if (!trimmedEmail || !trimmedEmail.includes('@')) {
        return { success: false, reason: 'invalid_input', message: 'Enter a valid email address.' };
      }
      if (!password) {
        return { success: false, reason: 'invalid_input', message: 'Password is required.' };
      }

      try {
        const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
        const ws = enableCloudSyncConfig().workspaceId;
        setWorkspaceId(ws);
        workspaceIdRef.current = ws;

        const membership = await fetchMyMembership(ws, cred.user.uid);
        await resolveMembership(cred.user, ws);

        if (membership.status === 'ok' && membership.member?.role) {
          return { success: true };
        }
        return {
          success: true,
          pendingApproval: true,
          message: 'Signed in. Awaiting admin approval for this workspace.',
        };
      } catch (err) {
        const parsed = getAuthErrorMessage(err);
        return {
          success: false,
          reason:
            parsed.code === 'auth/network-request-failed'
              ? 'network_error'
              : 'invalid_credential',
          message: parsed.message,
        };
      }
    },
    [resolveMembership]
  );

  const signup = useCallback(
    async (data: {
      email: string;
      password: string;
      displayName: string;
      phoneNumber: string;
    }): Promise<LoginResult> => {
      const auth = getFirebaseAuth();
      if (!auth) {
        return {
          success: false,
          reason: 'not_configured',
          message: 'Firebase Authentication is not configured. Set VITE_FIREBASE_* environment variables first.',
        };
      }

      const trimmedEmail = data.email.trim();
      const trimmedName = data.displayName.trim();
      const password = data.password;
      const cleanPhone = normalizePhone(data.phoneNumber);

      if (!trimmedName || trimmedName.length < 2) {
        return { success: false, reason: 'invalid_input', message: 'Full name must be at least 2 characters.' };
      }
      if (!trimmedEmail || !trimmedEmail.includes('@')) {
        return { success: false, reason: 'invalid_input', message: 'Enter a valid email address.' };
      }
      if (!password || password.length < 6) {
        return { success: false, reason: 'invalid_input', message: 'Password must be at least 6 characters.' };
      }
      if (!cleanPhone || cleanPhone.length < 7) {
        return { success: false, reason: 'invalid_input', message: 'Enter a valid phone number (at least 7 digits).' };
      }

      try {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        await updateProfile(cred.user, { displayName: trimmedName });

        const ws = enableCloudSyncConfig().workspaceId;
        setWorkspaceId(ws);
        workspaceIdRef.current = ws;

        // Public self-registration only records an unprivileged access request;
        // Security Rules prevent setting membership or any role.
        const req: AccessRequest = {
          uid: cred.user.uid,
          email: cred.user.email || trimmedEmail,
          displayName: trimmedName,
          phoneNumber: data.phoneNumber.trim(),
          requestedAt: new Date().toISOString(),
        };
        await submitAccessRequest(ws, req);
        await resolveMembership(cred.user, ws);

        return {
          success: true,
          pendingApproval: true,
          message: 'Account created and access request submitted. An admin must approve your role before syncing.',
        };
      } catch (err) {
        const parsed = getAuthErrorMessage(err);
        return {
          success: false,
          reason:
            parsed.code === 'auth/email-already-in-use'
              ? 'user_exists'
              : 'invalid_credential',
          message: parsed.message,
        };
      }
    },
    [resolveMembership]
  );

  const requestWorkspaceAccess = useCallback(
    async (details: { displayName: string; phoneNumber: string }) => {
      const auth = getFirebaseAuth();
      const current = auth?.currentUser;
      if (!current) {
        return { ok: false, error: 'Sign in with Firebase first.' };
      }
      const trimmedName = details.displayName.trim() || current.displayName || current.email || 'Staff';
      const req: AccessRequest = {
        uid: current.uid,
        email: current.email || '',
        displayName: trimmedName,
        phoneNumber: details.phoneNumber.trim(),
        requestedAt: new Date().toISOString(),
      };
      const res = await submitAccessRequest(workspaceIdRef.current, req);
      if (res.ok) {
        setMyAccessRequest(req);
      }
      return res;
    },
    []
  );

  const logout = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (auth) {
      await signOut(auth).catch(() => {});
    }
    setUser(null);
    setPendingUser(null);
    setMyAccessRequest(null);
    setAllUsers([]);
    setAccessRequests([]);
    setMembershipError(null);
    setMembershipStatus('signed_out');
  }, []);

  const addUser = useCallback(
    async (newUserData: {
      email: string;
      displayName: string;
      phoneNumber: string;
      password: string;
      role: UserRole;
    }): Promise<{ success: boolean; error?: string }> => {
      if (!user || user.role !== 'admin') {
        return { success: false, error: 'Only workspace admins can add staff members.' };
      }

      const trimmedEmail = newUserData.email.trim();
      const trimmedName = newUserData.displayName.trim();
      if (!trimmedName || trimmedName.length < 2) {
        return { success: false, error: 'Name must be at least 2 characters.' };
      }
      if (!trimmedEmail || !trimmedEmail.includes('@')) {
        return { success: false, error: 'Enter a valid email address.' };
      }
      if (!newUserData.password || newUserData.password.length < 6) {
        return { success: false, error: 'Password must be at least 6 characters.' };
      }
      const cleanPhone = normalizePhone(newUserData.phoneNumber);
      if (!cleanPhone || cleanPhone.length < 7) {
        return { success: false, error: 'Valid phone number is required (min 7 digits).' };
      }

      try {
        const created = await provisionAuthUser(
          trimmedEmail,
          newUserData.password,
          trimmedName
        );
        const member: WorkspaceMember = {
          uid: created.uid,
          email: created.email,
          displayName: trimmedName,
          phoneNumber: newUserData.phoneNumber.trim(),
          role: newUserData.role,
          createdAt: new Date().toISOString(),
        };
        const saveRes = await saveWorkspaceMember(workspaceIdRef.current, member);
        if (!saveRes.ok) {
          return {
            success: false,
            error: `Auth account created (UID: ${created.uid}), but saving workspace membership failed: ${saveRes.error}`,
          };
        }
        await refreshUsers();
        return { success: true };
      } catch (err) {
        return { success: false, error: getAuthErrorMessage(err).message };
      }
    },
    [user, refreshUsers]
  );

  const addMemberByUid = useCallback(
    async (memberData: {
      uid: string;
      email: string;
      displayName: string;
      phoneNumber: string;
      role: UserRole;
    }): Promise<{ success: boolean; error?: string }> => {
      if (!user || user.role !== 'admin') {
        return { success: false, error: 'Only workspace admins can grant membership.' };
      }
      const uid = memberData.uid.trim();
      const email = memberData.email.trim();
      const displayName = memberData.displayName.trim();
      if (!uid) return { success: false, error: 'Firebase User UID is required.' };
      if (!email || !email.includes('@')) return { success: false, error: 'Valid email is required.' };
      if (!displayName) return { success: false, error: 'Display name is required.' };
      if (uid === user.uid) {
        return { success: false, error: 'Cannot modify your own membership or role.' };
      }

      const member: WorkspaceMember = {
        uid,
        email,
        displayName,
        phoneNumber: memberData.phoneNumber.trim(),
        role: memberData.role,
        createdAt: new Date().toISOString(),
      };
      const res = await saveWorkspaceMember(workspaceIdRef.current, member);
      if (!res.ok) return { success: false, error: res.error };

      await deleteAccessRequest(workspaceIdRef.current, uid);
      await refreshUsers();
      return { success: true };
    },
    [user, refreshUsers]
  );

  const approveAccessRequest = useCallback(
    async (
      request: AccessRequest,
      role: UserRole
    ): Promise<{ success: boolean; error?: string }> => {
      if (!user || user.role !== 'admin') {
        return { success: false, error: 'Only workspace admins can approve requests.' };
      }
      if (request.uid === user.uid) {
        return { success: false, error: 'Cannot change your own role.' };
      }
      const member: WorkspaceMember = {
        uid: request.uid,
        email: request.email,
        displayName: request.displayName,
        phoneNumber: request.phoneNumber || '',
        role,
        createdAt: new Date().toISOString(),
      };
      const res = await saveWorkspaceMember(workspaceIdRef.current, member);
      if (!res.ok) return { success: false, error: res.error };

      await deleteAccessRequest(workspaceIdRef.current, request.uid);
      await refreshUsers();
      return { success: true };
    },
    [user, refreshUsers]
  );

  const rejectAccessRequest = useCallback(
    async (uid: string) => {
      if (!user || user.role !== 'admin') return;
      await deleteAccessRequest(workspaceIdRef.current, uid);
      await refreshUsers();
    },
    [user, refreshUsers]
  );

  const updateUserRole = useCallback(
    async (
      targetUid: string,
      newRole: UserRole
    ): Promise<{ success: boolean; error?: string }> => {
      if (!user || user.role !== 'admin') {
        return { success: false, error: 'Only workspace admins can update roles.' };
      }
      if (targetUid === user.uid) {
        return { success: false, error: 'You cannot change your own role.' };
      }
      const existing = allUsers.find(u => u.uid === targetUid);
      if (!existing) {
        return { success: false, error: 'Member not found.' };
      }

      const updatedMember: WorkspaceMember = {
        ...existing,
        role: newRole,
        updatedAt: new Date().toISOString(),
      };
      const res = await saveWorkspaceMember(workspaceIdRef.current, updatedMember);
      if (!res.ok) return { success: false, error: res.error };

      await refreshUsers();
      return { success: true };
    },
    [user, allUsers, refreshUsers]
  );

  const deleteUser = useCallback(
    async (targetUid: string): Promise<{ success: boolean; error?: string }> => {
      if (!user || user.role !== 'admin') {
        return { success: false, error: 'Only workspace admins can remove members.' };
      }
      if (targetUid === user.uid) {
        return { success: false, error: 'You cannot remove your own admin access.' };
      }

      const res = await removeWorkspaceMember(workspaceIdRef.current, targetUid);
      if (!res.ok) return { success: false, error: res.error };

      await refreshUsers();
      return { success: true };
    },
    [user, refreshUsers]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        pendingUser,
        myAccessRequest,
        membershipStatus,
        membershipError,
        isFirebaseReady,
        isAuthenticated: !!user && membershipStatus === 'member',
        workspaceId,
        login,
        signup,
        logout,
        refreshMembership,
        requestWorkspaceAccess,
        allUsers,
        accessRequests,
        refreshUsers,
        addUser,
        addMemberByUid,
        approveAccessRequest,
        rejectAccessRequest,
        updateUserRole,
        deleteUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
