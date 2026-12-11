import { createAzurePlaywrightConfig } from '@azure/playwright';
import { DefaultAzureCredential } from '@azure/identity';
import { defineConfig } from '@playwright/test';
import config from './playwright.config';

// Requires PLAYWRIGHT_SERVICE_URL and an Entra ID sign-in (for example, az login).
export default defineConfig(
  config,
  createAzurePlaywrightConfig(config, {
    exposeNetwork: process.env.RUNNER_EXPOSE_NETWORK ?? '<loopback>',
    credential: new DefaultAzureCredential(),
  }),
);
