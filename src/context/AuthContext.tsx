import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  auth,
  BOOTSTRAPPED_CEO_EMAIL,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { initializeAgencyWorkspace } from '../lib/firestoreService';
import { FIELD_LIMITS, sanitizeStr, type UserProfile, type UserRole } from '../types/os';

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  profile: UserProfile | null;
  loading: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadOrCreateProfile = useCallback(async (user: User): Promise<UserProfile> => {
    const ref = doc(db, 'users', user.uid);
    const path = `users/${user.uid}`;
    let snap;
    try {
      snap = await getDoc(ref);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }

    if (snap.exists()) {
      const existingProfile = snap.data() as UserProfile;
      if (existingProfile.role === 'ceo') {
        await initializeAgencyWorkspace(existingProfile);
      }
      return existingProfile;
    }

    const isFounder =
      Boolean(user.emailVerified) &&
      (user.email || '').toLowerCase() === BOOTSTRAPPED_CEO_EMAIL.toLowerCase();
    const assignedRole: UserRole = isFounder ? 'ceo' : 'client';

    const newProfilePayload = {
      uid: user.uid,
      email: sanitizeStr(user.email || 'unknown@motionexa.com', FIELD_LIMITS.email),
      displayName: sanitizeStr(
        user.displayName || user.email?.split('@')[0] || 'Motionexa User',
        FIELD_LIMITS.displayName
      ),
      role: assignedRole,
      status: 'active' as const,
      companyName: isFounder ? 'Motionexa Agency' : '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(ref, newProfilePayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }

    const hydrated: UserProfile = {
      uid: newProfilePayload.uid,
      email: newProfilePayload.email,
      displayName: newProfilePayload.displayName,
      role: newProfilePayload.role,
      status: newProfilePayload.status,
      companyName: newProfilePayload.companyName,
    };

    if (hydrated.role === 'ceo') {
      await initializeAgencyWorkspace(hydrated);
    }

    return hydrated;
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthError(null);
      if (!user) {
        setProfile(null);
        setLoading(false);
        setAuthReady(true);
        return;
      }

      setLoading(true);
      try {
        const userProfile = await loadOrCreateProfile(user);
        setProfile(userProfile);
      } catch (err) {
        console.error('Failed loading user profile:', err);
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Unable to load your Motionexa OS profile. Please try again.'
        );
        setProfile(null);
      } finally {
        setLoading(false);
        setAuthReady(true);
      }
    });

    return unsubscribe;
  }, [loadOrCreateProfile]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setLoading(false);
      const message =
        err instanceof Error && err.message.includes('popup-closed-by-user')
          ? 'Sign-in window was closed before completing authentication.'
          : err instanceof Error
          ? err.message
          : 'Google sign-in failed. Please try again.';
      setAuthError(message);
    }
  }, []);

  const logout = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
    setProfile(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!auth.currentUser) return;
    const loaded = await loadOrCreateProfile(auth.currentUser);
    setProfile(loaded);
  }, [loadOrCreateProfile]);

  return (
    <AuthContext.Provider
      value={{
        authReady,
        firebaseUser,
        profile,
        loading,
        authError,
        signInWithGoogle,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
