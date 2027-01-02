/**
 * TRUSTGRID.AI - ONLINE PSYCHOMETRIC ASSESSMENT PLATFORM
 * Header.tsx - Role-Aware Navigation Bar with User Badge & Sign Out
 */

import React from 'react';
import { LogOut } from 'lucide-react';
import { AuthSession } from '../../types';

interface HeaderProps {
  currentSession: AuthSession | null;
  onLogout: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentSession,
  onLogout
}) => {
  const isAdmin = currentSession?.user.Role === 'ADMIN' || currentSession?.user.Role === 'SUPER_ADMIN';

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200 shadow-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          
          {/* Brand Logo & Title */}
          <div className="flex items-center gap-3">
            <img 
              src="/trustgrid-logo.png" 
              alt="TRUSTGRID.AI Logo" 
              className="h-9 w-auto object-contain"
              onError={(e) => {
                (e.target as HTMLElement).style.display = 'none';
              }}
            />
            <div className="flex flex-col">
              <span className="font-extrabold text-lg text-slate-900 tracking-tight leading-none">
                TRUSTGRID<span className="text-blue-700">.AI</span>
              </span>
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mt-0.5 block">
                DeepVector – Psychometrics
              </span>
            </div>
          </div>

          {/* User Profile Badge & Logout */}
          <div className="flex items-center gap-3">
            {isAdmin && (
              <a
                href="/workspace"
                className="px-3 py-2 rounded-xl text-xs font-bold text-blue-800 border border-slate-200 hover:bg-blue-50 transition-colors"
              >
                Reviewer workspace
              </a>
            )}
            {currentSession && (
              <div className="flex items-center gap-2.5">
                <div className="hidden sm:flex flex-col text-right">
                  <span className="text-xs font-bold text-slate-900 leading-tight">
                    {currentSession.user.Full_Name}
                  </span>
                  <span className="text-[10px] font-semibold text-slate-500">
                    {isAdmin
                      ? (currentSession.user.Role === 'SUPER_ADMIN' ? 'Super Admin' : 'Admin')
                      : 'Candidate'}
                  </span>
                </div>

                <div className="w-8 h-8 rounded-full bg-blue-900 text-white text-xs font-bold flex items-center justify-center">
                  {currentSession.user.Full_Name.charAt(0).toUpperCase()}
                </div>

                <button
                  onClick={onLogout}
                  title="Sign out"
                  aria-label="Sign out"
                  className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 transition-colors ml-1"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

        </div>
      </div>
    </header>
  );
};
