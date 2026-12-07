import { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Cloud,
  Share2,
  Copy,
  Check,
  RefreshCw,
  Users,
  HelpCircle,
  AlertCircle,
  ShieldCheck,
  ExternalLink,
} from 'lucide-react';
import { Button3D } from './Button3D';
import {
  getDefaultDatabaseUrl,
  getMissingFirebaseEnvVars,
  isFirebaseConfigured,
} from '../lib/firebase';
import {
  testCloudConnection,
  generateTeamInviteLink,
  sanitizeWorkspaceId,
} from '../lib/cloudSync';
import type { CloudSyncConfig } from '../types';

interface TeamSyncModalProps {
  config: CloudSyncConfig;
  onSaveConfig: (newConfig: CloudSyncConfig) => void;
  onSyncNow: () => Promise<void>;
  onClose: () => void;
  syncStatus: 'idle' | 'syncing' | 'synced' | 'error' | 'disabled';
  lastSyncedAt?: string;
  isAdmin?: boolean;
}

export function TeamSyncModal({
  config,
  onSaveConfig,
  onSyncNow,
  onClose,
  syncStatus,
  lastSyncedAt,
  isAdmin = true,
}: TeamSyncModalProps) {
  const [enabled, setEnabled] = useState(config.enabled);
  const [workspaceId, setWorkspaceId] = useState(config.workspaceId || 'main-schedule');
  const [showHelp, setShowHelp] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);

  const firebaseConfigured = isFirebaseConfigured();
  const missingEnvVars = getMissingFirebaseEnvVars();
  const databaseUrl = getDefaultDatabaseUrl();

  const handleTestAndSave = async () => {
    const cleanWs = sanitizeWorkspaceId(workspaceId);
    if (!enabled) {
      onSaveConfig({
        ...config,
        enabled: false,
        workspaceId: cleanWs,
        firebaseUrl: databaseUrl,
      });
      onClose();
      return;
    }

    if (!firebaseConfigured) {
      setTestResult({
        success: false,
        message: `Missing Firebase config environment variables: ${missingEnvVars.join(', ')}`,
      });
      return;
    }

    setTesting(true);
    setTestResult(null);

    const result = await testCloudConnection(cleanWs);
    setTesting(false);
    setTestResult(result);

    if (result.success) {
      onSaveConfig({
        ...config,
        enabled: true,
        workspaceId: cleanWs,
        firebaseUrl: databaseUrl,
        lastSyncedAt: new Date().toISOString(),
      });
      await onSyncNow();
    } else {
      // Still persist the workspace switch so membership resolution uses it
      onSaveConfig({
        ...config,
        enabled: true,
        workspaceId: cleanWs,
        firebaseUrl: databaseUrl,
      });
    }
  };

  const handleCopyInviteLink = () => {
    const link = generateTeamInviteLink({
      ...config,
      workspaceId: sanitizeWorkspaceId(workspaceId),
    });
    if (navigator.clipboard && link) {
      navigator.clipboard.writeText(link);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      style={{ background: 'rgba(6,7,16,0.78)' }}
      role="dialog"
      aria-modal="true"
    >
      <div className="glass-card w-full max-w-lg p-5 sm:p-6 border border-white/15 shadow-xl animate-fade-in-up max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-white/10 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-violet-600 flex items-center justify-center text-white">
              <Users size={18} />
            </div>
            <div>
              <h2 className="font-display font-bold text-white text-lg">Team Cloud Sync</h2>
              <p className="text-xs text-white/50">Authenticated Firebase schedule sharing</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="btn-3d btn-icon btn-secondary !min-h-[34px] !min-w-[34px] !p-1.5"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto py-4 space-y-4">
          {/* Status Banner */}
          <div className="p-3.5 rounded-xl bg-violet-950/40 border border-violet-500/20 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="relative flex h-2.5 w-2.5">
                <span
                  className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                    enabled && firebaseConfigured ? 'bg-emerald-500' : 'bg-white/30'
                  }`}
                />
              </span>
              <div>
                <p className="text-xs font-semibold text-white">
                  {enabled && firebaseConfigured
                    ? 'Authenticated Cloud Sync Ready'
                    : firebaseConfigured
                    ? 'Paused (Local Storage Only)'
                    : 'Firebase Configuration Missing'}
                </p>
                <p className="text-[11px] text-white/50">
                  {lastSyncedAt
                    ? `Last synced: ${new Date(lastSyncedAt).toLocaleTimeString()}`
                    : 'Waiting for authenticated sync'}
                </p>
              </div>
            </div>

            {enabled && firebaseConfigured && (
              <button
                type="button"
                onClick={onSyncNow}
                disabled={syncStatus === 'syncing'}
                className="btn-3d btn-secondary !min-h-[32px] !py-1 !px-2.5 !text-xs flex items-center gap-1.5"
              >
                <RefreshCw size={13} className={syncStatus === 'syncing' ? 'animate-spin' : ''} />
                <span>Sync Now</span>
              </button>
            )}
          </div>

          {testResult && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-start gap-2 animate-fade-in ${
                testResult.success
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-200'
                  : 'bg-red-500/15 border-red-500/30 text-red-200'
              }`}
            >
              {testResult.success ? (
                <Check size={16} className="text-emerald-400 flex-shrink-0 mt-0.5" />
              ) : (
                <AlertCircle size={16} className="text-red-400 flex-shrink-0 mt-0.5" />
              )}
              <div className="leading-relaxed">{testResult.message}</div>
            </div>
          )}

          {/* Enable Sync Checkbox */}
          <label
            htmlFor="team-sync-enabled"
            className="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/10 cursor-pointer"
          >
            <div>
              <p className="text-sm font-semibold text-white">Enable Cloud Sync</p>
              <p className="text-xs text-white/55">
                Sync workspace events and menus using Firebase Auth
              </p>
            </div>
            <input
              id="team-sync-enabled"
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="w-5 h-5 accent-violet-500 rounded cursor-pointer"
            />
          </label>

          {/* Workspace ID */}
          <div>
            <label
              htmlFor="team-sync-workspace"
              className="block text-xs font-semibold text-white/80 uppercase tracking-wider mb-1"
            >
              Team Workspace ID
            </label>
            <input
              id="team-sync-workspace"
              type="text"
              value={workspaceId}
              onChange={(e) => setWorkspaceId(e.target.value)}
              placeholder="main-schedule"
              className="glass-input text-sm"
            />
            <p className="text-[11px] text-white/50 mt-1">
              Workspace path: <code className="text-violet-300">/workspaces/{sanitizeWorkspaceId(workspaceId)}</code>
            </p>
          </div>

          {/* Configured Database URL */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-semibold text-white/80 uppercase tracking-wider flex items-center gap-1.5">
                <Cloud size={14} className="text-violet-400" />
                Firebase Realtime Database
              </span>
              <button
                type="button"
                onClick={() => setShowHelp(prev => !prev)}
                className="text-xs text-violet-300 hover:text-white flex items-center gap-1 cursor-pointer"
              >
                <HelpCircle size={13} />
                <span>{showHelp ? 'Hide instructions' : 'Setup Guide'}</span>
              </button>
            </div>

            {firebaseConfigured ? (
              <div className="p-2.5 rounded-lg bg-white/5 border border-white/10 text-xs font-mono text-white/80 truncate">
                {databaseUrl}
              </div>
            ) : (
              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-400/25 text-xs text-amber-200 leading-relaxed">
                Missing environment variables: <code>{missingEnvVars.join(', ')}</code>.
              </div>
            )}
          </div>

          {/* Authenticated Setup Guide */}
          {showHelp && (
            <div className="p-3.5 rounded-xl bg-violet-950/60 border border-violet-400/20 text-xs text-white/80 space-y-2 animate-fade-in">
              <p className="font-semibold text-white flex items-center gap-1.5">
                <ShieldCheck size={14} className="text-emerald-400" />
                Authenticated Firebase Setup:
              </p>
              <ol className="list-decimal list-inside space-y-1 text-white/70">
                <li>
                  Open{' '}
                  <a
                    href="https://console.firebase.google.com"
                    target="_blank"
                    rel="noreferrer"
                    className="text-violet-300 underline underline-offset-2 inline-flex items-center gap-0.5"
                  >
                    console.firebase.google.com <ExternalLink size={10} />
                  </a>{' '}
                  and open your project.
                </li>
                <li>
                  Enable <strong>Email/Password</strong> under <strong>Authentication → Sign-in method</strong>.
                </li>
                <li>
                  Deploy the repository&apos;s strict <code>database.rules.json</code> (default-deny; never use test mode).
                </li>
                <li>
                  Add your first admin UID under <code>/workspaces/{sanitizeWorkspaceId(workspaceId)}/members/&lt;UID&gt;</code> with{' '}
                  <code>&quot;role&quot;: &quot;admin&quot;</code>.
                </li>
                <li>
                  Set <code>VITE_FIREBASE_*</code> in <code>.env</code> (see <code>.env.example</code>) or GitHub repository variables.
                </li>
              </ol>
            </div>
          )}

          {/* Share workspace invite link */}
          {firebaseConfigured && isAdmin && (
            <div className="p-3.5 rounded-xl bg-violet-950/50 border border-violet-500/30">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Share2 size={14} className="text-violet-300" />
                  Workspace Sign-In Link
                </span>
                <button
                  type="button"
                  onClick={handleCopyInviteLink}
                  className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-white flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copiedLink ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copiedLink ? 'Copied' : 'Copy Link'}</span>
                </button>
              </div>
              <p className="text-[11px] text-white/60 leading-relaxed">
                Shares the workspace ID only. Staff still sign in with their own Firebase account and require admin approval.
              </p>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="pt-3 border-t border-white/10 flex items-center justify-end gap-3 flex-shrink-0">
          <Button3D variant="secondary" onClick={onClose} className="!min-h-[38px] !py-1.5 !px-4 text-xs">
            Cancel
          </Button3D>
          <Button3D
            variant="primary"
            onClick={handleTestAndSave}
            disabled={testing}
            className="!min-h-[38px] !py-1.5 !px-5 text-xs font-semibold"
          >
            {testing ? (
              <>
                <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                <span>Verifying...</span>
              </>
            ) : (
              <span>Save &amp; Verify</span>
            )}
          </Button3D>
        </div>
      </div>
    </div>,
    document.body
  );
}
