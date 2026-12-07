import { useState, useEffect } from 'react';
import {
  Shield,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Trash2,
  Users,
  Eye,
  CalendarPlus,
  Lock,
  Phone,
  User,
  Mail,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  Clock,
  Sparkles,
  RefreshCw,
  Cloud,
  CloudOff,
  Copy,
  Check,
  HelpCircle,
} from 'lucide-react';
import { useAuth, type AccessRequest, type UserRole } from '../state/AuthContext';
import { useAppContext } from '../state/AppContext';
import {
  getDefaultDatabaseUrl,
  getMissingFirebaseEnvVars,
  isFirebaseConfigured,
} from '../lib/firebase';
import { GlassCard } from '../components/GlassCard';
import { Button3D } from '../components/Button3D';
import {
  testCloudConnection,
  generateTeamInviteLink,
  sanitizeWorkspaceId,
} from '../lib/cloudSync';

const ROLE_CONFIG: Record<
  UserRole,
  { label: string; badgeClass: string; icon: typeof Shield; description: string }
> = {
  admin: {
    label: 'Admin',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
    icon: ShieldCheck,
    description: 'Full access: manage events, food menu, cloud sync, and workspace members',
  },
  staff: {
    label: 'Staff',
    badgeClass: 'bg-violet-500/15 text-violet-300 border-violet-400/30',
    icon: CalendarPlus,
    description: 'Can create/update events and view schedule and menu',
  },
  viewer: {
    label: 'Viewer',
    badgeClass: 'bg-slate-500/15 text-slate-300 border-slate-400/30',
    icon: Eye,
    description: 'Read-only access to schedule, timings, and food menu',
  },
};

