// Announcement centre + upcoming birthdays.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'

export interface Announcement {
  id: string
  title: string
  body: string
  outlet_ids: string[] | null
  outlet_names: string[] | null
  pinned: boolean
  kind: 'update' | 'birthday'
  created_at: string
  author: string
}

export interface UpcomingBirthday {
  employee_id: string
  full_name: string
  outlet: string | null
  designation: string | null
  birthday: string
  days_until: number
  turning: number
}

export function useAnnouncements(limit = 50) {
  return useQuery<Announcement[]>({
    queryKey: ['announcements', limit],
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('list_announcements', { p_limit: limit })
      if (error) throw error
      return (data ?? []) as Announcement[]
    },
  })
}

export function usePostAnnouncement() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (input: { title: string; body: string; outletIds: string[] | null; pinned: boolean }) => {
      const { data, error } = await supabase.rpc('post_announcement', {
        p_title: input.title,
        p_body: input.body,
        p_outlet_ids: input.outletIds && input.outletIds.length ? input.outletIds : null,
        p_pinned: input.pinned,
      })
      if (error) throw new Error(error.message.includes('FORBIDDEN') ? 'Only Admin and HR can post.' : error.message)
      const res = data as { id: string; user_ids: string[] } | null
      // Push to everyone with the app installed (bell notes are already in).
      const ids = res?.user_ids ?? []
      for (let i = 0; i < ids.length; i += 400) {
        await supabase.functions
          .invoke('push-send', {
            body: {
              user_ids: ids.slice(i, i + 400),
              title: input.title,
              body: input.body.slice(0, 160) || 'New announcement',
              data: { url: '/me/announcements' },
            },
          })
          .catch(() => undefined)
      }
      return { recipients: ids.length }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['announcements'] })
      qc.invalidateQueries({ queryKey: ['notifications'] })
    },
  })
}

export function useUpdateAnnouncement() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (input: { id: string; pinned?: boolean; remove?: boolean }) => {
      const { error } = await supabase.rpc('update_announcement', {
        p_id: input.id,
        p_pinned: input.pinned ?? null,
        p_delete: input.remove ?? false,
      })
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['announcements'] }),
  })
}

export function useUpcomingBirthdays(days = 14) {
  return useQuery<UpcomingBirthday[]>({
    queryKey: ['upcoming-birthdays', days],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('upcoming_birthdays', { p_days: days })
      if (error) throw error
      return (data ?? []) as UpcomingBirthday[]
    },
  })
}

// Staff home page: birthdays coming up across the company (no age or year).
export interface TeamBirthday {
  employee_id: string
  full_name: string
  outlet: string | null
  birthday: string
  days_until: number
}
export function useTeamBirthdays(days = 7) {
  return useQuery<TeamBirthday[]>({
    queryKey: ['team-birthdays', days],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('team_birthdays', { p_days: days })
      if (error) throw error
      return (data ?? []) as TeamBirthday[]
    },
  })
}
