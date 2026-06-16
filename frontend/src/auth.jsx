import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { api, clearToken, getStoredToken, setAuthToken, storeToken } from "./api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(getStoredToken());

  useEffect(() => {
    if (token) setAuthToken(token);
  }, [token]);

  const value = useMemo(() => ({
    user,
    token,
    async login(email, password) {
      const r = await api.post("/api/auth/login", { email, password });
      storeToken(r.data.token);
      setToken(r.data.token);
      setUser(r.data.user);
    },
    async register(payload) {
      const r = await api.post("/api/auth/register", payload);
      storeToken(r.data.token);
      setToken(r.data.token);
      setUser(r.data.user);
    },
    logout() {
      clearToken();
      setToken(null);
      setUser(null);
    },
    setUser
  }), [user, token]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
