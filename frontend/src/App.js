import React, { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import FeatureRequestList from './components/FeatureRequestList';
import FeatureRequestForm from './components/FeatureRequestForm';
import FeatureRequestDetail from './components/FeatureRequestDetail';
import AdminUsersPage from './components/admin/AdminUsersPage';
import Login from './components/auth/Login';
import Register from './components/auth/Register';
//P3
import ForgotPassword from './components/auth/ForgotPassword';
import ResetPassword from './components/auth/ResetPassword';
//P12
import TeamWorkspacePage from './components/team/TeamWorkspacePage';
//P10
import RoadmapPage from './components/roadmap/RoadmapPage';
//P11
import UserStoriesPage from './components/stories/UserStoriesPage';
import BacklogPage from './components/backlog/BacklogPage';

//P17
import DashboardPage from './components/dashboard/DashboardPage';

//P19
import MyWorkPage from './components/work/MyWorkPage';

// Páginas que podem ficar guardadas no endereço (#team, #admin...).
// Quem criar uma página nova acrescenta-a aqui.



const PAGES = ['my-work','dashboard','requests', 'team', 'backlog', 'roadmap', 'stories', 'admin'];

const getPageFromHash = () => {
  const page = window.location.hash.replace('#', '');
  return PAGES.includes(page) ? page : 'requests';
};

const AppContent = () => {
  const { user, loading } = useAuth();
  const params = new URLSearchParams(window.location.search);
  const resetUid = params.get('uid');
  const resetToken = params.get('token');
  const [authView, setAuthView] = useState(resetUid && resetToken ? 'reset' : 'login');
  const [activePage, setActivePage] = useState(getPageFromHash);
  const [requestSubView, setRequestSubView] = useState('list'); 
  const [selectedRequestId, setSelectedRequestId] = useState(null);
  const [editingRequest, setEditingRequest] = useState(null);

  // Botões "voltar" e "avançar" do browser
  useEffect(() => {
    const onHashChange = () => setActivePage(getPageFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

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

  const handleNavigate = (page) => {
    setActivePage(page);
    window.location.hash = page;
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
            {activePage === 'dashboard' ? (
        <DashboardPage />
      ) :activePage === 'admin' && user.is_admin ? (
        <AdminUsersPage />
      ) : activePage === 'team' ? (
        <TeamWorkspacePage />
      ) : activePage === 'backlog' ? (
        <BacklogPage />
      ) : activePage === 'roadmap' ? (
        <RoadmapPage />
      ) : activePage === 'stories' ? (
        <UserStoriesPage />
        ) : activePage === 'stories' ? (
        <UserStoriesPage />
      ) : activePage === 'my-work' ? (
        <MyWorkPage />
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