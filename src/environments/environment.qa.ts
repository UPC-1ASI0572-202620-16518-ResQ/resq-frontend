// Explicit loopback target for intercepted browser tests and isolated local APIs.
export const environment = {
  production: false,
  apiBaseUrl: 'http://localhost:5058/',
} as const;
