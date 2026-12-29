import { DurableObject } from 'cloudflare:workers';

const SINGLETON_INSTANCE_NAME = 'singleton';
const DEFAULT_CONTAINER_PORT = 2567;

// In the native Durable Object Container API, setInactivityTimeout() replaces Container.sleepAfter.
// Max allowed value is 6 hours (21_600_000 ms).
// Match verification from the codebase:
// - Custom matchTimerSec max: 1800 s (30 min); default presets have matchTimerSec = 0 (no cap).
// - Server idle cleanups: IDLE_LOBBY_TIMEOUT_MS = 10 min, IDLE_MATCH_TIMEOUT_MS = 5 min,
//   SOLO_IDLE_TIMEOUT_MS = 2 min, RECONNECT_GRACE_SEC = 30 s.
// - 60 min covers a max-length 30-min match + lobby wait + reconnect/post-match buffer
//   even if long-lived WebSocket traffic alone does not reset the DO inactivity clock.
const INACTIVITY_TIMEOUT_MS = 60 * 60 * 1000;

// "basic" = 1/4 vCPU, 1 GiB RAM, 4 GB disk.
// DEPLOY.md load-test baseline: 30 rooms (~120 players) used ~99.5 MiB RSS and ~15% of 1 vCPU.
const CONTAINER_INSTANCE_TYPE = 'basic' as const;

const READINESS_MAX_ATTEMPTS = 100;
const READINESS_POLL_INTERVAL_MS = 200;
const READINESS_PROBE_TIMEOUT_MS = 1000;
const STARTED_CONFIG_STORAGE_KEY = 'started_container_config';

interface StartedContainerConfig {
  image: string;
  envHash: string;
}

function parseContainerPort(raw: string | undefined): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : DEFAULT_CONTAINER_PORT;
}

