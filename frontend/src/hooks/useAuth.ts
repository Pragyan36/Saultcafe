import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../services/api';
import type { Me } from '../types/admin';

export const ME_KEY = ['auth', 'me'] as const;

async function fetchMe(): Promise<Me | null> {
  try {
    return (await api.get<{ user: Me }>('/api/auth/me')).user;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      // Access token expired: try the refresh token once.
      if (await api.refresh()) return (await api.get<{ user: Me }>('/api/auth/me')).user;
      return null;
    }
    throw e;
  }
}

export function useAuth() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ME_KEY, queryFn: fetchMe, staleTime: 60_000, retry: false });
  const me = q.data ?? null;
  return {
    me,
    loading: q.isLoading,
    can: (...perms: string[]) => !!me && perms.every((p) => me.permissions.includes(p)),
    setMe: (u: Me | null) => qc.setQueryData(ME_KEY, u),
    logout: async () => {
      await api.post('/api/auth/logout').catch(() => {});
      qc.setQueryData(ME_KEY, null);
      qc.removeQueries({ predicate: (query) => query.queryKey[0] === 'admin' });
    },
  };
}
