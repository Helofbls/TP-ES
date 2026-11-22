import React, { createContext, useState, useContext, useEffect } from 'react';

const AuthContext = createContext(null);

const API_BASE_URL = 'http://localhost:8000/api';

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const savedToken = localStorage.getItem('access_token') || sessionStorage.getItem('access_token');
    const savedUser = localStorage.getItem('user') || sessionStorage.getItem('user');

    if (savedToken && savedUser) {
      setToken(savedToken);
      setUser(JSON.parse(savedUser));
    }
    setLoading(false);
  }, []);

  const login = async (email, password, keepSignedIn = false) => {
    const response = await fetch(`${API_BASE_URL}/auth/login/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.detail || 'Email ou password incorretos.');
    }

    const storage = keepSignedIn ? localStorage : sessionStorage;
    storage.setItem('access_token', data.access);
    storage.setItem('refresh_token', data.refresh);
    storage.setItem('user', JSON.stringify(data.user));

    setToken(data.access);
    setUser(data.user);
    return data.user;
  };

  const register = async (fullName, email, role, password) => {
    const response = await fetch(`${API_BASE_URL}/auth/register/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: fullName,
        email,
        role,
        password,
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

  const logout = () => {
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
    localStorage.removeItem('user');
    sessionStorage.removeItem('access_token');
    sessionStorage.removeItem('refresh_token');
    sessionStorage.removeItem('user');

    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, token, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);