/**
 * TRUSTGRID.AI - ONLINE PSYCHOMETRIC ASSESSMENT PLATFORM
 * App.tsx - Opens the admin or candidate portal for the signed-in role
 */

import React, { useState, useEffect } from 'react';
import { Header } from './components/layout/Header';
import { AdminPortal } from './components/admin/AdminPortal';
import { UserPortal } from './components/candidate/UserPortal';
import { AuthScreen } from './components/auth/AuthScreen';
import { ApiService } from './services/apiService';
import { AuthSession, Candidate, QuestionSetCode } from './types';

// Helper to determine if current browser URL corresponds to /admin
const isAdminPath = (): boolean => {
  if (typeof window === 'undefined') return false;
  const p = window.location.pathname.toLowerCase();
  const h = window.location.hash.toLowerCase();
  return p === '/admin' || p.startsWith('/admin/') || p.includes('/admin') || h.includes('admin');
};

const getAssessmentRouteSet = (): QuestionSetCode | undefined => {
  if (typeof window === 'undefined') return undefined;
  const match = window.location.pathname.toLowerCase().match(/^\/assessment\/([a-z0-9_-]+)/);
  if (!match) return undefined;
  return `SET_${match[1].replace(/-/g, '_').replace(/^set_/i, '').toUpperCase()}` as QuestionSetCode;
};

export const App: React.FC = () => {
  const [session, setSession] = useState<AuthSession | null>(() => ApiService.getCurrentSession());

  // The stored session only restores the screen; the server decides whether it is still valid.
  useEffect(() => {
    void ApiService.isSessionValid().then(isValid => {
      if (!isValid) setSession(null);
    });
    const sendWaiting = () => void ApiService.flushSyncQueue();
    window.addEventListener('online', sendWaiting);
    return () => window.removeEventListener('online', sendWaiting);
  }, []);

  // Background sync of candidate records from Google Sheets
  useEffect(() => {
    ApiService.pullAllFromGas().catch(() => {});
  }, [session]);

  const handleLoginSuccess = (newSession: AuthSession) => {
    const isAdmin = newSession.user.Role === 'ADMIN' || newSession.user.Role === 'SUPER_ADMIN';
    if (isAdmin !== isAdminPath()) {
      window.history.pushState({}, '', isAdmin ? '/admin' : '/');
    }
    setSession(newSession);
  };

  const handleLogout = () => {
    ApiService.logout();
    setSession(null);
  };

  // If not authenticated, display the unified Auth Portal
  if (!session) {
    return <AuthScreen onLoginSuccess={handleLoginSuccess} />;
  }

  // The signed-in role decides which portal opens. The URL never does.
  const isAdminSession = session.user.Role === 'ADMIN' || session.user.Role === 'SUPER_ADMIN';

  // Find candidate profile for candidate session
  const candidateUser: Candidate | undefined = session.candidateId
    ? ApiService.getCandidateById(session.candidateId)
    : undefined;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans selection:bg-blue-600 selection:text-white">
      
      {/* Header with Role Awareness & Logout */}
      <Header
        currentSession={session}
        onLogout={handleLogout}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8">
        {isAdminSession ? (
          <AdminPortal />
        ) : (
          <UserPortal
            candidate={candidateUser}
            routeSetCode={getAssessmentRouteSet()}
          />
        )}
      </main>

      {/* Clean Footer */}
      <footer className="border-t border-slate-200 bg-white py-4 px-6 text-center text-xs text-slate-400">
        &copy; 2026 TRUSTGRID.AI • Online Psychometric Assessment Platform
      </footer>

    </div>
  );
};

export default App;
