import { DEPLOYED_API_BASE_URL } from './api-origin';

export const environment = {
  production: true,
  apiBaseUrl: DEPLOYED_API_BASE_URL,
} as const;