export function AdminPage() {
  const {
    user,
    allUsers,
    accessRequests,
    refreshUsers,
    addUser,
    addMemberByUid,
    approveAccessRequest,
    rejectAccessRequest,
    updateUserRole,
    deleteUser,
  } = useAuth();
  const { cloudConfig, syncNow, lastSyncedAt } = useAppContext();

  // New user / existing UID form state
  const [provisionMode, setProvisionMode] = useState<'create' | 'uid'>('create');
  const [newEmail, setNewEmail] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newUid, setNewUid] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('staff');
  const [isProvisioning, setIsProvisioning] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Selected approval roles keyed by request UID
  const [requestRoles, setRequestRoles] = useState<Record<string, UserRole>>({});

  // Refresh state
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastRefreshedTime, setLastRefreshedTime] = useState<string>(() =>
    new Date().toLocaleTimeString()
  );

  // Cloud verification state
  const [isTestingCloud, setIsTestingCloud] = useState(false);
  const [cloudMessage, setCloudMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  const firebaseReady = isFirebaseConfigured();
  const missingEnvVars = getMissingFirebaseEnvVars();
  const databaseUrl = getDefaultDatabaseUrl();
  const wsId = sanitizeWorkspaceId(cloudConfig.workspaceId);

  useEffect(() => {
    refreshUsers();
    const timer = setInterval(() => {
      refreshUsers();
      setLastRefreshedTime(new Date().toLocaleTimeString());
    }, 5000);
    return () => clearInterval(timer);
  }, [refreshUsers]);

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    await refreshUsers();
    if (cloudConfig.enabled && firebaseReady) {
      await syncNow();
    }
    setLastRefreshedTime(new Date().toLocaleTimeString());
    setTimeout(() => setIsRefreshing(false), 400);
  };

  if (user?.role !== 'admin') {
    return (
      <div className="page-content px-4 pt-10 text-center">
        <GlassCard className="p-8 max-w-md mx-auto text-center border-red-500/20">
          <ShieldAlert size={48} className="text-red-400 mx-auto mb-4" />
          <h2 className="text-lg font-bold text-white mb-2">Access Restricted</h2>
          <p className="text-sm text-white/60 mb-4">
            Only workspace administrators have permission to manage staff membership and roles.
          </p>
        </GlassCard>
      </div>
    );
  }

  const handleCreateOrGrantUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);
    setIsProvisioning(true);

    try {
      if (provisionMode === 'create') {
        const res = await addUser({
          email: newEmail,
          displayName: newDisplayName,
          password: newPassword,
          phoneNumber: newPhone,
          role: newRole,
        });

        if (res.success) {
          setFormSuccess(
            `Account created for "${newDisplayName}" (${newEmail}) with ${ROLE_CONFIG[newRole].label} access.`
          );
          setNewEmail('');
          setNewDisplayName('');
          setNewPassword('');
          setNewPhone('');
          setNewRole('staff');
        } else {
          setFormError(res.error || 'Failed to provision staff account.');
        }
      } else {
        const res = await addMemberByUid({
          uid: newUid,
          email: newEmail,
          displayName: newDisplayName,
          phoneNumber: newPhone,
          role: newRole,
        });

        if (res.success) {
          setFormSuccess(
            `Granted ${ROLE_CONFIG[newRole].label} access to "${newDisplayName}" (${newUid}).`
          );
          setNewUid('');
          setNewEmail('');
          setNewDisplayName('');
          setNewPhone('');
          setNewRole('staff');
        } else {
          setFormError(res.error || 'Failed to add member.');
        }
      }
    } finally {
      setIsProvisioning(false);
    }
  };

  const handleApproveRequest = async (req: AccessRequest) => {
    setActionError(null);
    const chosenRole = requestRoles[req.uid] || 'viewer';
    const res = await approveAccessRequest(req, chosenRole);
    if (!res.success && res.error) {
      setActionError(res.error);
    }
  };

  const handleRoleChange = async (targetUid: string, role: UserRole) => {
    setActionError(null);
    const res = await updateUserRole(targetUid, role);
    if (!res.success && res.error) {
      setActionError(res.error);
    }
  };

  const handleDelete = async (targetUid: string, name: string) => {
    setActionError(null);
    if (
      window.confirm(
        `Remove workspace access for "${name}"? They will immediately lose read/write access under Firebase Security Rules.`
      )
    ) {
      const res = await deleteUser(targetUid);
      if (!res.success && res.error) {
        setActionError(res.error);
      }
    }
  };

  const handleVerifyCloud = async () => {
    setCloudMessage(null);
    setIsTestingCloud(true);
    const test = await testCloudConnection(wsId);
    setIsTestingCloud(false);

    if (test.success) {
      setCloudMessage({ type: 'success', text: test.message });
      await syncNow();
      refreshUsers();
    } else {
      setCloudMessage({ type: 'error', text: test.message });
    }
  };

  const handleCopyInviteLink = () => {
    const link = generateTeamInviteLink(cloudConfig);
    if (navigator.clipboard && link) {
      navigator.clipboard.writeText(link);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 3000);
    }
  };

  const adminCount = allUsers.filter(u => u.role === 'admin').length;
  const staffCount = allUsers.filter(u => u.role === 'staff').length;
  const viewerCount = allUsers.filter(u => u.role === 'viewer').length;

  const isLive = cloudConfig.enabled && firebaseReady;

  return (
    <div className="page-content px-4 pt-6 pb-24 max-w-3xl mx-auto space-y-6">
      {/* Page Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-amber-300">
              <Shield size={18} />
            </div>
            <h1 className="font-display text-2xl font-bold text-white">Staff & Permissions</h1>
          </div>
          <p className="text-sm text-white/50 mt-1">
            Manage authenticated workspace members and roles for {wsId}.
          </p>
        </div>

        <button
          type="button"
          onClick={handleManualRefresh}
          disabled={isRefreshing}
          className="btn-3d btn-secondary text-xs flex items-center gap-1.5 px-3 py-2 cursor-pointer flex-shrink-0"
          title="Refresh members from cloud"
        >
          <RefreshCw size={13} className={isRefreshing ? 'animate-spin' : ''} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </div>

      {/* ── Authenticated Cloud Sync Status Card ── */}
      <GlassCard className="p-4 border-violet-500/30 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            {isLive ? (
              <Cloud size={18} className="text-emerald-400" />
            ) : (
              <CloudOff size={18} className="text-amber-400" />
            )}
            <div>
              <div className="flex items-center gap-2">
                <span className="font-display font-semibold text-white text-sm">
                  Authenticated Firebase Sync
                </span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                    isLive
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                      : 'bg-amber-500/20 text-amber-300 border-amber-400/40'
                  }`}
                >
                  {isLive ? 'Authenticated' : 'Not Configured'}
                </span>
              </div>
              <p className="text-xs text-white/50 mt-0.5">
                {isLive
                  ? `Workspace "${wsId}" · ${lastSyncedAt ? `Synced ${new Date(lastSyncedAt).toLocaleTimeString()}` : 'Active'}`
                  : `Missing env config: ${missingEnvVars.join(', ')}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {firebaseReady && (
              <button
                type="button"
                onClick={handleVerifyCloud}
                disabled={isTestingCloud}
                className="btn-3d btn-secondary text-xs px-3 py-1.5 cursor-pointer flex-shrink-0"
              >
                {isTestingCloud ? 'Verifying...' : 'Verify Rules'}
              </button>
            )}
            {isLive && (
              <button
                type="button"
                onClick={handleCopyInviteLink}
                className="btn-3d btn-primary text-xs flex items-center gap-1.5 px-3 py-1.5 cursor-pointer flex-shrink-0"
              >
                {copiedLink ? <Check size={13} className="text-emerald-300" /> : <Copy size={13} />}
                <span>{copiedLink ? 'Link Copied' : 'Copy Sign-In Link'}</span>
              </button>
            )}
          </div>
        </div>

        {copiedLink && (
          <div className="p-2.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-200 animate-fade-in flex items-center gap-2">
            <CheckCircle2 size={15} className="text-emerald-400 flex-shrink-0" />
            <span>
              Link copied. Staff still sign in with Firebase Authentication before accessing workspace data.
            </span>
          </div>
        )}

        {databaseUrl && (
          <div className="text-xs text-white/60 bg-white/5 border border-white/10 rounded-lg px-3 py-2 font-mono truncate">
            {databaseUrl}/workspaces/{wsId}
          </div>
        )}

        {cloudMessage && (
          <p
            className={`text-xs flex items-center gap-1.5 ${
              cloudMessage.type === 'success' ? 'text-emerald-300' : 'text-red-300'
            }`}
          >
            {cloudMessage.type === 'success' ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
            <span>{cloudMessage.text}</span>
          </p>
        )}

        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowHelp(prev => !prev)}
            className="text-xs text-violet-300 hover:text-white flex items-center gap-1 cursor-pointer transition-colors"
          >
            <HelpCircle size={13} />
            <span>{showHelp ? 'Hide security setup' : 'Authenticated Firebase setup checklist'}</span>
          </button>
          {showHelp && (
            <div className="mt-2.5 p-3.5 rounded-xl bg-violet-950/60 border border-violet-400/20 text-xs text-white/80 space-y-2 animate-fade-in">
              <p className="font-semibold text-white">Security & Deployment Checklist:</p>
              <ol className="list-decimal list-inside space-y-1.5 text-white/70">
                <li>
                  Enable <strong>Email/Password</strong> sign-in in Firebase Authentication Console.
                </li>
                <li>
                  Deploy <code>database.rules.json</code> via Firebase CLI (<code>firebase deploy --only database</code>) or Realtime Database → Rules. Never use test-mode rules.
                </li>
                <li>
                  Staff members sign up or are provisioned below; admins assign roles inside <code>/workspaces/{wsId}/members/&lt;UID&gt;</code>.
                </li>
                <li>
                  Passwords and hashes are never stored in Realtime Database or browser storage.
                </li>
              </ol>
            </div>
          )}
        </div>
      </GlassCard>

      {/* Stats Cards */}
      <div className="grid grid-cols-3 gap-3">
        <GlassCard className="p-3 text-center border-amber-500/20">
          <p className="text-[11px] font-semibold text-amber-300/80 uppercase tracking-wider">Admins</p>
          <p className="text-2xl font-bold text-white mt-0.5">{adminCount}</p>
        </GlassCard>
        <GlassCard className="p-3 text-center border-violet-500/20">
          <p className="text-[11px] font-semibold text-violet-300/80 uppercase tracking-wider">Staff</p>
          <p className="text-2xl font-bold text-white mt-0.5">{staffCount}</p>
        </GlassCard>
        <GlassCard className="p-3 text-center border-slate-500/20">
          <p className="text-[11px] font-semibold text-slate-300/80 uppercase tracking-wider">Viewers</p>
          <p className="text-2xl font-bold text-white mt-0.5">{viewerCount}</p>
        </GlassCard>
      </div>

      {/* Permissions Breakdown Banner */}
      <GlassCard className="p-4 border-white/10 space-y-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-white/90">
          <Sparkles size={14} className="text-violet-400" />
          <span>Database-Enforced Role Permissions</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 text-xs text-white/70">
          <div className="bg-amber-500/10 border border-amber-400/20 rounded-lg p-2.5">
            <span className="font-bold text-amber-300 block mb-1">Admin</span>
            <span>Full access: manage events, food menu, cloud sync, and staff membership.</span>
          </div>
          <div className="bg-violet-500/10 border border-violet-400/20 rounded-lg p-2.5">
            <span className="font-bold text-violet-300 block mb-1">Staff</span>
            <span>Can create and update events, and view the schedule and menu. Cannot edit menu or delete events.</span>
          </div>
          <div className="bg-slate-500/10 border border-slate-400/20 rounded-lg p-2.5">
            <span className="font-bold text-slate-300 block mb-1">Viewer</span>
            <span>Read-only access to workspace schedule, timings, and food menu.</span>
          </div>
        </div>
      </GlassCard>

      {actionError && (
        <div className="p-3 rounded-lg bg-red-500/15 border border-red-500/30 flex items-center gap-2 text-red-200 text-xs">
          <AlertCircle size={15} className="text-red-400 flex-shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Pending Access Requests */}
      {accessRequests.length > 0 && (
        <GlassCard className="overflow-hidden border-amber-400/30">
          <div className="p-4 border-b border-white/10 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock size={16} className="text-amber-300" />
              <h2 className="font-display font-semibold text-white text-base">
                Pending Access Requests ({accessRequests.length})
              </h2>
            </div>
          </div>

          <div className="divide-y divide-white/5">
            {accessRequests.map((req) => {
              const selectedRole = requestRoles[req.uid] || 'viewer';
              return (
                <div
                  key={req.uid}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-semibold text-white text-sm truncate">{req.displayName}</p>
                    <p className="text-xs text-white/60 truncate">{req.email}</p>
                    <div className="flex items-center gap-3 text-[11px] text-white/45 flex-wrap">
                      {req.phoneNumber && <span>{req.phoneNumber}</span>}
                      <span className="font-mono">UID: {req.uid.slice(0, 10)}…</span>
                      <span>{new Date(req.requestedAt).toLocaleDateString()}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-shrink-0">
                    <select
                      value={selectedRole}
                      onChange={(e) =>
                        setRequestRoles(prev => ({
                          ...prev,
                          [req.uid]: e.target.value as UserRole,
                        }))
                      }
                      aria-label={`Assign role for ${req.displayName}`}
                      className="glass-input text-xs py-1.5 px-2.5 !min-h-[34px] w-auto cursor-pointer"
                    >
                      <option value="viewer">Viewer</option>
                      <option value="staff">Staff</option>
                      <option value="admin">Admin</option>
                    </select>
                    <Button3D
                      variant="primary"
                      type="button"
                      onClick={() => handleApproveRequest(req)}
                      className="!min-h-[34px] !py-1 !px-3 text-xs"
                    >
                      Approve
                    </Button3D>
                    <Button3D
                      variant="secondary"
                      type="button"
                      onClick={() => rejectAccessRequest(req.uid)}
                      className="!min-h-[34px] !py-1 !px-2.5 text-xs"
                    >
                      Dismiss
                    </Button3D>
                  </div>
                </div>
              );
            })}
          </div>
        </GlassCard>
      )}

      {/* Workspace Members List */}
      <GlassCard className="overflow-hidden border-white/15">
        <div className="p-4 border-b border-white/10 flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Users size={16} className="text-violet-400" />
            <h2 className="font-display font-semibold text-white text-base">
              Workspace Members ({allUsers.length})
            </h2>
          </div>
          <span className="text-xs text-emerald-400 flex items-center gap-1.5 font-medium">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            Synced · {lastRefreshedTime}
          </span>
        </div>

        <div className="divide-y divide-white/5">
          {allUsers.map((u) => {
            const isSelf = u.uid === user.uid;
            const roleInfo = ROLE_CONFIG[u.role] || ROLE_CONFIG.viewer;
            const RoleIcon = roleInfo.icon;

            return (
              <div
                key={u.uid}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/[0.02] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-lg bg-violet-600/25 border border-violet-400/25 flex items-center justify-center text-white font-bold text-sm flex-shrink-0">
                    {(u.displayName || u.email || 'U').charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-white text-sm truncate">
                        {u.displayName}
                      </span>
                      {isSelf && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/40">
                          You
                        </span>
                      )}
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border flex items-center gap-1 ${roleInfo.badgeClass}`}
                      >
                        <RoleIcon size={10} />
                        {roleInfo.label}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-xs text-white/50 mt-1 flex-wrap">
                      <span className="truncate">{u.email}</span>
                      {u.phoneNumber && (
                        <span className="flex items-center gap-1">
                          <Phone size={11} className="text-white/40" />
                          {u.phoneNumber}
                        </span>
                      )}
                      {u.lastLoginAt ? (
                        <span className="flex items-center gap-1 text-[11px] text-emerald-400/70">
                          <Clock size={11} />
                          Active {new Date(u.lastLoginAt).toLocaleDateString()}
                        </span>
                      ) : (
                        <span className="text-[11px] text-white/35">Not signed in yet</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Actions: Role selector + remove membership */}
                <div className="flex items-center gap-2 self-end sm:self-center flex-shrink-0">
                  {isSelf ? (
                    <span className="text-xs text-amber-400/75 px-2 py-1">
                      Own role locked
                    </span>
                  ) : (
                    <>
                      <select
                        value={u.role}
                        onChange={(e) => handleRoleChange(u.uid, e.target.value as UserRole)}
                        aria-label={`Change role for ${u.displayName}`}
                        className="glass-input text-xs py-1.5 px-2.5 !min-h-[34px] w-auto cursor-pointer"
                      >
                        <option value="admin">Admin (Full)</option>
                        <option value="staff">Staff (Add/Edit Events)</option>
                        <option value="viewer">Viewer (Read-Only)</option>
                      </select>

                      <button
                        type="button"
                        onClick={() => handleDelete(u.uid, u.displayName)}
                        title={`Remove ${u.displayName}`}
                        aria-label={`Remove ${u.displayName}`}
                        className="btn-3d btn-icon btn-danger cursor-pointer"
                        style={{ minWidth: 34, minHeight: 34, padding: '6px' }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </GlassCard>

      {/* Provision / Add Workspace Member Section */}
      <GlassCard className="p-5 border-white/15">
        <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-violet-500/20 border border-violet-400/30 flex items-center justify-center text-violet-300">
              <UserPlus size={15} />
            </div>
            <h2 className="font-display font-semibold text-white text-base">Add Staff Member</h2>
          </div>

          <div className="flex rounded-lg bg-white/5 p-0.5 border border-white/10 text-xs">
            <button
              type="button"
              onClick={() => { setProvisionMode('create'); setFormError(null); }}
              className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                provisionMode === 'create' ? 'bg-violet-600 text-white' : 'text-white/60 hover:text-white'
              }`}
            >
              Create Login
            </button>
            <button
              type="button"
              onClick={() => { setProvisionMode('uid'); setFormError(null); }}
              className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                provisionMode === 'uid' ? 'bg-violet-600 text-white' : 'text-white/60 hover:text-white'
              }`}
            >
              Add by UID
            </button>
          </div>
        </div>

        {formError && (
          <div className="mb-4 p-3 rounded-lg bg-red-500/15 border border-red-500/30 flex items-center gap-2 text-red-200 text-xs">
            <AlertCircle size={15} className="text-red-400 flex-shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        {formSuccess && (
          <div className="mb-4 p-3 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center gap-2 text-emerald-200 text-xs">
            <CheckCircle2 size={15} className="text-emerald-400 flex-shrink-0" />
            <span>{formSuccess}</span>
          </div>
        )}

        <form onSubmit={handleCreateOrGrantUser} autoComplete="off" className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Full Name */}
            <div>
              <label htmlFor="admin-new-name" className="text-xs font-semibold uppercase tracking-wider text-white/75 mb-1.5 flex items-center gap-1.5">
                <User size={13} />
                Full Name
              </label>
              <input
                id="admin-new-name"
                type="text"
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="Staff name"
                required
                className="glass-input text-sm"
              />
            </div>

            {/* Email */}
            <div>
              <label htmlFor="admin-new-email" className="text-xs font-semibold uppercase tracking-wider text-white/75 mb-1.5 flex items-center gap-1.5">
                <Mail size={13} />
                Email Address
              </label>
              <input
                id="admin-new-email"
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="staff@company.com"
                required
                className="glass-input text-sm"
              />
            </div>

            {provisionMode === 'create' ? (
              <div>
                <label htmlFor="admin-new-password" className="text-xs font-semibold uppercase tracking-wider text-white/75 mb-1.5 flex items-center gap-1.5">
                  <Lock size={13} />
                  Temporary Password
                </label>
                <input
                  id="admin-new-password"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 6 characters"
                  required
                  className="glass-input text-sm"
                />
              </div>
            ) : (
              <div>
                <label htmlFor="admin-new-uid" className="text-xs font-semibold uppercase tracking-wider text-white/75 mb-1.5 flex items-center gap-1.5">
                  <KeyRound size={13} />
                  Firebase Auth UID
                </label>
                <input
                  id="admin-new-uid"
                  type="text"
                  value={newUid}
                  onChange={(e) => setNewUid(e.target.value)}
                  placeholder="Paste user UID from Firebase Console"
                  required
                  className="glass-input text-sm font-mono"
                />
              </div>
            )}

            {/* Phone Number */}
            <div>
              <label htmlFor="admin-new-phone" className="text-xs font-semibold uppercase tracking-wider text-white/75 mb-1.5 flex items-center gap-1.5">
                <Phone size={13} />
                Phone Number
              </label>
              <input
                id="admin-new-phone"
                type="tel"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="Phone number"
                required={provisionMode === 'create'}
                className="glass-input text-sm"
              />
            </div>

            {/* Permission Role */}
            <div className="sm:col-span-2">
              <label htmlFor="admin-new-role" className="text-xs font-semibold uppercase tracking-wider text-white/75 mb-1.5 flex items-center gap-1.5">
                <Shield size={13} />
                Workspace Role
              </label>
              <select
                id="admin-new-role"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as UserRole)}
                className="glass-input text-sm cursor-pointer"
              >
                <option value="staff">Staff (Can create and edit events)</option>
                <option value="viewer">Viewer (Read-only)</option>
                <option value="admin">Admin (Full access)</option>
              </select>
            </div>
          </div>

          <div className="pt-2">
            <Button3D
              variant="primary"
              type="submit"
              disabled={isProvisioning}
              className="w-full justify-center text-sm font-semibold py-2.5 gap-2"
            >
              <UserPlus size={16} />
              <span>
                {isProvisioning
                  ? 'Saving...'
                  : provisionMode === 'create'
                  ? 'Create Firebase Account & Assign Role'
                  : 'Grant Access to UID'}
              </span>
            </Button3D>
          </div>
        </form>
      </GlassCard>
    </div>
  );
}
