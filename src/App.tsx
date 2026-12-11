import { Navigate, Route, Routes } from 'react-router-dom'
import {
  BookOpen,
  CalendarDays,
  CalendarRange,
  CheckSquare,
  Clock,
  ClipboardCheck,
  ClipboardList,
  CircleDollarSign,
  FileBarChart,
  Gift,
  History,
  Home,
  ListChecks,
  Megaphone,
  LogOut,
  Plane,
  Receipt,
  Settings as SettingsIcon,
  Store,
  ShieldAlert,
  PenTool,
  Sparkles,
  TrendingDown,
  Users,
  Wallet,
  UserPlus,
  FileSignature,
  GraduationCap,
} from 'lucide-react'
import ProtectedRoute from '@/components/ProtectedRoute'
import { useHasRole } from '@/lib/auth'
import AppShell, { type NavEntry } from '@/components/layout/AppShell'
import LoginPage from '@/pages/LoginPage'
import NotFoundPage from '@/pages/NotFoundPage'
import ForbiddenPage from '@/pages/ForbiddenPage'
import PrivacyPage from '@/pages/PrivacyPage'
import { IS_NATIVE } from '@/lib/native'
import AdminDashboard from '@/pages/admin/AdminDashboard'
import EmployeesListPage from '@/pages/admin/EmployeesListPage'
import CreateEmployeePage from '@/pages/admin/CreateEmployeePage'
import BulkEmployeesPage from '@/pages/admin/BulkEmployeesPage'
import EditEmployeePage from '@/pages/admin/EditEmployeePage'
import DeletedEmployeesPage from '@/pages/admin/DeletedEmployeesPage'
import OutletsPage from '@/pages/admin/OutletsPage'
import NewOutletPage from '@/pages/admin/NewOutletPage'
import EditOutletPage from '@/pages/admin/EditOutletPage'
import AttendancePage from '@/pages/admin/AttendancePage'
import FieldVisitsPage from '@/pages/admin/FieldVisitsPage'
import HiringPage from '@/pages/admin/HiringPage'
import DocumentsPage from '@/pages/admin/DocumentsPage'
import EmployeeReportPage from '@/pages/admin/EmployeeReportPage'
import PayslipsPrintPage from '@/pages/admin/PayslipsPrintPage'
import RegularisationsPage from '@/pages/admin/RegularisationsPage'
import ShiftsPage from '@/pages/admin/ShiftsPage'
import RosterPage from '@/pages/admin/RosterPage'
import LeaveApprovalsPage from '@/pages/admin/LeaveApprovalsPage'
import LeaveBalancesPage from '@/pages/admin/LeaveBalancesPage'
import LeavePoliciesPage from '@/pages/admin/LeavePoliciesPage'
import EvaluationsPage from '@/pages/admin/EvaluationsPage'
import EvaluationBuilderPage from '@/pages/admin/EvaluationBuilderPage'
import EvaluationRunPage from '@/pages/admin/EvaluationRunPage'
import SettingsPage from '@/pages/admin/SettingsPage'
import GiftCodesPage from '@/pages/admin/GiftCodesPage'
import PayrollPage from '@/pages/admin/PayrollPage'
import OvertimePage from '@/pages/admin/OvertimePage'
import MyOvertimePage from '@/pages/me/MyOvertimePage'
import PayrollRunPage from '@/pages/admin/PayrollRunPage'
import PoliciesPage from '@/pages/me/PoliciesPage'
import PayslipPage from '@/pages/me/PayslipPage'
import MyDocumentsPage from '@/pages/me/MyDocumentsPage'
import FnfListPage from '@/pages/admin/FnfListPage'
import FnfDetailPage from '@/pages/admin/FnfDetailPage'
import PipsPage from '@/pages/admin/PipsPage'
import CardsPage from '@/pages/admin/CardsPage'
import CardSettingsPage from '@/pages/admin/CardSettingsPage'
import EmployeeSnapshotPage from '@/pages/admin/EmployeeSnapshotPage'
import MyPipPage from '@/pages/me/MyPipPage'
import MyIncentivesPage from '@/pages/me/MyIncentivesPage'
import MyPerformancePage from '@/pages/me/MyPerformancePage'
import MyGrievancesPage from '@/pages/me/MyGrievancesPage'
import SignaturePage from '@/pages/admin/SignaturePage'
import GrievancesPage from '@/pages/admin/GrievancesPage'
import ServiceChargePage from '@/pages/admin/ServiceChargePage'
import ServiceChargeRunPage from '@/pages/admin/ServiceChargeRunPage'
import SalesPage from '@/pages/admin/SalesPage'
import PetpoojaSettingsPage from '@/pages/admin/PetpoojaSettingsPage'
import ReportsPage from '@/pages/admin/ReportsPage'
import MyDashboard from '@/pages/me/MyDashboard'
import PunchPage from '@/pages/me/PunchPage'
import MyAttendancePage from '@/pages/me/MyAttendancePage'
import RegularisePage from '@/pages/me/RegularisePage'
import MyRosterPage from '@/pages/me/MyRosterPage'
import LeavePage from '@/pages/me/LeavePage'
import NotificationsPage from '@/pages/me/NotificationsPage'
import AnnouncementsPage from '@/pages/me/AnnouncementsPage'
import AnnouncementsAdminPage from '@/pages/admin/AnnouncementsAdminPage'
import MyTrainingPage from '@/pages/me/MyTrainingPage'
import TeamTrainingPage from '@/pages/me/TeamTrainingPage'
import { useCanViewAll } from '@/lib/training'
import TrainingModulePage from '@/pages/me/TrainingModulePage'
import TrainingPage from '@/pages/admin/TrainingPage'
import TrainingModuleEditor from '@/pages/admin/TrainingModuleEditor'
import TrainingSplash from '@/components/training/TrainingSplash'
import NotificationPrompt from '@/components/NotificationPrompt'
import BrowserBlock, { useBrowserBlocked } from '@/components/BrowserBlock'

