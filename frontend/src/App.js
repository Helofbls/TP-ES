import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import FeatureRequestList from './components/FeatureRequestList';
import FeatureRequestForm from './components/FeatureRequestForm';
import FeatureRequestDetail from './components/FeatureRequestDetail';
import AdminUsersPage from './components/admin/AdminUsersPage';
import Login from './components/auth/Login';
import Register from './components/auth/Register';

const AppContent = () => {
  const { user, loading } = useAuth();
  const [authView, setAuthView] = useState('login');
  const [activePage, setActivePage] = useState('requests');
  const [requestSubView, setRequestSubView] = useState('list'); 
  const [selectedRequestId, setSelectedRequestId] = useState(null);
  const [editingRequest, setEditingRequest] = useState(null);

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

  const handleNavigate = (page) => {
    setActivePage(page);
    if (page === 'requests') {
      setRequestSubView('list');
      setSelectedRequestId(null);
      setEditingRequest(null);
    }
  };

  const openRequestDetail = (id) => {
    setSelectedRequestId(id);
    setEditingRequest(null);
    setRequestSubView('detail');
  };

  const openRequestEdit = (reqObj) => {
    setEditingRequest(reqObj);
    setRequestSubView('edit');
  };

  return (
    <Layout activePage={activePage} onNavigate={handleNavigate}>
      {activePage === 'admin' && user.is_admin ? (
        <AdminUsersPage />
      ) : requestSubView === 'create' ? (
        <FeatureRequestForm
          onBack={() => setRequestSubView('list')}
          onSuccess={(created) => openRequestDetail(created.id)}
          onSelectRequest={openRequestDetail}
        />
      ) : requestSubView === 'edit' && editingRequest ? (
        <FeatureRequestForm
          initialData={editingRequest}
          onBack={() => setRequestSubView('detail')}
          onSuccess={(updated) => openRequestDetail(updated.id)}
        />
      ) : requestSubView === 'detail' && selectedRequestId ? (
        <FeatureRequestDetail
          requestId={selectedRequestId}
          onBack={() => setRequestSubView('list')}
          onEdit={openRequestEdit}
        />
      ) : (
        <FeatureRequestList
          onNewRequest={() => setRequestSubView('create')}
          onSelectRequest={openRequestDetail}
        />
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