/**
 * TRUSTGRID.AI - ONLINE PSYCHOMETRIC ASSESSMENT PLATFORM
 * AuthScreen.tsx - Candidate and administrator sign-in
 * Admin Portal is accessed ONLY via direct link (/admin or #admin) and hidden from the public UI.
 */

import React, { useState, useEffect } from 'react';
import { AuthSession } from '../../types';
import { ApiService } from '../../services/apiService';
import { AuthenticatorSetup } from '../../services/central-client';
import {
  Lock,
  Mail,
  ArrowRight,
  AlertCircle,
  Eye,
  EyeOff,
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

export const AuthScreen: React.FC<AuthScreenProps> = ({ onLoginSuccess }) => {
  // Admin is strictly accessed by URL link (/admin or #admin)
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => checkIsAdminPath());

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
  const [setup, setSetup] = useState<AuthenticatorSetup | null>(null);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // Detect browser URL changes
  useEffect(() => {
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
        setSetup(res.setup ?? null);
      } else {
        if (res.restart) {
          setCodeRequested(false);
          setSetup(null);
        }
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

  // =========================================================================
  // CASE 1: ADMIN PORTAL ACCESSED EXCLUSIVELY VIA LINK (/admin or #admin)
  // =========================================================================
  if (isAdminRoute) {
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
            DeepVector – Psychometrics · Admin Portal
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
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Password <span className="text-rose-600">*</span>
                </label>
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

              {setup && (
                <div className="space-y-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-3 text-xs text-blue-900">
                  <p className="font-semibold">Set up your authenticator (first sign-in only)</p>
                  <p>
                    Open Google Authenticator or a similar app on your phone, add an account, and scan this QR
                    code. Then enter the 6-digit code it shows.
                  </p>
                  <img
                    src={setup.qrCode}
                    alt="QR code to scan with your authenticator app"
                    className="mx-auto h-48 w-48 rounded-lg bg-white p-2"
                  />
                  {setup.secret && (
                    <p className="break-all">
                      Cannot scan it? Type this key into the app: <strong>{setup.secret}</strong>
                    </p>
                  )}
                </div>
              )}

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
  // CASE 2: PUBLIC CANDIDATE PORTAL (SIGN IN)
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
          DeepVector – Psychometrics
        </p>
      </div>

      <div className="mt-6 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-8 px-6 shadow-xl rounded-3xl border border-slate-200 sm:px-8 space-y-5">
          <div className="text-center">
            <h3 className="text-base font-bold text-slate-900">Candidate Sign In</h3>
            <p className="mt-1 text-xs text-slate-600">
              Enter your registered email ID and password to begin your assessment.
            </p>
          </div>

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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Password <span className="text-rose-600">*</span>
                  </label>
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
        </div>
      </div>
    </div>
  );
};
