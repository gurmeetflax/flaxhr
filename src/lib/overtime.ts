import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'

// Overtime, exactly as payroll pays it: minutes from core.attendance_days
// (worked days only, every minute after 10 hours: 9h shift + 1h grace) at
// monthly salary ÷ days in the month ÷ 9 per hour.

export interface OvertimeMonthlyRow {
  employee_id: string
  employee_code: string
  employee_name: string
  outlet_id: string | null
  outlet_name: string | null
  period_month: string
  worked_minutes_total: number
  worked_hours_total: number
  ot_minutes_total: number
  ot_hours_total: number
  ot_days: number
  hourly_rate: number
  ot_amount_total: number
}

export interface MyOvertimeMonth {
  period_month: string
  worked_hours_total: number
  ot_minutes_total: number
  ot_hours_total: number
  ot_days: number
  hourly_rate: number
  ot_amount_total: number
}

export interface OvertimeDailyRow {
  work_date: string
  outlet_name: string | null
  worked_minutes: number
  worked_hours: number
  ot_minutes: number
  ot_hours: number
  hourly_rate: number
  ot_amount: number
}

const num = (v: unknown) => Number(v ?? 0)

export function useOvertimeMonthly(periodMonth: string, outletId?: string | null) {
  return useQuery<OvertimeMonthlyRow[]>({
    queryKey: ['overtime-monthly', periodMonth, outletId ?? 'all'],
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('overtime_month', {
        p_month: periodMonth,
        p_outlet: outletId || null,
      })
      if (error) throw error
      return ((data ?? []) as OvertimeMonthlyRow[]).map((r) => ({
        ...r,
        worked_hours_total: num(r.worked_hours_total),
        ot_hours_total: num(r.ot_hours_total),
        hourly_rate: num(r.hourly_rate),
        ot_amount_total: num(r.ot_amount_total),
      }))
    },
  })
}

export function useMyOvertimeMonthly() {
  return useQuery<MyOvertimeMonth[]>({
    queryKey: ['my-overtime-monthly'],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('my_overtime_months', { p_months: 24 })
      if (error) throw error
      return ((data ?? []) as MyOvertimeMonth[]).map((r) => ({
        ...r,
        worked_hours_total: num(r.worked_hours_total),
        ot_hours_total: num(r.ot_hours_total),
        hourly_rate: num(r.hourly_rate),
        ot_amount_total: num(r.ot_amount_total),
      }))
    },
  })
}

export function useMyOvertimeDaily(periodMonth: string) {
  return useQuery<OvertimeDailyRow[]>({
    queryKey: ['my-overtime-daily', periodMonth],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('my_overtime_days', { p_month: periodMonth })
      if (error) throw error
      return ((data ?? []) as OvertimeDailyRow[]).map((r) => ({
        ...r,
        worked_hours: num(r.worked_hours),
        ot_hours: num(r.ot_hours),
        hourly_rate: num(r.hourly_rate),
        ot_amount: num(r.ot_amount),
      }))
    },
  })
}
