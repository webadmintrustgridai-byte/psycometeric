/**
 * TRUSTGRID.AI - ONLINE PSYCHOMETRIC ASSESSMENT PLATFORM
 * AuthScreen.tsx - Candidate and administrator sign-in & common signup
 * Admin Portal is accessed ONLY via direct link (/admin or #admin) and hidden from the public UI.
 */

import React, { useState, useEffect } from 'react';
import { AuthSession } from '../../types';
import { ApiService } from '../../services/apiService';
import {
  Lock,
  Mail,
  ArrowRight,
  AlertCircle,
  Eye,
  EyeOff,
  User,
  Phone,
  CalendarDays,
  CheckCircle2,
  Copy,
  Check,
  ArrowLeft,
} from 'lucide-react';

interface AuthScreenProps {
  onLoginSuccess: (session: AuthSession) => void;
}

const checkIsAdminPath = (): boolean => {
  if (typeof window === 'undefined') return false;
  const p = window.location.pathname.toLowerCase();
  const h = window.location.hash.toLowerCase();
  return p === '/admin' || p.startsWith('/admin/') || p.includes('/admin') || h.includes('admin');
};

type AuthView = 'login' | 'signup' | 'forgot' | 'reset';
type SignupStep = 'form' | 'verify' | 'credentials';

