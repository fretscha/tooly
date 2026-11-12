import type { BrowserContext, Page, Worker } from '@playwright/test';

export interface RecordedRequest {
  method: string;
  url: string;
  origin: string;
  pathname: string;
  resourceType: string;
}

export interface CspViolation {
  documentURI: string;
  blockedURI: string;
  violatedDirective: string;
  effectiveDirective: string;
  sourceFile: string;
}

/**
 * Every default check can be relaxed for one test, but only by calling one of these with a reason that says why the
 * product is expected to behave differently there.
 */
export interface Relax {
  crossOriginRequests(reason: string): void;
  requestsOutsideBase(reason: string): void;
  /** Anything but GET (a form submit to the server, an API call); the reason names the request. */
  nonGetRequests(reason: string): void;
  consoleError(pattern: RegExp, reason: string): void;
  /** Tolerates violations of one blocked resource (for example "eval"); any other violation still fails the test. */
  cspViolation(blockedURI: string, reason: string): void;
}

export interface Monitor {
  requests: RecordedRequest[];
  relax: Relax;
  /** Everything that breaks a default rule, one line per finding; empty when the page behaved. */
  problems(): string[];
}

declare global {
  interface Window {
    __cspViolations?: CspViolation[];
    __toolyReportCsp?: (violation: CspViolation) => void;
  }
}

interface Options {
  baseURL: string;
  basePath: string;
  /** Called with the relaxation, so the caller can record it (for example as a test annotation). */
  onRelax?: (kind: string, reason: string) => void;
}

/**
 * Watches one browser context for the things no page of this product may do: violate its Content-Security-Policy,
 * log an error (in the document or in a Web Worker), throw uncaught, or talk to anything but its own origin with
 * anything but GET.
 */
export async function attachMonitor(context: BrowserContext, options: Options): Promise<Monitor> {
  const origin = new URL(options.baseURL).origin;
  const { basePath } = options;
  const violations: CspViolation[] = [];
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const requests: RecordedRequest[] = [];
  const allowedConsole: RegExp[] = [];
  const allowedViolations: string[] = [];
  // An object, not lets: TypeScript cannot see assignments made inside the relax callbacks.
  const allowed = { crossOrigin: false, outsideBase: false, nonGet: false };
  const note = options.onRelax ?? (() => undefined);

  const relax: Relax = {
    crossOriginRequests(reason) {
      allowed.crossOrigin = true;
      note('cross-origin requests', reason);
    },
    requestsOutsideBase(reason) {
      allowed.outsideBase = true;
      note('requests outside the base path', reason);
    },
    nonGetRequests(reason) {
      allowed.nonGet = true;
      note('non-GET requests', reason);
    },
    cspViolation(blockedURI, reason) {
      allowedViolations.push(blockedURI);
      note('CSP violation', `${blockedURI}: ${reason}`);
    },
    consoleError(pattern, reason) {
      allowedConsole.push(pattern);
      note('console error', `${String(pattern)}: ${reason}`);
    },
  };

  // The binding survives navigations; window.__cspViolations is the per-document copy.
  await context.exposeBinding('__toolyReportCsp', (_source, violation: CspViolation) => {
    violations.push(violation);
  });
  await context.addInitScript(() => {
    window.__cspViolations = [];
    window.addEventListener('securitypolicyviolation', (event) => {
      const violation = {
        documentURI: event.documentURI,
        blockedURI: event.blockedURI,
        violatedDirective: event.violatedDirective,
        effectiveDirective: event.effectiveDirective,
        sourceFile: event.sourceFile,
      };
      window.__cspViolations?.push(violation);
      window.__toolyReportCsp?.(violation);
    });
  });

  // Document console messages come through the context; Web Workers (where every mode runs) are attached
  // explicitly, because a failure inside a worker never reaches the document's console.
  context.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(`${message.text()} (${message.location().url})`);
  });
  context.on('weberror', (webError) => {
    pageErrors.push(webError.error().message);
  });
  const watchWorker = (worker: Worker): void => {
    worker.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(`worker: ${message.text()} (${message.location().url})`);
    });
  };
  const watchPage = (page: Page): void => {
    page.on('worker', watchWorker);
    page.on('pageerror', (error) => {
      if (error.name === 'WorkerError' || /worker/i.test(error.stack ?? ''))
        pageErrors.push(`worker: ${error.message}`);
    });
    for (const worker of page.workers()) watchWorker(worker);
  };
  context.on('page', watchPage);
  for (const page of context.pages()) watchPage(page);

  context.on('request', (request) => {
    const url = new URL(request.url());
    requests.push({
      method: request.method(),
      url: request.url(),
      origin: url.origin,
      pathname: url.pathname,
      resourceType: request.resourceType(),
    });
  });

  return {
    requests,
    relax,
    problems() {
      const found: string[] = [];
      for (const violation of violations) {
        if (!allowedViolations.includes(violation.blockedURI)) {
          found.push(`CSP violation: ${violation.violatedDirective} blocked ${violation.blockedURI}`);
        }
      }
      for (const message of pageErrors) found.push(`uncaught error: ${message}`);
      for (const text of consoleErrors) {
        if (!allowedConsole.some((pattern) => pattern.test(text))) found.push(`console error: ${text}`);
      }
      // data: and blob: URLs never touch the network.
      const network = requests.filter((request) => /^https?:$/.test(new URL(request.url).protocol));
      if (!allowed.crossOrigin) {
        for (const request of network.filter((entry) => entry.origin !== origin)) {
          found.push(`request to another origin than ${origin}: ${request.url}`);
        }
      }
      if (basePath !== '' && !allowed.outsideBase) {
        for (const request of network) {
          if (request.pathname !== basePath && !request.pathname.startsWith(`${basePath}/`)) {
            found.push(`request outside ${basePath}/: ${request.url}`);
          }
        }
      }
      if (!allowed.nonGet) {
        for (const request of network.filter((entry) => entry.method !== 'GET')) {
          found.push(`non-GET request: ${request.method} ${request.url}`);
        }
      }
      return found;
    },
  };
}
