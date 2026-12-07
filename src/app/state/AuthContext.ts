import { createContext, useContext } from 'react';
import type { AccessRequest, UserRole, WorkspaceMember } from '../types';

export type { UserRole, WorkspaceMember, AccessRequest };

export interface AuthUser {
  uid: string;
  email: string;
  username: string;
  phoneNumber: string;
  role: UserRole;
  loginTime: string;
}

export interface PendingAuthUser {
  uid: string;
  email: string;
  displayName: string;
}

export type MembershipStatus =
  | 'loading'
  | 'signed_out'
  | 'pending'
  | 'member'
  | 'error';

export interface LoginResult {
  success: boolean;
  pendingApproval?: boolean;
  reason?:
    | 'not_found'
    | 'wrong_password'
    | 'invalid_credential'
    | 'user_exists'
    | 'invalid_input'
    | 'not_configured'
    | 'network_error';
  message?: string;
}

export interface AuthContextValue {
  user: AuthUser | null;
  pendingUser: PendingAuthUser | null;
  myAccessRequest: AccessRequest | null;
  membershipStatus: MembershipStatus;
  membershipError: string | null;
  isFirebaseReady: boolean;
  isAuthenticated: boolean;
  workspaceId: string;
  login: (credentials: { email: string; password: string }) => Promise<LoginResult>;
  signup: (data: {
    email: string;
    password: string;
    displayName: string;
    phoneNumber: string;
  }) => Promise<LoginResult>;
  logout: () => Promise<void>;
  refreshMembership: (overrideWorkspaceId?: string) => Promise<void>;
  requestWorkspaceAccess: (details: {
    displayName: string;
    phoneNumber: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  // Admin workspace membership functions
  allUsers: WorkspaceMember[];
  accessRequests: AccessRequest[];
  refreshUsers: () => Promise<void>;
  addUser: (newUser: {
    email: string;
    displayName: string;
    phoneNumber: string;
    password: string;
    role: UserRole;
  }) => Promise<{ success: boolean; error?: string }>;
  addMemberByUid: (member: {
    uid: string;
    email: string;
    displayName: string;
    phoneNumber: string;
    role: UserRole;
  }) => Promise<{ success: boolean; error?: string }>;
  approveAccessRequest: (
    request: AccessRequest,
    role: UserRole
  ) => Promise<{ success: boolean; error?: string }>;
  rejectAccessRequest: (uid: string) => Promise<void>;
  updateUserRole: (
    targetUid: string,
    role: UserRole
  ) => Promise<{ success: boolean; error?: string }>;
  deleteUser: (
    targetUid: string
  ) => Promise<{ success: boolean; error?: string }>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return ctx;
}
