const env = (import.meta as any).env;

export const API_BASE_URL = env?.VITE_API_URL
  || (env?.PROD ? window.location.origin : 'http://localhost:4000');
