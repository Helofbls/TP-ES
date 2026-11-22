import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import FeatureRequestForm from './components/FeatureRequestForm';
import AdminUsersPage from './components/admin/AdminUsersPage';
import Login from './components/auth/Login';
import Register from './components/auth/Register';

const AppContent = () => {
  const { user, loading } = useAuth();
  const [authView, setAuthView] = useState('login');
  const [activePage, setActivePage] = useState('requests');

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-500 text-sm">
        A carregar...
      </div>
    );
  }

  if (!user) {
    return authView === 'login' ? (
      <Login onSwitchToRegister={() => setAuthView('register')} />
    ) : (
      <Register onSwitchToLogin={() => setAuthView('login')} />
    );
  }

  return (
   <Layout activePage={activePage} onNavigate={setActivePage}>
      {activePage === 'admin' && user.is_admin ? (
        <AdminUsersPage />
      ) : (
        <FeatureRequestForm />
      )}
    </Layout>
  );
};

function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}

export default App;