import { useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OsShell } from './components/os/OsShell';
import { PublicSite } from './components/public/PublicSite';
import { AuthProvider, useAuth } from './context/AuthContext';
import type { PublicPage } from './types/os';

function MotionexaRouter() {
  const { authReady, profile, loading, authError, signInWithGoogle, logout } = useAuth();
  const [surface, setSurface] = useState<'public' | 'os'>('public');
  const [publicPage, setPublicPage] = useState<PublicPage>('home');

  useEffect(() => {
    if (profile && publicPage === 'login') {
      setSurface('os');
      setPublicPage('home');
    }
  }, [profile, publicPage]);

  useEffect(() => {
    if (authReady && !profile && surface === 'os') {
      setSurface('public');
    }
  }, [authReady, profile, surface]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#090A0C] flex items-center justify-center">
        <div className="text-center space-y-3 flex flex-col items-center">
          <img
            src="/assets/aistudio/logo_9b03dbc3.png"
            alt="Motionexa logo"
            className="w-14 h-14 rounded-xl object-cover border border-white/15"
          />
          <p className="font-display text-sm font-bold tracking-tight text-[#F4F5F7]">
            MOTIONEXA
          </p>
          <p className="text-xs text-[#7B8494]">Connecting workspace...</p>
        </div>
      </div>
    );
  }

  if (surface === 'os' && profile) {
    return (
      <OsShell
        profile={profile}
        onExitToSite={() => {
          setPublicPage('home');
          setSurface('public');
        }}
        onLogout={async () => {
          await logout();
          setSurface('public');
          setPublicPage('home');
        }}
      />
    );
  }

  return (
    <PublicSite
      page={publicPage}
      onNavigate={setPublicPage}
      isAuthenticated={Boolean(profile)}
      onEnterOs={() => setSurface('os')}
      authLoading={loading}
      authError={authError}
      onGoogleSignIn={signInWithGoogle}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <MotionexaRouter />
      </AuthProvider>
    </ErrorBoundary>
  );
}
