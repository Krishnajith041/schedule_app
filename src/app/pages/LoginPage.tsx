import { useState, type FormEvent, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Mail,
  User,
  Lock,
  Phone,
  Eye,
  EyeOff,
  LogIn,
  UserPlus,
  AlertCircle,
  ShieldCheck,
  CheckCircle2,
  X,
  Cloud,
  CloudOff,
  Copy,
  Check,
  RefreshCw,
  LogOut,
  Clock,
} from 'lucide-react';
import { useAuth } from '../state/AuthContext';
import { useAppContext } from '../state/AppContext';
import { getMissingFirebaseEnvVars } from '../lib/firebase';
import { GlassCard } from '../components/GlassCard';
import { Button3D } from '../components/Button3D';
import { TeamSyncModal } from '../components/TeamSyncModal';

export function LoginPage() {
  const {
    login,
    signup,
    logout,
    isAuthenticated,
    isFirebaseReady,
    pendingUser,
    myAccessRequest,
    membershipStatus,
    membershipError,
    workspaceId,
    refreshMembership,
    requestWorkspaceAccess,
  } = useAuth();
  const { cloudConfig, updateCloudConfig, syncNow, syncStatus, lastSyncedAt } = useAppContext();
  const navigate = useNavigate();
  const location = useLocation();

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [showSyncModal, setShowSyncModal] = useState(false);

  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [copiedUid, setCopiedUid] = useState(false);
  const [reqPhone, setReqPhone] = useState('');
  const [reqName, setReqName] = useState('');
  const [reqFeedback, setReqFeedback] = useState<string | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);

  const [errors, setErrors] = useState<{
    email?: string;
    displayName?: string;
    password?: string;
    phoneNumber?: string;
    general?: string;
  }>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [authSuccess, setAuthSuccess] = useState(false);

  const missingEnvVars = getMissingFirebaseEnvVars();

  // Redirect once Firebase Auth + workspace membership are verified
  useEffect(() => {
    if (isAuthenticated && !isSubmitting) {
      const destination =
        (location.state as { from?: { pathname?: string } })?.from?.pathname || '/';
      navigate(destination, { replace: true });
    }
  }, [isAuthenticated, isSubmitting, location.state, navigate]);

  const switchMode = (newMode: 'signin' | 'signup') => {
    setMode(newMode);
    setErrors({});
  };

  const validate = () => {
    const newErrors: typeof errors = {};

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      newErrors.email = 'Valid email address is required';
    }

    if (!password) {
      newErrors.password = 'Password is required';
    } else if (password.length < 6) {
      newErrors.password = 'Password must be at least 6 characters';
    }

    if (mode === 'signup') {
      if (!displayName.trim() || displayName.trim().length < 2) {
        newErrors.displayName = 'Full name must be at least 2 characters';
      }
      const cleanPhone = phoneNumber.replace(/[\s\-()]/g, '');
      const phoneDigits = cleanPhone.replace(/^\+/, '');
      if (!phoneNumber.trim()) {
        newErrors.phoneNumber = 'Phone number is required for registration';
      } else if (!/^\+?[0-9]{7,15}$/.test(cleanPhone) || phoneDigits.length < 7) {
        newErrors.phoneNumber = 'Enter a valid phone number (at least 7 digits)';
      }
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrors({});

    if (!validate()) {
      return;
    }

    setIsSubmitting(true);

    try {
      if (mode === 'signin') {
        const result = await login({ email, password });
        if (result.success) {
          if (result.pendingApproval) {
            setIsSubmitting(false);
          } else {
            setAuthSuccess(true);
            setTimeout(() => {
              const destination =
                (location.state as { from?: { pathname?: string } })?.from?.pathname || '/';
              navigate(destination, { replace: true });
            }, 350);
          }
        } else {
          setIsSubmitting(false);
          setErrors({ general: result.message || 'Sign in failed.' });
        }
      } else {
        const result = await signup({
          email,
          password,
          displayName,
          phoneNumber,
        });

        setIsSubmitting(false);
        if (!result.success) {
          if (result.reason === 'user_exists') {
            setErrors({ email: result.message || 'Email is already registered.' });
          } else {
            setErrors({ general: result.message || 'Registration failed.' });
          }
        }
      }
    } catch {
      setIsSubmitting(false);
      setErrors({ general: 'An unexpected error occurred. Please try again.' });
    }
  };

  const handleCopyUid = () => {
    if (!pendingUser?.uid || !navigator.clipboard) return;
    navigator.clipboard.writeText(pendingUser.uid);
    setCopiedUid(true);
    setTimeout(() => setCopiedUid(false), 2500);
  };

  const handleCheckMembership = async () => {
    setCheckingStatus(true);
    await refreshMembership();
    setCheckingStatus(false);
  };

  const handleSubmitRequest = async (e: FormEvent) => {
    e.preventDefault();
    setReqFeedback(null);
    const res = await requestWorkspaceAccess({
      displayName: reqName || pendingUser?.displayName || '',
      phoneNumber: reqPhone,
    });
    if (res.ok) {
      setReqFeedback('Access request submitted. An admin can now approve your account.');
    } else {
      setReqFeedback(res.error || 'Could not submit request.');
    }
  };

  // Pending workspace membership view for authenticated Firebase users without a role yet
  if (pendingUser && (membershipStatus === 'pending' || membershipStatus === 'error')) {
    return (
      <div className="bg-app min-h-dvh flex items-center justify-center p-4">
        <div className="w-full max-w-md my-8">
          <GlassCard className="p-6 sm:p-8 border border-white/12 shadow-xl space-y-5">
            <div className="text-center">
              <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-300 mb-3">
                <Clock size={26} />
              </div>
              <h1 className="font-display text-xl font-bold text-white">
                {membershipStatus === 'error' ? 'Connection Issue' : 'Workspace Approval Required'}
              </h1>
              <p className="text-sm text-white/60 mt-1">
                Signed in as <strong className="text-white">{pendingUser.email}</strong>
              </p>
            </div>

            {membershipError && (
              <div className="p-3 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs flex items-start gap-2">
                <AlertCircle size={16} className="text-amber-300 flex-shrink-0 mt-0.5" />
                <span>{membershipError}</span>
              </div>
            )}

            <div className="p-3.5 rounded-lg bg-white/5 border border-white/10 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-white/50">Workspace</span>
                <span className="font-mono text-white font-semibold">{workspaceId}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-white/50">User UID</span>
                <button
                  type="button"
                  onClick={handleCopyUid}
                  className="font-mono text-violet-300 hover:text-white flex items-center gap-1.5 cursor-pointer truncate max-w-[220px]"
                  title="Copy Firebase UID"
                >
                  <span className="truncate">{pendingUser.uid}</span>
                  {copiedUid ? <Check size={12} className="text-emerald-400 flex-shrink-0" /> : <Copy size={12} className="flex-shrink-0" />}
                </button>
              </div>
            </div>

            {myAccessRequest ? (
              <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-200 flex items-start gap-2">
                <CheckCircle2 size={15} className="text-emerald-400 flex-shrink-0 mt-0.5" />
                <span>
                  Access request submitted on{' '}
                  {new Date(myAccessRequest.requestedAt).toLocaleString()}. Ask an admin to approve your role in the Admin Panel.
                </span>
              </div>
            ) : membershipStatus === 'pending' ? (
              <form onSubmit={handleSubmitRequest} className="space-y-3">
                <p className="text-xs text-white/60">
                  Submit a request so a workspace admin can assign your role (Viewer, Staff, or Admin).
                </p>
                <input
                  type="text"
                  value={reqName}
                  onChange={(e) => setReqName(e.target.value)}
                  placeholder={pendingUser.displayName || 'Your full name'}
                  className="glass-input text-sm"
                  aria-label="Full name"
                />
                <input
                  type="tel"
                  value={reqPhone}
                  onChange={(e) => setReqPhone(e.target.value)}
                  placeholder="Phone number (optional)"
                  className="glass-input text-sm"
                  aria-label="Phone number"
                />
                <Button3D type="submit" variant="primary" className="w-full justify-center text-xs">
                  Request Access to {workspaceId}
                </Button3D>
              </form>
            ) : null}

            {reqFeedback && (
              <p className="text-xs text-violet-200 bg-violet-500/15 border border-violet-400/25 rounded-lg p-2.5">
                {reqFeedback}
              </p>
            )}

            <div className="flex flex-col gap-2 pt-1">
              <Button3D
                type="button"
                variant="primary"
                onClick={handleCheckMembership}
                disabled={checkingStatus}
                className="w-full justify-center text-sm"
              >
                <RefreshCw size={15} className={checkingStatus ? 'animate-spin' : ''} />
                <span>{checkingStatus ? 'Checking...' : 'Check Approval Status'}</span>
              </Button3D>

              <div className="flex gap-2">
                <Button3D
                  type="button"
                  variant="secondary"
                  onClick={() => setShowSyncModal(true)}
                  className="flex-1 justify-center text-xs"
                >
                  Change Workspace
                </Button3D>
                <Button3D
                  type="button"
                  variant="secondary"
                  onClick={logout}
                  className="flex-1 justify-center text-xs"
                >
                  <LogOut size={14} />
                  <span>Sign Out</span>
                </Button3D>
              </div>
            </div>
          </GlassCard>
        </div>

        {showSyncModal && (
          <TeamSyncModal
            config={cloudConfig}
            onSaveConfig={updateCloudConfig}
            onSyncNow={syncNow}
            onClose={() => setShowSyncModal(false)}
            syncStatus={syncStatus}
            lastSyncedAt={lastSyncedAt}
            isAdmin={false}
          />
        )}
      </div>
    );
  }

  return (
    <div className="bg-app min-h-dvh flex items-center justify-center p-4 relative overflow-hidden">
      {/* Main Auth Card */}
      <div className="relative z-10 w-full max-w-md my-8">
        <GlassCard className="p-6 sm:p-8 border border-white/12 shadow-xl">
          {/* Header & Logo */}
          <div className="text-center mb-5">
            <div className="inline-flex items-center justify-center w-24 h-24 rounded-full overflow-hidden border border-white/15 mb-3 shadow-md">
              <img
                src={`${import.meta.env.BASE_URL}logo.svg`}
                alt="MH Catering & Events"
                className="w-full h-full object-contain"
              />
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              MH CATERING &amp; EVENTS
            </h1>
            <p className="text-sm text-white/60 mt-1">
              {mode === 'signin'
                ? 'Sign in with your Firebase account'
                : 'Create an account to request workspace access'}
            </p>
          </div>

          {/* Firebase Configuration Status Pill */}
          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 mb-4 text-xs">
            <div className="flex items-center gap-1.5">
              {isFirebaseReady ? (
                <span className="flex items-center gap-1 text-emerald-400 font-medium">
                  <Cloud size={13} />
                  Workspace: {cloudConfig.workspaceId}
                </span>
              ) : (
                <span className="flex items-center gap-1 text-amber-300">
                  <CloudOff size={13} />
                  Firebase Config Missing
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowSyncModal(true)}
              className="text-violet-300 hover:text-white underline underline-offset-2 flex items-center gap-1 cursor-pointer transition-colors text-[11px]"
            >
              {isFirebaseReady ? 'Workspace' : 'Setup Guide'}
            </button>
          </div>

          {!isFirebaseReady && (
            <div className="mb-4 p-3 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-100 text-xs space-y-1.5">
              <p className="font-semibold flex items-center gap-1.5">
                <AlertCircle size={15} className="text-amber-300 flex-shrink-0" />
                Firebase client web configuration required
              </p>
              <p className="text-amber-200/80 leading-relaxed">
                Add <code className="text-white">{missingEnvVars.join(', ')}</code> to{' '}
                <code>.env</code> (see <code>.env.example</code>) or GitHub repository variables to sign in.
              </p>
            </div>
          )}

          {/* Mode Switcher Tabs */}
          <div className="flex rounded-xl bg-white/5 p-1 mb-5 border border-white/10">
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                mode === 'signin'
                  ? 'bg-violet-600 text-white'
                  : 'text-white/60 hover:text-white'
              }`}
            >
              <LogIn size={14} />
              <span>Sign In</span>
            </button>
            <button
              type="button"
              onClick={() => switchMode('signup')}
              className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                mode === 'signup'
                  ? 'bg-violet-600 text-white'
                  : 'text-white/60 hover:text-white'
              }`}
            >
              <UserPlus size={14} />
              <span>Sign Up</span>
            </button>
          </div>

          {/* General Error Banner */}
          {errors.general && (
            <div className="mb-4 p-3 rounded-lg bg-red-500/15 border border-red-500/30 flex items-start gap-2.5 text-red-200 text-xs animate-fade-in">
              <AlertCircle size={16} className="text-red-400 flex-shrink-0 mt-0.5" />
              <div className="flex-1">{errors.general}</div>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {/* Full Name (Sign Up only) */}
            {mode === 'signup' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="text-xs font-semibold uppercase tracking-wider text-white/80 flex items-center gap-1.5 mb-1.5"
                >
                  Full Name
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-white/40">
                    <User size={18} />
                  </div>
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    value={displayName}
                    onChange={(e) => {
                      setDisplayName(e.target.value);
                      if (errors.displayName) setErrors((prev) => ({ ...prev, displayName: undefined }));
                    }}
                    placeholder="Your name"
                    className={`glass-input pl-10 pr-3 ${
                      errors.displayName ? 'border-red-500/60 focus:border-red-400' : ''
                    }`}
                  />
                </div>
                {errors.displayName && (
                  <p className="text-red-300 text-xs mt-1.5 flex items-center gap-1">
                    <AlertCircle size={12} /> {errors.displayName}
                  </p>
                )}
              </div>
            )}

            {/* Email */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="auth-email"
                  className="text-xs font-semibold uppercase tracking-wider text-white/80 flex items-center gap-1.5"
                >
                  Email Address
                </label>
                {email && (
                  <button
                    type="button"
                    onClick={() => setEmail('')}
                    className="text-white/40 hover:text-white text-xs flex items-center gap-0.5 cursor-pointer"
                    tabIndex={-1}
                  >
                    <X size={12} /> Clear
                  </button>
                )}
              </div>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-white/40">
                  <Mail size={18} />
                </div>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (errors.email || errors.general) {
                      setErrors((prev) => ({ ...prev, email: undefined, general: undefined }));
                    }
                  }}
                  placeholder="name@company.com"
                  className={`glass-input pl-10 pr-3 ${
                    errors.email ? 'border-red-500/60 focus:border-red-400' : ''
                  }`}
                  aria-invalid={!!errors.email}
                />
              </div>
              {errors.email && (
                <p className="text-red-300 text-xs mt-1.5 flex items-center gap-1">
                  <AlertCircle size={12} /> {errors.email}
                </p>
              )}
            </div>

            {/* Password */}
            <div>
              <label
                htmlFor="auth-password"
                className="text-xs font-semibold uppercase tracking-wider text-white/80 block mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-white/40">
                  <Lock size={18} />
                </div>
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
                  }}
                  placeholder="Password"
                  className={`glass-input pl-10 pr-10 ${
                    errors.password ? 'border-red-500/60 focus:border-red-400' : ''
                  }`}
                  aria-invalid={!!errors.password}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-white/40 hover:text-white transition-colors cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {errors.password && (
                <p className="text-red-300 text-xs mt-1.5 flex items-center gap-1">
                  <AlertCircle size={12} /> {errors.password}
                </p>
              )}
            </div>

            {/* Phone Number (Sign Up only) */}
            {mode === 'signup' && (
              <div className="animate-fade-in-up">
                <label
                  htmlFor="auth-phone"
                  className="text-xs font-semibold uppercase tracking-wider text-white/80 block mb-1.5"
                >
                  Phone Number
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-white/40">
                    <Phone size={18} />
                  </div>
                  <input
                    id="auth-phone"
                    type="tel"
                    autoComplete="tel"
                    value={phoneNumber}
                    onChange={(e) => {
                      setPhoneNumber(e.target.value);
                      if (errors.phoneNumber) setErrors((prev) => ({ ...prev, phoneNumber: undefined }));
                    }}
                    placeholder="Phone number"
                    className={`glass-input pl-10 pr-3 ${
                      errors.phoneNumber ? 'border-red-500/60 focus:border-red-400' : ''
                    }`}
                  />
                </div>
                {errors.phoneNumber ? (
                  <p className="text-red-300 text-xs mt-1.5 flex items-center gap-1">
                    <AlertCircle size={12} /> {errors.phoneNumber}
                  </p>
                ) : (
                  <p className="text-[11px] text-white/50 mt-1.5">
                    New accounts require admin approval before viewing or editing workspace data.
                  </p>
                )}
              </div>
            )}

            <div className="flex items-center justify-end pt-1">
              <span className="text-[11px] text-white/40 flex items-center gap-1">
                <ShieldCheck size={13} className="text-emerald-400" />
                <span>Firebase Auth Protected</span>
              </span>
            </div>

            {/* Submit Button */}
            <div className="pt-1">
              <Button3D
                variant="primary"
                type="submit"
                disabled={isSubmitting || authSuccess || !isFirebaseReady}
                className="w-full justify-center text-sm font-semibold py-3 gap-2"
              >
                {authSuccess ? (
                  <>
                    <CheckCircle2 size={18} className="text-emerald-300" />
                    <span>Signing in...</span>
                  </>
                ) : isSubmitting ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>{mode === 'signin' ? 'Signing in...' : 'Submitting request...'}</span>
                  </>
                ) : mode === 'signin' ? (
                  <>
                    <LogIn size={18} />
                    <span>Sign In</span>
                  </>
                ) : (
                  <>
                    <UserPlus size={18} />
                    <span>Create Account</span>
                  </>
                )}
              </Button3D>
            </div>
          </form>

          {/* Toggle between Sign In and Sign Up */}
          <div className="mt-5 pt-4 border-t border-white/10 text-center text-xs text-white/60">
            {mode === 'signin' ? (
              <p>
                Need an account?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('signup')}
                  className="text-violet-300 hover:text-white font-semibold underline underline-offset-2 ml-1 cursor-pointer"
                >
                  Request access (Sign Up)
                </button>
              </p>
            ) : (
              <p>
                Already registered?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="text-violet-300 hover:text-white font-semibold underline underline-offset-2 ml-1 cursor-pointer"
                >
                  Sign In here
                </button>
              </p>
            )}
          </div>
        </GlassCard>
      </div>

      {showSyncModal && (
        <TeamSyncModal
          config={cloudConfig}
          onSaveConfig={updateCloudConfig}
          onSyncNow={syncNow}
          onClose={() => setShowSyncModal(false)}
          syncStatus={syncStatus}
          lastSyncedAt={lastSyncedAt}
          isAdmin={false}
        />
      )}
    </div>
  );
}
