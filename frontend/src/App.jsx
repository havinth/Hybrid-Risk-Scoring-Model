import React, { useEffect } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import ProtectedRoute from "./components/ProtectedRoute";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Dashboard from "./pages/Dashboard";
import ScanHistory from "./pages/ScanHistory";
import Remediation from "./pages/Remediation";
import ThreatIntelligence from "./pages/ThreatIntelligence";
import Agents from "./pages/Agents";
import Settings from "./pages/Settings";
import { useAuth } from "./auth";
import { getStoredToken, setAuthToken } from "./api";

const themeClasses = ["theme-carbon-red", "theme-midnight", "theme-teal", "theme-purple", "theme-graphite", "theme-amber"];

function Boot() {
  const { setUser, token } = useAuth();

  useEffect(() => {
    const t = token || getStoredToken();
    if (t) setAuthToken(t);
    // user is fetched lazily by dashboard requests
    if (t && !token) {
      // noop
    }
  }, [setUser, token]);

  useEffect(() => {
    const storedTheme = localStorage.getItem("hybridRiskTheme") || "carbon-red";
    document.documentElement.classList.remove(...themeClasses);
    document.documentElement.classList.add(`theme-${storedTheme}`);
  }, []);

  return null;
}

export default function App() {
  return (
    <BrowserRouter>
      <div className="min-h-screen bg-[#080B0F]">
        <Boot />
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route
            path="/app"
            element={
              <ProtectedRoute>
                <Dashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/scan-history"
            element={
              <ProtectedRoute>
                <ScanHistory />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/remediation"
            element={
              <ProtectedRoute>
                <Remediation />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/threat-intelligence"
            element={
              <ProtectedRoute>
                <ThreatIntelligence />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/agents"
            element={
              <ProtectedRoute>
                <Agents />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/settings"
            element={
              <ProtectedRoute>
                <Settings />
              </ProtectedRoute>
            }
          />
        </Routes>
      </div>
    </BrowserRouter>
  );
}
