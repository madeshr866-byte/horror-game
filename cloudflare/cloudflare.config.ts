import { bindings, defineConfig, defineContainer, exports } from 'cf/config';
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' };

// Note: Current Cloudflare docs deprecate the `default` scheduling policy (the only policy
// that accepts `maxInstances` in config). The replacement `durable-object` policy does not
// support `maxInstances`; single-instance execution is enforced in worker/index.ts by routing
// every request to one fixed Durable Object name ("singleton").
// If you specifically require platform-enforced maxInstances: 1 on the deprecated `default`
// policy, see the notes in the migration summary.
const serverContainer = defineContainer({
  name: 'granny-escape-server',
  schedulingPolicy: 'durable-object',
  images: {
    server: {
      dockerfile: '../Dockerfile',
      buildContext: '..',
    },
  },
  observability: {
    enabled: true,
  },
});

export default defineConfig({
  worker: {
    name: 'granny-escape-server',
    entrypoint,
    compatibilityDate: '2026-12-29',
    observability: {
      enabled: true,
      logs: {
        enabled: true,
        headSamplingRate: 1,
      },
      traces: {
        enabled: true,
        headSamplingRate: 0.01,
      },
    },
    env: {
      NODE_ENV: bindings.text('production'),
      PORT: bindings.text('2567'),
      TRUST_PROXY: bindings.text('1'),
      // Replace with your production Cloudflare Pages origin(s), comma-separated, no trailing slash.
      ALLOWED_ORIGINS: bindings.text('https://<your-pages-project>.pages.dev'),
      // Upload via `cf deploy --secrets-file .dev.vars` or `cf workers secrets update METRICS_TOKEN`.
      // Never commit a secret value to this file.
      METRICS_TOKEN: bindings.secret(),
    },
    exports: {
      EscapeServerContainer: exports.durableObject({
        storage: 'sqlite',
        container: serverContainer,
      }),
    },
  },
  containers: [serverContainer],
});
