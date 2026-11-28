import { createContext, useContext } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client.js';
const AuthContext = createContext(null);
export function AuthProvider({ children }) {
  const query = useQuery({
    queryKey: ['staff-session'],
    queryFn: () => api.me().then((result) => result.data),
    retry: false,
    staleTime: 30_000,
  });
  return (
    <AuthContext.Provider
      value={{
        user: query.data ?? null,
        loading: query.isLoading,
        refresh: query.refetch,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
export const useAuth = () => useContext(AuthContext);
