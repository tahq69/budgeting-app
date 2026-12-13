import { useQuery } from '@tanstack/react-query'
import { api, ApiError, type Me } from './api'

export function useSetupStatus() {
  return useQuery({
    queryKey: ['setup'],
    queryFn: () => api.get<{ needs_setup: boolean }>('/auth/setup'),
  })
}

/** The logged-in user, or null when not logged in. */
export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api.get<Me>('/auth/me')
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null
        throw e
      }
    },
  })
}
