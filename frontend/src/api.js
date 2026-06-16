import axios from "axios";

const baseURL = import.meta.env.VITE_API_BASE_URL || "http://localhost:8080";

export const api = axios.create({ baseURL });

const initialToken = getStoredToken();
if (initialToken) {
  api.defaults.headers.common.Authorization = `Bearer ${initialToken}`;
}

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error?.response?.status === 401) {
      clearToken();
      if (typeof window !== "undefined" && window.location.pathname.startsWith("/app")) {
        window.location.assign("/login");
      }
    }
    return Promise.reject(error);
  }
);

export function setAuthToken(token) {
  if (token) api.defaults.headers.common.Authorization = `Bearer ${token}`;
  else delete api.defaults.headers.common.Authorization;
}

export function getStoredToken() {
  if (typeof localStorage === "undefined") return null;
  return localStorage.getItem("token");
}

export function storeToken(token) {
  localStorage.setItem("token", token);
  setAuthToken(token);
}

export function clearToken() {
  localStorage.removeItem("token");
  setAuthToken(null);
}

export function getAlertEvents(projectId) {
  return api.get(`/api/projects/${projectId}/alerts/events`);
}

export function getUnreadAlertCount(projectId) {
  return api.get(`/api/projects/${projectId}/alerts/unread-count`);
}

export function getAlertEmailStatus(projectId) {
  return api.get(`/api/projects/${projectId}/alerts/email-status`);
}

export function markAlertRead(projectId, alertId) {
  return api.patch(`/api/projects/${projectId}/alerts/events/${alertId}/read`, {});
}

export function markAllAlertsRead(projectId) {
  return api.patch(`/api/projects/${projectId}/alerts/read-all`, {});
}

export function getAlertRecipients(projectId) {
  return api.get(`/api/projects/${projectId}/alerts/recipients`);
}

export function addAlertRecipient(projectId, data) {
  return api.post(`/api/projects/${projectId}/alerts/recipients`, data);
}

export function deleteAlertRecipient(projectId, recipientId) {
  return api.delete(`/api/projects/${projectId}/alerts/recipients/${recipientId}`);
}

export function sendTestAlert(projectId) {
  return api.post(`/api/projects/${projectId}/alerts/test`, {});
}

export function getAgents(projectId) {
  return api.get(`/api/projects/${projectId}/agents`);
}

export function createAgent(projectId, data) {
  return api.post(`/api/projects/${projectId}/agents`, data);
}

export function deleteAgent(projectId, agentId) {
  return api.delete(`/api/projects/${projectId}/agents/${agentId}`);
}
