import { DEPLOYED_API_BASE_URL } from './api-origin';

export const environment = {
  production: false,
  apiBaseUrl: DEPLOYED_API_BASE_URL,
} as const;
