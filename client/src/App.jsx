import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, ToastProvider, useAuth } from './context.jsx';
import Layout from './components/Layout.jsx';
import { TimerProvider } from './components/Timer.jsx';
import { Spinner } from './components/ui.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Timesheet from './pages/Timesheet.jsx';
import Leave from './pages/Leave.jsx';
import Holidays from './pages/Holidays.jsx';
import Approvals from './pages/Approvals.jsx';
import Reports from './pages/Reports.jsx';
import Team from './pages/Team.jsx';
import Projects from './pages/Projects.jsx';
import AdminSettings from './pages/AdminSettings.jsx';
import Profile from './pages/Profile.jsx';

function Guard({ roles, children }) {
  const { user } = useAuth();
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return children;
}

function AppRoutes() {
  const { user, loading } = useAuth();
  if (loading) return <div className="boot"><Spinner variant="inline" label="Loading TimeTrack…" /></div>;
  if (!user) {
    return (
      <Routes>
        <Route path="*" element={<Login />} />
      </Routes>
    );
  }
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="timesheet" element={<Timesheet />} />
        <Route path="leave" element={<Leave />} />
        <Route path="holidays" element={<Holidays />} />
        <Route path="reports" element={<Reports />} />
        <Route path="profile" element={<Profile />} />
        <Route path="approvals" element={<Guard roles={['manager', 'admin']}><Approvals /></Guard>} />
        <Route path="team" element={<Guard roles={['manager', 'admin']}><Team /></Guard>} />
        <Route path="admin/projects" element={<Guard roles={['admin']}><Projects /></Guard>} />
        <Route path="admin/settings" element={<Guard roles={['admin']}><AdminSettings /></Guard>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <ToastProvider>
        <AuthProvider>
          <TimerProvider>
            <AppRoutes />
          </TimerProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
