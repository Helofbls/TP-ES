import React, { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import FeatureRequestList from './components/FeatureRequestList';
import FeatureRequestForm from './components/FeatureRequestForm';
import FeatureRequestDetail from './components/FeatureRequestDetail';
import AdminUsersPage from './components/admin/AdminUsersPage';
//P23
import AdminWorkspacesPage from './components/admin/AdminWorkspacesPage';
import Login from './components/auth/Login';
import Register from './components/auth/Register';
//P3
import ForgotPassword from './components/auth/ForgotPassword';
import ResetPassword from './components/auth/ResetPassword';
//P10
import RoadmapPage from './components/roadmap/RoadmapPage';
//P11
import UserStoriesPage from './components/stories/UserStoriesPage';
import BacklogPage from './components/backlog/BacklogPage';
//P12
import TeamWorkspacePage from './components/team/TeamWorkspacePage';
//P13
import NotificationsPage from './components/notifications/NotificationsPage';
//P24
import ImpedimentsPage from './components/notifications/ImpedimentsPage';
//P14
import PrioritizationPage from './components/prioritization/PrioritizationPage';
import PrioritizationBoard from './components/prioritization/PrioritizationBoard';
//P16
import ReleaseForms from './components/roadmap/ReleaseForms';

//P17
import DashboardPage from './components/dashboard/DashboardPage';
import AnalyticsPage from './components/analytics/AnalyticsPage';

//P19
import MyWorkPage from './components/work/MyWorkPage';

// Páginas que podem ficar guardadas no endereço (#team, #admin...).
// Quem criar uma página nova acrescenta-a aqui.
// 'releases' (P16) já não está no menu: abre-se pelos botões do Roadmap.
const PAGES = [
  'my-work',
  'dashboard',
  'analytics', // P17
  'requests',
  'prioritization',
  'prioritization-advanced', // arrastar, ordem IA e ROI
  'team',
  'backlog',
  'roadmap',
  'stories',
  'releases',
  'notifications',
  'notifications-impediments', // P24: impedimentos e canais
  'admin',
  'workspaces', // P23: workspaces (administração)
];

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
  const [storyTarget, setStoryTarget] = useState(null); // story aberta a partir de um pedido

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
    setStoryTarget(null);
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

  // P13: a partir de uma notificação, vai para o ecrã dos pedidos e abre o detalhe
  const openRequestFromNotification = (id) => {
    handleNavigate('requests');
    openRequestDetail(id);
  };

  const openStory = (requestId, storyId) => {
    handleNavigate('stories');
    setStoryTarget({ initialRequestId: requestId, initialStoryId: storyId });
  };

  return (
    <Layout
      activePage={
        { 'prioritization-advanced': 'prioritization', analytics: 'dashboard', workspaces: 'admin', 'notifications-impediments': 'notifications' }[activePage] || activePage
      }
      onNavigate={handleNavigate}
      onNewRequest={() => {
        handleNavigate('requests');
        setRequestSubView('create');
      }}
    >
      {activePage === 'admin' && user.is_admin ? (
        <AdminUsersPage />
      ) : activePage === 'workspaces' && user.is_admin ? (
        <AdminWorkspacesPage />
      ) : activePage === 'notifications-impediments' ? (
        <ImpedimentsPage onOpenRequest={openRequestFromNotification} />
      ) : activePage === 'dashboard' ? (
        <DashboardPage onOpenAnalytics={() => handleNavigate('analytics')} />
      ) : activePage === 'analytics' ? (
        <AnalyticsPage />
      ) : activePage === 'prioritization' ? (
        <PrioritizationBoard onOpenAdvanced={() => handleNavigate('prioritization-advanced')} />
      ) : activePage === 'prioritization-advanced' ? (
        <PrioritizationPage />
      ) : activePage === 'team' ? (
        <TeamWorkspacePage />
      ) : activePage === 'releases' ? (
        <ReleaseForms onBack={() => handleNavigate('roadmap')} />
      ) : activePage === 'backlog' ? (
        <BacklogPage />
      ) : activePage === 'roadmap' ? (
        <RoadmapPage onNavigate={handleNavigate} />
      ) : activePage === 'stories' ? (
        <UserStoriesPage {...storyTarget} />
      ) : activePage === 'notifications' ? (
        <NotificationsPage
          onOpenRequest={openRequestFromNotification}
          onOpenTeam={() => handleNavigate('team')}
        />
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
          onOpenStory={openStory}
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