async function computeEnvHash(env: Record<string, string>): Promise<string> {
  const canonical = Object.entries(env).sort(([a], [b]) => a.localeCompare(b));
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(canonical)),
  );
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Relay WebSocket traffic inside the Durable Object per /sandbox/previews/ ("Keep WebSocket
// connections open") so open connections keep the container alive even without HTTP requests.
function bridge(response: Response): Response {
  const upstream = response.webSocket!;
  const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
  // Receive binary messages as `ArrayBuffer` instead of `Blob`
  upstream.binaryType = 'arraybuffer';
  server.binaryType = 'arraybuffer';
  upstream.accept();
  server.accept();
  // A listener that throws drops the connection, so these never throw.
  const relay = (from: WebSocket, to: WebSocket): void => {
    from.addEventListener('message', (event) => {
      try {
        to.send(event.data);
      } catch {
        from.close(1011, 'The other side closed');
      }
    });
    from.addEventListener('close', (event) => {
      // 1005 and 1006 report a missing or abnormal close and cannot be sent.
      const code = event.code === 1005 || event.code === 1006 ? 1000 : event.code;
      try {
        to.close(code, event.reason);
      } catch {
        // Ignore close errors when the peer socket is already closed.
      }
    });
  };
  relay(server, upstream);
  relay(upstream, server);
  // Pass on the subprotocol that the server chose. A browser closes a
  // connection that requested one and receives none.
  const headers = new Headers();
  const protocol = response.headers.get('Sec-WebSocket-Protocol');
  if (protocol) {
    headers.set('Sec-WebSocket-Protocol', protocol);
  }
  return new Response(null, { status: 101, webSocket: client, headers });
}

function normalizePathname(pathname: string): string | null {
  try {
    const decoded = decodeURIComponent(pathname);
    const collapsed = decoded.toLowerCase().replace(/\/+/g, '/').replace(/\/+$/, '');
    return collapsed.length > 0 ? collapsed : '/';
  } catch {
    return null;
  }
}

function extractMetricsToken(request: Request, url: URL): string {
  const authHeader = request.headers.get('authorization') ?? '';
  const bearerMatch = /^bearer\s+(.+)$/i.exec(authHeader);
  const bearerToken = bearerMatch?.[1]?.trim() ?? '';
  const headerToken = request.headers.get('x-metrics-token')?.trim() ?? '';
  const queryToken = url.searchParams.get('token')?.trim() ?? '';
  return bearerToken || headerToken || queryToken;
}

async function timingSafeEqualString(provided: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(provided)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(providedHash, expectedHash);
}

function jsonError(status: number, error: string, code: string): Response {
  return new Response(JSON.stringify({ error, code }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function buildForwardedRequestWithClientIp(request: Request): Request {
  const headers = new Headers(request.headers);
  const cfConnectingIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfConnectingIp) {
    headers.set('X-Forwarded-For', cfConnectingIp);
  } else {
    // Strip any untrusted caller-supplied value when CF-Connecting-IP is absent (e.g. local dev).
    headers.delete('X-Forwarded-For');
  }
  return new Request(request, { headers });
}

export class EscapeServerContainer extends DurableObject<Env> {
  private starting: Promise<void> | undefined;
  private monitoring: Promise<void> | undefined;
  private ready = false;
  private containerGeneration = 0;
  private readonly port: number;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.port = parseContainerPort(env.PORT);

    const container = ctx.container;
    if (container?.running) {
      // setInactivityTimeout() does not survive a Durable Object restart.
      void ctx.blockConcurrencyWhile(() =>
        container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS),
      );
      this.observeExit();
    }
  }

  async fetch(request: Request): Promise<Response> {
    const container = this.ctx.container;
    if (!container) {
      return jsonError(500, 'Container binding is not configured.', 'CONTAINER_UNAVAILABLE');
    }

    if (!this.ready || !container.running) {
      this.starting ??= this.startAndWaitForPort().finally(() => {
        this.starting = undefined;
      });
      await this.starting;
    }

    const url = new URL(request.url);
    url.protocol = 'http:';
    url.host = 'container';
    const forwarded = new Request(url, request);
    forwarded.headers.delete('host');

    // Use the container port Fetcher's fetch() directly (not legacy containerFetch())
    // and bridge WebSocket upgrades so open connections keep the container running.
    const response = await container.getTcpPort(this.port).fetch(forwarded);
    return response.webSocket ? bridge(response) : response;
  }

  private buildContainerEnv(): Record<string, string> {
    const containerEnv: Record<string, string> = {
      NODE_ENV: this.env.NODE_ENV,
      PORT: String(this.port),
      ALLOWED_ORIGINS: this.env.ALLOWED_ORIGINS,
      TRUST_PROXY: this.env.TRUST_PROXY,
    };
    const metricsToken = this.env.METRICS_TOKEN?.trim();
    if (metricsToken) {
      containerEnv.METRICS_TOKEN = metricsToken;
    }
    return containerEnv;
  }

  private async startAndWaitForPort(): Promise<void> {
    const container = this.ctx.container;
    if (!container) {
      throw new Error('No container is configured for EscapeServerContainer.');
    }

    const image = container.images.server;
    if (!image) {
      throw new Error('Missing configured container image "server".');
    }

    const containerEnv = this.buildContainerEnv();
    const desiredConfig: StartedContainerConfig = {
      image,
      envHash: await computeEnvHash(containerEnv),
    };

    if (container.running) {
      const startedConfig =
        await this.ctx.storage.get<StartedContainerConfig>(STARTED_CONFIG_STORAGE_KEY);
      const configChanged =
        !startedConfig ||
        startedConfig.image !== desiredConfig.image ||
        startedConfig.envHash !== desiredConfig.envHash;

      if (configChanged) {
        this.ready = false;
        this.containerGeneration += 1;
        this.monitoring = undefined;
        await container.destroy();
      } else if (this.ready) {
        return;
      }
    } else {
      this.ready = false;
    }

    if (!container.running) {
      this.containerGeneration += 1;
      this.monitoring = undefined;
      container.start({
        image: desiredConfig.image,
        instance: CONTAINER_INSTANCE_TYPE,
        enableInternet: false,
        env: containerEnv,
      });
      await this.ctx.storage.put(STARTED_CONFIG_STORAGE_KEY, desiredConfig);
    }

    this.observeExit();
    await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);

    const port = container.getTcpPort(this.port);
    let lastError: unknown;
    for (let attempt = 0; attempt < READINESS_MAX_ATTEMPTS; attempt += 1) {
      try {
        const response = await port.fetch('http://container/health', {
          signal: AbortSignal.timeout(READINESS_PROBE_TIMEOUT_MS),
        });
        await response.body?.cancel();
        if (!response.ok) {
          throw new Error(`Health check returned status ${response.status}`);
        }
        this.ready = true;
        return;
      } catch (error) {
        lastError = error;
        await scheduler.wait(READINESS_POLL_INTERVAL_MS);
      }
    }

    throw new Error(`Container did not become ready on port ${this.port}`, {
      cause: lastError,
    });
  }

  private observeExit(): void {
    const container = this.ctx.container;
    if (!container || this.monitoring) return;

    const generation = this.containerGeneration;
    this.monitoring = container
      .monitor()
      .then(() => {
        console.log(JSON.stringify({ event: 'container_exited' }));
      })
      .catch((error: unknown) => {
        console.error(
          JSON.stringify({
            event: 'container_error',
            error: error instanceof Error ? error.message : String(error),
          }),
        );
      })
      .finally(() => {
        if (generation === this.containerGeneration) {
          this.ready = false;
          this.monitoring = undefined;
          this.ctx.waitUntil(this.ctx.storage.delete(STARTED_CONFIG_STORAGE_KEY));
        }
      });
    this.ctx.waitUntil(this.monitoring);
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const pathname = normalizePathname(url.pathname);
    if (pathname === null) {
      return jsonError(400, 'Invalid request path.', 'BAD_REQUEST');
    }

    try {
      if (pathname === '/metrics') {
        const expectedToken = env.METRICS_TOKEN?.trim() ?? '';
        if (!expectedToken) {
          return jsonError(
            403,
            'Metrics endpoint is disabled until METRICS_TOKEN is configured.',
            'DISABLED',
          );
        }
        const suppliedToken = extractMetricsToken(request, url);
        if (!suppliedToken || !(await timingSafeEqualString(suppliedToken, expectedToken))) {
          return jsonError(401, 'Unauthorized', 'INVALID_TOKEN');
        }
      }

      const forwarded = buildForwardedRequestWithClientIp(request);
      const stub = ctx.exports.EscapeServerContainer.getByName(SINGLETON_INSTANCE_NAME);
      return await stub.fetch(forwarded);
    } catch (error) {
      console.error(
        JSON.stringify({
          event: 'worker_proxy_error',
          method: request.method,
          path: pathname,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return jsonError(502, 'Backend container unavailable.', 'BAD_GATEWAY');
    }
  },
} satisfies ExportedHandler<Env>;