// Admin menu, grouped. Sales, Petpooja, PIPs and Field visits are hidden while
// they have (almost) no data; their pages still work by URL.
const adminNav: NavEntry[] = [
  { to: '/admin', label: 'Overview', icon: Home },
  { to: '/admin/announcements', label: 'Announcements', icon: Megaphone },
  {
    label: 'People',
    icon: Users,
    items: [
      { to: '/admin/employees', label: 'Employees', icon: Users },
      { to: '/admin/hiring', label: 'Hiring', icon: UserPlus },
      { to: '/admin/documents', label: 'Documents', icon: FileSignature },
      { to: '/admin/outlets', label: 'Outlets', icon: Store },
      { to: '/admin/fnf', label: 'FnF & clearance', icon: LogOut },
    ],
  },
  {
    label: 'Attendance',
    icon: ClipboardList,
    items: [
      { to: '/admin/attendance', label: 'Attendance', icon: ClipboardList },
      { to: '/admin/regularisations', label: 'Regularisations', icon: CheckSquare },
      { to: '/admin/roster', label: 'Roster', icon: CalendarRange },
      { to: '/admin/shifts', label: 'Shifts', icon: Clock },
    ],
  },
  {
    label: 'Leave',
    icon: Plane,
    items: [
      { to: '/admin/leave/approvals', label: 'Leave approvals', icon: Plane },
      { to: '/admin/leave/balances', label: 'Leave balances', icon: Wallet },
      { to: '/admin/leave/policies', label: 'Leave policies', icon: ListChecks },
    ],
  },
  {
    label: 'Pay',
    icon: Wallet,
    items: [
      { to: '/admin/payroll', label: 'Payroll', icon: Wallet },
      { to: '/admin/overtime', label: 'Overtime', icon: Clock },
      { to: '/admin/service-charge', label: 'Service charge', icon: CircleDollarSign },
      { to: '/admin/reports', label: 'Reports', icon: FileBarChart },
    ],
  },
  {
    label: 'Performance',
    icon: Sparkles,
    items: [
      { to: '/admin/training', label: 'Training', icon: GraduationCap },
      { to: '/admin/evaluations', label: 'Evaluations', icon: ClipboardCheck },
      { to: '/admin/cards', label: 'Cards', icon: ShieldAlert },
      { to: '/admin/grievances', label: 'Grievances', icon: ShieldAlert },
    ],
  },
  {
    label: 'Settings',
    icon: SettingsIcon,
    items: [
      { to: '/admin/gift-codes', label: 'Birthday vouchers', icon: Gift },
      { to: '/admin/signature', label: 'Email signature', icon: PenTool },
      { to: '/admin/settings', label: 'Settings', icon: SettingsIcon },
    ],
  },
]

