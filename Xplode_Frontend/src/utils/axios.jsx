import axios from 'axios';
import { getAuthToken, setAuthToken } from './auth';

const instance = axios.create({
  baseURL: (import.meta.env.VITE_SERVER_ORIGIN || 'http://localhost:5000') + '/api', // Uses env or falls back to localhost
});

// Add a request interceptor to include the token
instance.interceptors.request.use(
  (config) => {
    const token = getAuthToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Add a response interceptor to handle token expiration
instance.interceptors.response.use(
  (response) => response,
  (error) => {
    const url = error.config?.url || '';
    const auth = error.config?.headers?.Authorization || error.config?.headers?.get?.('Authorization');
    const current = localStorage.getItem('token');
    if (error.response?.status === 401 && current && auth === `Bearer ${current}` && !/^\/(users\/(login|verify-otp|send-otp)|auth)(\/|$)/.test(url)) {
      setAuthToken(null);
    }
    return Promise.reject(error);
  }
);

export default instance;
