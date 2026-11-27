import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import FeatureRequestForm from './components/FeatureRequestForm';
import AdminUsersPage from './components/admin/AdminUsersPage';
import Login from './components/auth/Login';
import Register from './components/auth/Register';
//P3
import ForgotPassword from './components/auth/ForgotPassword';
import ResetPassword from './components/auth/ResetPassword';

const AppContent = () => {
  const { user, loading } = useAuth();
  const params = new URLSearchParams(window.location.search);
  const resetUid = params.get('uid');
  const resetToken = params.get('token');
  const [authView, setAuthView] = useState(resetUid && resetToken ? 'reset' : 'login');
  const [activePage, setActivePage] = useState('requests');

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-500 text-sm">
        A carregar...
      </div>
    );
  }

  if (!user) {
    if (authView === 'register') {
      return <Register onSwitchToLogin={() => setAuthView('login')} />;
    }
    if (authView === 'forgot') {
      return <ForgotPassword onBackToLogin={() => setAuthView('login')} />;
    }
    if (authView === 'reset') {
      return (
        <ResetPassword
          uid={resetUid}
          token={resetToken}
          onDone={() => {
            window.history.replaceState({}, '', '/');
            setAuthView('login');
          }}
        />
      );
    }
    return (
      <Login
        onSwitchToRegister={() => setAuthView('register')}
        onForgotPassword={() => setAuthView('forgot')}
      />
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