// Staff menu, grouped like the admin one. Punch, Announcements and My space
// stay on top; managers also get Team roster, and people allowed to see their
// team's training get Team training.
function employeeNav(isManager: boolean, teamTraining: boolean): NavEntry[] {
  return [
    { to: '/me', label: 'Punch', icon: Clock },
    { to: '/me/announcements', label: 'Announcements', icon: Megaphone },
    { to: '/me/overview', label: 'My space', icon: Home },
    {
      label: 'Attendance',
      icon: CalendarDays,
      items: [
        { to: '/me/history', label: 'My attendance', icon: History },
        { to: '/me/regularise', label: 'Regularise', icon: CheckSquare },
        { to: '/me/roster', label: 'My roster', icon: CalendarDays },
        ...(isManager ? [{ to: '/me/team-roster', label: 'Team roster', icon: CalendarRange }] : []),
        { to: '/me/overtime', label: 'Overtime', icon: Clock },
      ],
    },
    {
      label: 'Leave & pay',
      icon: Wallet,
      items: [
        { to: '/me/leave', label: 'Leave', icon: Plane },
        { to: '/me/payslips', label: 'Payslips', icon: Receipt },
        { to: '/me/incentives', label: 'My incentives', icon: CircleDollarSign },
      ],
    },
    {
      label: 'Growth',
      icon: GraduationCap,
      items: [
        { to: '/me/training', label: 'Training', icon: GraduationCap },
        ...(teamTraining ? [{ to: '/me/team-training', label: 'Team training', icon: GraduationCap }] : []),
        { to: '/me/performance', label: 'My performance', icon: Sparkles },
        { to: '/me/pip', label: 'Performance plan', icon: TrendingDown },
      ],
    },
    {
      label: 'Help',
      icon: BookOpen,
      items: [
        { to: '/me/policies', label: 'Rules & policies', icon: BookOpen },
        { to: '/me/documents', label: 'Documents', icon: FileSignature },
        { to: '/me/grievances', label: 'Grievances', icon: ShieldAlert },
      ],
    },
  ]
}

