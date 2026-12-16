import React, { createContext, useState, useContext, useEffect } from 'react';

const AuthContext = createContext(null);
const API_BASE_URL = 'http://localhost:8000/api';

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Limpa eventuais restos antigos de storage
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
    localStorage.removeItem('user');
    sessionStorage.removeItem('access_token');
    sessionStorage.removeItem('refresh_token');
    sessionStorage.removeItem('user');

    const restoreSession = async () => {
      try {
        const refreshRes = await fetch(`${API_BASE_URL}/auth/refresh/`, {
          method: 'POST',
          credentials: 'include',
        });

        if (!refreshRes.ok) {
          setLoading(false);
          return;
        }

        const { access } = await refreshRes.json();

        // 2. Obtém os dados reais do utilizador com o novo access token
        const meRes = await fetch(`${API_BASE_URL}/auth/me/`, {
          headers: { Authorization: `Bearer ${access}` },
        });

        if (meRes.ok) {
          const userData = await meRes.json();
          setToken(access);
          setUser(userData);
        }
      } catch {
        setToken(null);
        setUser(null);
      } finally {
        setLoading(false);
      }
    };

    restoreSession();
  }, []);

  const login = async (email, password, keepSignedIn = false) => {
    const response = await fetch(`${API_BASE_URL}/auth/login/`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, keep_signed_in: keepSignedIn }),
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.detail || 'Email ou password incorretos.');
    }

    setToken(data.access);
    setUser(data.user);
    return data.user;
  };

  const register = async (fullName, email, password, confirmPassword) => {
  const response = await fetch(`${API_BASE_URL}/auth/register/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      full_name: fullName,
      email,
      password,
      confirm_password: confirmPassword,
    }),
  });

  const data = await response.json();
  if (!response.ok) {
    const firstErrorKey = Object.keys(data)[0];
    const errorMessage = Array.isArray(data[firstErrorKey])
      ? data[firstErrorKey][0]
      : 'Erro ao criar conta.';
    throw new Error(errorMessage);
  }

  return data;
};

  //P3

    const firstError = (data, fallback) => {
    if (typeof data.detail === 'string') return data.detail;
    const key = Object.keys(data)[0];
    return Array.isArray(data[key]) ? data[key][0] : fallback;
  };

  const requestPasswordReset = async (email) => {
    const response = await fetch(`${API_BASE_URL}/auth/password-reset/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(firstError(data, 'Não foi possível enviar o email.'));
    return data;
  };

  const confirmPasswordReset = async (uid, token, password) => {
    const response = await fetch(`${API_BASE_URL}/auth/password-reset/confirm/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid, token, password }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(firstError(data, 'Não foi possível alterar a palavra-passe.'));
    return data;
  };
  
  const logout = async () => {
    try {
      await fetch(`${API_BASE_URL}/auth/logout/`, {
        method: 'POST',
        credentials: 'include',
      });
    } finally {
      setToken(null);
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, token, loading, login, register, logout, requestPasswordReset, confirmPasswordReset }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);