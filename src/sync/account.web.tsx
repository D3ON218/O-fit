import type { ReactNode } from 'react';

import type { Account } from './account';

// Web build: no PowerSync (native SQLite) here, so cloud sync is hidden.
const OFFLINE: Account = {
  available: false,
  user: null,
  sync: 'off',
  photoTick: 0,
  signIn: async () => {},
  signUp: async () => false,
  signInWithGoogle: async () => false,
  pendingChanges: async () => 0,
  signOutAccount: async () => {},
  mergeChoice: null,
  resolveMerge: async () => {},
};

export function AccountProvider({ children }: { children: ReactNode }) {
  return children;
}

export function useAccount() {
  return OFFLINE;
}