function EmployeeShell() {
  const isManager = useHasRole('manager')
  const canViewTraining = useCanViewAll().data === true
  const nav = employeeNav(isManager, canViewTraining)
  const browserBlocked = useBrowserBlocked()
  if (browserBlocked) return <BrowserBlock />
  return (
    <>
      <AppShell nav={nav} title="Employee" />
      <TrainingSplash />
      <NotificationPrompt />
    </>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forbidden" element={<ForbiddenPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />

      {/* On the native Android/iOS shell, admin routes are locked away:
          the mobile app is employee-only. Web users still see everything. */}
      {IS_NATIVE ? <Route path="/admin/*" element={<Navigate to="/me" replace />} /> : null}

      {/* Printable report: outside the app shell so the PDF is just the report. */}
      {IS_NATIVE ? null : (
        <Route
          path="/admin/employees/:id/report"
          element={
            <ProtectedRoute roles={['admin', 'hr']}>
              <EmployeeReportPage />
            </ProtectedRoute>
          }
        />
      )}
      {IS_NATIVE ? null : (
        <Route
          path="/admin/payroll/runs/:id/payslips"
          element={
            <ProtectedRoute roles={['admin', 'hr']}>
              <PayslipsPrintPage />
            </ProtectedRoute>
          }
        />
      )}

      <Route
        element={
          <ProtectedRoute roles={['admin', 'hr']}>
            <AppShell nav={adminNav} title="Admin" />
          </ProtectedRoute>
        }
      >
        <Route path="/admin" element={<AdminDashboard />} />
        <Route path="/admin/outlets" element={<OutletsPage />} />
        <Route path="/admin/outlets/new" element={<NewOutletPage />} />
        <Route path="/admin/outlets/:id" element={<EditOutletPage />} />
        <Route path="/admin/employees" element={<EmployeesListPage />} />
        <Route path="/admin/employees/deleted" element={<DeletedEmployeesPage />} />
        <Route path="/admin/employees/new" element={<CreateEmployeePage />} />
        <Route path="/admin/employees/bulk" element={<BulkEmployeesPage />} />
        <Route path="/admin/employees/:id" element={<EditEmployeePage />} />
        <Route path="/admin/attendance" element={<AttendancePage />} />
        <Route path="/admin/field-visits" element={<FieldVisitsPage />} />
        <Route path="/admin/hiring" element={<HiringPage />} />
        <Route path="/admin/documents" element={<DocumentsPage />} />
        <Route path="/admin/reports" element={<ReportsPage />} />
        <Route path="/admin/regularisations" element={<RegularisationsPage />} />
        <Route path="/admin/shifts" element={<ShiftsPage />} />
        <Route path="/admin/roster" element={<RosterPage />} />
        <Route path="/admin/leave/approvals" element={<LeaveApprovalsPage />} />
        <Route path="/admin/leave/balances" element={<LeaveBalancesPage />} />
        <Route path="/admin/leave/policies" element={<LeavePoliciesPage />} />
        <Route path="/admin/sales" element={<SalesPage />} />
        <Route path="/admin/settings/petpooja" element={<PetpoojaSettingsPage />} />
        <Route path="/admin/service-charge" element={<ServiceChargePage />} />
        <Route path="/admin/service-charge/runs/:id" element={<ServiceChargeRunPage />} />
        <Route path="/admin/training" element={<TrainingPage />} />
        <Route path="/admin/training/modules/:id" element={<TrainingModuleEditor />} />
        <Route path="/admin/evaluations" element={<EvaluationsPage />} />
        <Route path="/admin/evaluations/questionnaires/:id" element={<EvaluationBuilderPage />} />
        <Route path="/admin/evaluations/runs/:id" element={<EvaluationRunPage />} />
        <Route path="/admin/settings" element={<SettingsPage />} />
        <Route path="/admin/gift-codes" element={<GiftCodesPage />} />
        <Route path="/admin/announcements" element={<AnnouncementsAdminPage />} />
        <Route path="/admin/signature" element={<SignaturePage />} />
        <Route path="/admin/payroll" element={<PayrollPage />} />
        <Route path="/admin/overtime" element={<OvertimePage />} />
        <Route path="/admin/payroll/runs/:id" element={<PayrollRunPage />} />
        <Route path="/admin/fnf" element={<FnfListPage />} />
        <Route path="/admin/fnf/:id" element={<FnfDetailPage />} />
        <Route path="/admin/pips" element={<PipsPage />} />
        <Route path="/admin/cards" element={<CardsPage />} />
        <Route path="/admin/settings/cards" element={<CardSettingsPage />} />
        <Route path="/admin/grievances" element={<GrievancesPage />} />
        <Route path="/admin/employees/:id/snapshot" element={<EmployeeSnapshotPage />} />
        <Route path="/admin/notifications" element={<NotificationsPage />} />
      </Route>

      <Route
        element={
          <ProtectedRoute>
            <EmployeeShell />
          </ProtectedRoute>
        }
      >
        <Route path="/me" element={<PunchPage />} />
        <Route path="/me/history" element={<MyAttendancePage />} />
        <Route path="/me/regularise" element={<RegularisePage />} />
        <Route path="/me/roster" element={<MyRosterPage />} />
        <Route
          path="/me/team-roster"
          element={
            <ProtectedRoute roles={['manager', 'admin', 'hr']}>
              <RosterPage />
            </ProtectedRoute>
          }
        />
        <Route path="/me/leave" element={<LeavePage />} />
        <Route path="/me/overview" element={<MyDashboard />} />
        <Route path="/me/payslips" element={<PayslipPage />} />
        <Route path="/me/policies" element={<PoliciesPage />} />
        <Route path="/me/documents" element={<MyDocumentsPage />} />
        <Route path="/me/overtime" element={<MyOvertimePage />} />
        <Route path="/me/incentives" element={<MyIncentivesPage />} />
        <Route path="/me/performance" element={<MyPerformancePage />} />
        <Route path="/me/pip" element={<MyPipPage />} />
        <Route path="/me/grievances" element={<MyGrievancesPage />} />
        <Route path="/me/notifications" element={<NotificationsPage />} />
        <Route path="/me/announcements" element={<AnnouncementsPage />} />
        <Route path="/me/training" element={<MyTrainingPage />} />
        <Route path="/me/team-training" element={<TeamTrainingPage />} />
        <Route path="/me/training/:id" element={<TrainingModulePage />} />
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}
