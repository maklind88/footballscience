import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config.mjs';
const browser = /(?:storage-forecast|storage-forecast-store|browser-auto-archive|browser-auto-archive-schedule|browser-archive|browser-archive-reuse|browser-archive-migration|history-default-paths|compact-writer|compact-writer-chain|compact-writer-transaction|history-compatible-product|history-recovery-draft|history-recovery-product|save-sync-growth|snapshot-scope-reuse|snapshot-preservation|snapshot-growth|snapshot-history|storage-health|indexeddb-storage-health|storage-history-inspection|history-content-analysis|save-status-snapshot|distinct-snapshot|storage-growth-observability|compact-recovery-readiness)\.smoke\.spec\.mjs$/;
export default defineConfig({...base,outputDir:'../test-results/snapshot-history',reporter:[['list']],projects:[
  {name:'history-contracts',testMatch:/(?:storage-forecast|data-safety-runtime-service-contract|library-cache-pressure)\.api\.spec\.mjs$/},
  {name:'history-chromium',testMatch:browser,use:devices['Desktop Chrome']},
  {name:'history-webkit',testMatch:browser,use:devices['Desktop Safari']},
]});