export const AuthScreen: React.FC<AuthScreenProps> = ({ onLoginSuccess }) => {
  // Admin is strictly accessed by URL link (/admin or #admin)
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => checkIsAdminPath());
  const [view, setView] = useState<AuthView>('login');

  // Administrator sign-in. Never pre-fill these fields.
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);

  // Candidate sign-in
  const [candEmail, setCandEmail] = useState('');
  const [candPassword, setCandPassword] = useState('');
  const [showCandPassword, setShowCandPassword] = useState(false);

  // Second step: a code from the authenticator (admin) or from the registered email (candidate)
  const [codeRequested, setCodeRequested] = useState(false);
  const [code, setCode] = useState('');

  // Common signup state
  const [signupStep, setSignupStep] = useState<SignupStep>('form');
  const [fullName, setFullName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [signupVerifyEmail, setSignupVerifyEmail] = useState('');
  const [signupCode, setSignupCode] = useState('');
  const [createdCredentials, setCreatedCredentials] = useState<{
    email: string;
    password: string;
    message: string;
  } | null>(null);
  const [showGeneratedPassword, setShowGeneratedPassword] = useState(false);
  const [copiedPassword, setCopiedPassword] = useState(false);

  // Forgot & reset password state
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState<string | null>(null);
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // Detect recovery hash or browser URL changes
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const hashParams = new URLSearchParams(window.location.hash.slice(1));
      const token = hashParams.get('access_token');
      if (hashParams.get('type') === 'recovery' && token) {
        setResetToken(token);
        setView('reset');
        window.history.replaceState(window.history.state, '', window.location.pathname);
      }
    }

    const handleUrlChange = () => {
      setIsAdminRoute(checkIsAdminPath());
    };

    window.addEventListener('popstate', handleUrlChange);
    window.addEventListener('hashchange', handleUrlChange);
    return () => {
      window.removeEventListener('popstate', handleUrlChange);
      window.removeEventListener('hashchange', handleUrlChange);
    };
  }, []);

  const switchView = (next: AuthView) => {
    setErrorMsg(null);
    setInfoMsg(null);
    setCodeRequested(false);
    setCode('');
    setForgotSuccess(null);
    setResetDone(false);
    if (next !== 'signup') {
      setCreatedCredentials(null);
      setShowGeneratedPassword(false);
      setCopiedPassword(false);
      setSignupStep('form');
    }
    setView(next);
  };

  // Handle Master Admin Login (Only on /admin)
  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);

    try {
      const res = await ApiService.login(adminEmail, 'ADMIN', adminPassword, codeRequested ? code : undefined);
      if (res.success && res.session) {
        onLoginSuccess(res.session);
      } else if (res.step) {
        setCode('');
        setCodeRequested(true);
      } else {
        if (res.restart) setCodeRequested(false);
        setErrorMsg(res.message || 'Invalid administrator email or password.');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Sign-in failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // Handle Candidate Sign In
  const handleCandidateSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!candEmail.trim()) {
      setErrorMsg('Please enter your registered email address.');
      return;
    }

    setErrorMsg(null);
    setInfoMsg(null);
    setLoading(true);

    try {
      const res = await ApiService.login(candEmail.trim(), 'CANDIDATE', candPassword, codeRequested ? code : undefined);
      if (res.success && res.session) {
        onLoginSuccess(res.session);
      } else if (res.step) {
        setCode('');
        setCodeRequested(true);
        setInfoMsg(res.message || 'Enter the verification code sent to your registered email.');
      } else {
        if (res.restart) setCodeRequested(false);
        setErrorMsg(res.message || 'Sign-in failed. Check your email address and password, or contact the assessment coordinator.');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Sign-in failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!fullName.trim() || !signupEmail.trim() || !mobileNumber.trim() || !dateOfBirth) {
      setErrorMsg('Please complete all required fields.');
      return;
    }

    setLoading(true);
    const res = await ApiService.registerAccount({
      fullName,
      email: signupEmail,
      mobileNumber,
      dateOfBirth,
    });
    setLoading(false);

    if (!res.success) {
      setErrorMsg(res.message || 'Registration failed.');
      return;
    }

    setSignupVerifyEmail(res.email || signupEmail.trim().toLowerCase());
    setSignupCode('');
    setInfoMsg(res.message || 'Enter the verification code sent to your registered email address.');
    setSignupStep('verify');
  };

  const handleSignupVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!/^\d{6,10}$/.test(signupCode.trim())) {
      setErrorMsg('Enter the verification code using digits only.');
      return;
    }

    setLoading(true);
    const res = await ApiService.verifySignupCode(signupCode.trim());
    setLoading(false);

    if (!res.success || !res.generatedPassword || !res.email) {
      if (res.restart) setSignupStep('form');
      setErrorMsg(res.message || 'Verification failed.');
      return;
    }

    setCreatedCredentials({
      email: res.email,
      password: res.generatedPassword,
      message: res.message || 'Use these credentials to log in to all four applications.',
    });
    setShowGeneratedPassword(false);
    setCopiedPassword(false);
    setSignupCode('');
    setSignupStep('credentials');
  };

  const handleResendSignupCode = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setLoading(true);
    const res = await ApiService.resendSignupCode();
    setLoading(false);
    if (!res.success) {
      if (res.restart) setSignupStep('form');
      setErrorMsg(res.message || 'Could not resend verification code.');
      return;
    }
    setInfoMsg(res.message || 'A new verification code was sent to your registered email address.');
  };

  const handleCopyPassword = async () => {
    if (!createdCredentials?.password) return;
    try {
      await navigator.clipboard.writeText(createdCredentials.password);
      setCopiedPassword(true);
      window.setTimeout(() => setCopiedPassword(false), 2000);
    } catch {
      setErrorMsg('Could not copy password automatically. Please copy it manually.');
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setForgotSuccess(null);
    if (!forgotEmail.trim() || !forgotEmail.includes('@')) {
      setErrorMsg('Please enter a valid registered email address.');
      return;
    }
    setLoading(true);
    const res = await ApiService.forgotPassword(forgotEmail.trim());
    setLoading(false);
    if (!res.success) {
      setErrorMsg(res.message || 'Could not send reset link.');
      return;
    }
    setForgotSuccess(
      res.message || 'If an account uses this email address, a password reset link has been sent.',
    );
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (newPassword.length < 8) {
      setErrorMsg('Password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Password and confirm password do not match.');
      return;
    }
    setLoading(true);
    const res = await ApiService.resetPassword(resetToken, newPassword);
    setLoading(false);
    if (!res.success) {
      setErrorMsg(res.message || 'Could not update password.');
      return;
    }
    setResetDone(true);
  };

  // =========================================================================
  // CASE 1: ADMIN PORTAL ACCESSED EXCLUSIVELY VIA LINK (/admin or #admin)
  // =========================================================================
  if (isAdminRoute && view !== 'forgot' && view !== 'reset') {
    return (
      <div className="min-h-screen bg-gradient-to-b from-slate-900 via-blue-950 to-slate-900 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
        <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
          <div className="flex justify-center mb-3">
            <img
              src="/trustgrid-logo.png"
              alt="TRUSTGRID.AI Logo"
              className="h-12 w-auto object-contain drop-shadow-md brightness-110"
              onError={e => {
                (e.target as HTMLElement).style.display = 'none';
              }}
            />
          </div>
          <h2 className="text-2xl font-black text-white tracking-tight">
            TRUSTGRID<span className="text-blue-400">.AI</span>
          </h2>
          <p className="text-xs font-bold text-blue-200/80 uppercase tracking-widest mt-1">
            Administrator Portal
          </p>
        </div>

        <div className="mt-6 sm:mx-auto sm:w-full sm:max-w-md">
          <div className="bg-white py-8 px-6 shadow-2xl rounded-3xl border border-slate-200 sm:px-8 space-y-6">
            {errorMsg && (
              <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <form onSubmit={handleAdminSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Registered Email Address <span className="text-rose-600">*</span>
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5 pointer-events-none" />
                  <input
                    type="email"
                    required
                    value={adminEmail}
                    onChange={e => setAdminEmail(e.target.value)}
                    className="w-full pl-10 pr-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    autoComplete="username"
                    placeholder="Enter your email address"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Password <span className="text-rose-600">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => switchView('forgot')}
                    className="text-[11px] font-semibold text-blue-700 hover:underline"
                  >
                    Forgot Password?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5 pointer-events-none" />
                  <input
                    type={showAdminPassword ? 'text' : 'password'}
                    required
                    value={adminPassword}
                    onChange={e => setAdminPassword(e.target.value)}
                    className="w-full pl-10 pr-10 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    autoComplete="current-password"
                    placeholder="Enter your password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPassword(prev => !prev)}
                    aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showAdminPassword}
                    className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700"
                  >
                    {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {codeRequested && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Authenticator code <span className="text-rose-600">*</span>
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5 pointer-events-none" />
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                      autoFocus
                      maxLength={10}
                      value={code}
                      onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
                      className="w-full pl-10 pr-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      placeholder="Enter the 6-digit code"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold rounded-xl shadow-md flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <span>{loading ? 'Signing in…' : 'Login'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // CASE 2: PUBLIC CANDIDATE PORTAL (LOGIN / SIGNUP / FORGOT PASSWORD / RESET)
  // =========================================================================
  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 via-blue-50/20 to-slate-100 flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      {/* Brand Header */}
      <div className="sm:mx-auto sm:w-full sm:max-w-2xl text-center">
        <div className="flex justify-center mb-3">
          <img
            src="/trustgrid-logo.png"
            alt="TRUSTGRID.AI Logo"
            className="h-12 w-auto object-contain drop-shadow-sm"
            onError={e => {
              (e.target as HTMLElement).style.display = 'none';
            }}
          />
        </div>
        <h2 className="text-2xl font-black text-slate-900 tracking-tight">
          TRUSTGRID<span className="text-blue-700">.AI</span>
        </h2>
        <p className="text-xs font-bold text-slate-500 uppercase tracking-widest mt-1">
          Online Psychometric Assessment Platform
        </p>
      </div>

      <div className="mt-6 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-8 px-6 shadow-xl rounded-3xl border border-slate-200 sm:px-8 space-y-5">
          {(view === 'login' || view === 'signup') && (
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => switchView('login')}
                className={`rounded-xl px-3 py-2 text-xs font-semibold transition-all ${
                  view === 'login'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => switchView('signup')}
                className={`rounded-xl px-3 py-2 text-xs font-semibold transition-all ${
                  view === 'signup'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sign Up
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && !errorMsg && (
            <div className="p-3.5 rounded-2xl bg-blue-50 border border-blue-200 text-blue-800 text-xs">
              {infoMsg}
            </div>
          )}

          {view === 'login' && (
            <>
              <form onSubmit={handleCandidateSignIn} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Registered Email Address <span className="text-rose-600">*</span>
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5 pointer-events-none" />
                    <input
                      type="email"
                      autoComplete="username"
                      required
                      value={candEmail}
                      onChange={e => setCandEmail(e.target.value)}
                      className="w-full pl-10 pr-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      placeholder="Enter your registered email address"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Password <span className="text-rose-600">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => switchView('forgot')}
                      className="text-[11px] font-semibold text-blue-700 hover:underline"
                    >
                      Forgot Password?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5 pointer-events-none" />
                    <input
                      type={showCandPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={candPassword}
                      onChange={e => setCandPassword(e.target.value)}
                      className="w-full pl-10 pr-10 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      placeholder="Enter your password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCandPassword(prev => !prev)}
                      aria-label={showCandPassword ? 'Hide password' : 'Show password'}
                      aria-pressed={showCandPassword}
                      className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700"
                    >
                      {showCandPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {codeRequested && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Verification Code <span className="text-rose-600">*</span>
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5 pointer-events-none" />
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        required
                        autoFocus
                        maxLength={10}
                        value={code}
                        onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
                        className="w-full pl-10 pr-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        placeholder="Enter the code sent to your email"
                      />
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold rounded-xl shadow-md flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                >
                  <span>{loading ? 'Signing in…' : 'Login'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <p className="text-center text-xs text-slate-600 pt-2 border-t border-slate-100">
                Don&apos;t have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchView('signup')}
                  className="font-semibold text-blue-700 hover:underline"
                >
                  Sign up
                </button>
              </p>
            </>
          )}

          {view === 'signup' && signupStep === 'credentials' && createdCredentials && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-950">
                <div className="flex items-center gap-2 font-bold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 flex-shrink-0" />
                  <span>Email verified and account created</span>
                </div>
                <p className="mt-1">{createdCredentials.message}</p>
              </div>

              <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div>
                  <p className="text-[11px] font-semibold text-slate-500">Registered Email Address</p>
                  <p className="mt-0.5 break-all font-mono text-xs font-bold text-slate-900">
                    {createdCredentials.email}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold text-slate-500">Generated Password</p>
                  <div className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2">
                    <span className="font-mono text-xs font-bold tracking-wider text-slate-900">
                      {showGeneratedPassword
                        ? createdCredentials.password
                        : '•'.repeat(createdCredentials.password.length)}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setShowGeneratedPassword(prev => !prev)}
                        aria-label={showGeneratedPassword ? 'Hide password' : 'Show password'}
                        aria-pressed={showGeneratedPassword}
                        className="p-1 text-slate-500 hover:text-slate-800"
                      >
                        {showGeneratedPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyPassword()}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        {copiedPassword ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Copy password
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    Displayed only once during account creation.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => switchView('login')}
                className="w-full py-2.5 px-4 bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold rounded-xl shadow-md flex items-center justify-center gap-2 transition-colors"
              >
                <span>Login</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {view === 'signup' && signupStep === 'verify' && (
            <form onSubmit={handleSignupVerify} className="space-y-4">
              <p className="text-xs text-slate-600">
                Enter the verification code sent to <strong className="text-slate-900">{signupVerifyEmail}</strong>.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Verification Code <span className="text-rose-600">*</span>
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5 pointer-events-none" />
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    autoFocus
                    maxLength={10}
                    value={signupCode}
                    onChange={e => setSignupCode(e.target.value.replace(/\D/g, ''))}
                    className="w-full pl-10 pr-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    placeholder="Enter 6-digit code"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold rounded-xl shadow-md flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <span>{loading ? 'Verifying…' : 'Verify Email & Continue'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleResendSignupCode()}
                  className="font-semibold text-blue-700 hover:underline disabled:opacity-50"
                >
                  Resend code
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setSignupStep('form');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className="text-slate-500 hover:underline"
                >
                  Back to signup
                </button>
              </div>
            </form>
          )}

          {view === 'signup' && signupStep === 'form' && (
            <form onSubmit={handleSignupSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Full Name <span className="text-rose-600">*</span>
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5 pointer-events-none" />
                  <input
                    type="text"
                    required
                    maxLength={100}
                    autoComplete="name"
                    value={fullName}
                    onChange={e => setFullName(e.target.value)}
                    className="w-full pl-10 pr-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    placeholder="Enter your full name"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Email Address <span className="text-rose-600">*</span>
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5 pointer-events-none" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={signupEmail}
                    onChange={e => setSignupEmail(e.target.value)}
                    className="w-full pl-10 pr-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    placeholder="Enter your email address"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Mobile Number <span className="text-rose-600">*</span>
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5 pointer-events-none" />
                  <input
                    type="tel"
                    required
                    autoComplete="tel"
                    value={mobileNumber}
                    onChange={e => setMobileNumber(e.target.value)}
                    className="w-full pl-10 pr-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    placeholder="+91 98765 43210"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Date of Birth <span className="text-rose-600">*</span>
                </label>
                <div className="relative">
                  <CalendarDays className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5 pointer-events-none" />
                  <input
                    type="date"
                    required
                    autoComplete="bday"
                    value={dateOfBirth}
                    onChange={e => setDateOfBirth(e.target.value)}
                    className="w-full pl-10 pr-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold rounded-xl shadow-md flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <span>{loading ? 'Creating account…' : 'Create Account'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          {view === 'forgot' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">Forgot Password</h3>
                <p className="mt-1 text-xs text-slate-600">
                  Enter your registered email address and we will send a password reset link.
                </p>
              </div>
              {forgotSuccess ? (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
                    {forgotSuccess}
                  </div>
                  <button
                    type="button"
                    onClick={() => switchView('login')}
                    className="w-full py-2.5 px-4 bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold rounded-xl"
                  >
                    Back to Login
                  </button>
                </div>
              ) : (
                <form onSubmit={handleForgotSubmit} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Registered Email Address <span className="text-rose-600">*</span>
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5 pointer-events-none" />
                      <input
                        type="email"
                        required
                        value={forgotEmail}
                        onChange={e => setForgotEmail(e.target.value)}
                        className="w-full pl-10 pr-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        placeholder="Enter your registered email address"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold rounded-xl disabled:opacity-50"
                  >
                    {loading ? 'Sending…' : 'Send Reset Link'}
                  </button>
                </form>
              )}
              <button
                type="button"
                onClick={() => switchView('login')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Login
              </button>
            </div>
          )}

          {view === 'reset' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">Set New Password</h3>
                <p className="mt-1 text-xs text-slate-600">
                  Choose a new password for your TRUSTGRID.AI account.
                </p>
              </div>
              {resetDone ? (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
                    Your password has been updated. You can now sign in.
                  </div>
                  <button
                    type="button"
                    onClick={() => switchView('login')}
                    className="w-full py-2.5 px-4 bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold rounded-xl"
                  >
                    Login
                  </button>
                </div>
              ) : (
                <form onSubmit={handleResetSubmit} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      New Password <span className="text-rose-600">*</span>
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5 pointer-events-none" />
                      <input
                        type={showResetPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={newPassword}
                        onChange={e => setNewPassword(e.target.value)}
                        className="w-full pl-10 pr-10 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        placeholder="Enter new password"
                      />
                      <button
                        type="button"
                        onClick={() => setShowResetPassword(prev => !prev)}
                        aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                        aria-pressed={showResetPassword}
                        className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700"
                      >
                        {showResetPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Confirm Password <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type={showResetPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={e => setConfirmPassword(e.target.value)}
                      className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      placeholder="Confirm new password"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold rounded-xl disabled:opacity-50"
                  >
                    {loading ? 'Updating…' : 'Update Password'}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
