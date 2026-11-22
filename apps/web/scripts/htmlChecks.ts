import { createHash } from 'node:crypto';
import { parse } from 'parse5';
import type { DefaultTreeAdapterTypes as T } from 'parse5';

/**
 * Security checks for one built HTML document: the page-level CSP, inline code covered by hashes, and no
 * reference to another origin. Used by check-build.ts; the server only adds frame-ancestors on top.
 */

export const PLACEHOLDER = '/__TOOLY_BASE__';

// Every directive but script-src/style-src must match exactly; those two are "'self'" plus hashes.
const FIXED_DIRECTIVES: Record<string, string> = {
  'default-src': "'self'",
  'img-src': "'self' data: blob:",
  'media-src': "'self' blob:",
  'font-src': "'self'",
  'connect-src': "'self'",
  'worker-src': "'self' blob:",
  'object-src': "'none'",
  'base-uri': "'self'",
  'form-action': "'self'",
};
const URL_ATTRIBUTES = new Set([
  'src',
  'href',
  'action',
  'formaction',
  'poster',
  'data',
  'srcset',
  'component-url',
  'renderer-url',
]);
const EXTERNAL = /^\s*(?:[a-z][a-z0-9+.-]*:)?\/\//i;
const CSS_EXTERNAL = /(?:@import\s+(?:url\()?|url\()\s*['"]?\s*(?:[a-z][a-z0-9+.-]*:)?\/\//i;

export interface HtmlReport {
  problems: string[];
  /** Base-absolute URLs of scripts and island modules the page loads. */
  scriptUrls: string[];
  inlineScripts: number;
  inlineStyles: number;
  policy?: string;
  refreshTarget?: string;
}

type Element = T.Element;

function* elements(node: T.ParentNode): Generator<Element> {
  for (const child of node.childNodes) {
    if ('tagName' in child) {
      yield child;
      yield* elements(child.tagName === 'template' ? (child as T.Template).content : child);
    }
  }
}

function attr(element: Element, name: string): string | undefined {
  return element.attrs.find((a) => a.name === name)?.value;
}

function text(element: Element): string {
  return element.childNodes.map((child) => ('value' in child ? child.value : '')).join('');
}

function sha256(content: string): string {
  return `'sha256-${createHash('sha256').update(content, 'utf8').digest('base64')}'`;
}

function parsePolicy(policy: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();
  for (const part of policy.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) directives.set(name.toLowerCase(), sources);
  }
  return directives;
}

function checkPolicy(policy: string, problems: string[]): Map<string, string[]> {
  const directives = parsePolicy(policy);
  for (const token of [...directives.values()].flat()) {
    const lower = token.toLowerCase();
    if (lower === "'unsafe-inline'" || lower === "'unsafe-eval'" || lower === "'strict-dynamic'")
      problems.push(`CSP contains ${token}`);
    if (token.includes('*')) problems.push(`CSP contains a wildcard (${token})`);
    if (lower.startsWith('http:') || lower.startsWith('https:') || lower.includes('://'))
      problems.push(`CSP allows a remote origin (${token})`);
  }
  for (const [name, expected] of Object.entries(FIXED_DIRECTIVES)) {
    const actual = directives.get(name)?.join(' ');
    if (actual !== expected) problems.push(`CSP ${name} is "${actual ?? '(missing)'}", expected "${expected}"`);
  }
  for (const name of ['script-src', 'style-src']) {
    const sources = directives.get(name);
    if (sources?.[0] !== "'self'" || sources.slice(1).some((s) => !/^'sha256-[A-Za-z0-9+/=]+'$/.test(s)))
      problems.push(`CSP ${name} must be 'self' plus hashes, got "${sources?.join(' ') ?? '(missing)'}"`);
  }
  const allowed = new Set([...Object.keys(FIXED_DIRECTIVES), 'script-src', 'style-src']);
  for (const name of directives.keys()) if (!allowed.has(name)) problems.push(`CSP has unexpected directive ${name}`);
  return directives;
}

const JAVASCRIPT_URL = /^\s*javascript:/i;
const ROOT_RELATIVE = /^\/(?!\/)/;

function isStylesheet(element: Element): boolean {
  return element.tagName === 'link' && (attr(element, 'rel') ?? '').toLowerCase().split(/\s+/).includes('stylesheet');
}

/** A URL under the placeholder base: the server rewrites only "/__TOOLY_BASE__", anything else would miss the base. */
function underBase(value: string, base: string): boolean {
  return value === base || value.startsWith(`${base}/`) || value.startsWith(`${base}?`) || value.startsWith(`${base}#`);
}

export interface CheckOptions {
  /** The base the build was made with; root-relative URLs are checked against it when it is the placeholder. */
  base?: string;
}

export function checkHtml(html: string, options: CheckOptions = {}): HtmlReport {
  const report: HtmlReport = { problems: [], scriptUrls: [], inlineScripts: 0, inlineStyles: 0 };
  const placeholderBuild = options.base === PLACEHOLDER;
  const { problems } = report;
  const all = [...elements(parse(html))];

  const metas = all.filter(
    (e) => e.tagName === 'meta' && attr(e, 'http-equiv')?.toLowerCase() === 'content-security-policy',
  );
  if (metas.length !== 1) problems.push(`expected exactly one CSP meta tag, found ${String(metas.length)}`);
  report.policy = metas[0] ? (attr(metas[0], 'content') ?? '') : '';
  const directives = checkPolicy(report.policy, problems);
  const scriptHashes = new Set(directives.get('script-src') ?? []);
  const styleHashes = new Set(directives.get('style-src') ?? []);

  // A policy delivered by <meta> only governs what is parsed after it, so it must come before any resource.
  let policySeen = false;
  let orderReported = false;
  for (const element of all) {
    if (metas.includes(element)) policySeen = true;
    const resource = element.tagName === 'script' || element.tagName === 'style' || isStylesheet(element);
    if (resource && !policySeen && !orderReported) {
      orderReported = true;
      const what = isStylesheet(element) ? '<link rel="stylesheet">' : `<${element.tagName}>`;
      problems.push(`the CSP meta must precede every <script>, <style> and stylesheet (found ${what} before it)`);
    }
    for (const { name, value } of element.attrs) {
      if (URL_ATTRIBUTES.has(name) && JAVASCRIPT_URL.test(value))
        problems.push(`<${element.tagName} ${name}="${value}"> is a javascript: URL`);
      if (placeholderBuild && URL_ATTRIBUTES.has(name) && name !== 'srcset') {
        const trimmed = value.trim();
        if (ROOT_RELATIVE.test(trimmed) && !underBase(trimmed, PLACEHOLDER))
          problems.push(
            `<${element.tagName} ${name}="${value}"> is root-relative but does not start with ${PLACEHOLDER}`,
          );
      }
      if (name.startsWith('on')) problems.push(`<${element.tagName}> has an inline event handler ${name}`);
      if (name === 'style') problems.push(`<${element.tagName}> has a style attribute`);
      if (name === 'integrity') problems.push(`<${element.tagName}> has an integrity attribute`);
      if (URL_ATTRIBUTES.has(name) && EXTERNAL.test(value))
        problems.push(`<${element.tagName} ${name}="${value}"> points to another origin`);
    }
    if (element.tagName === 'meta' && attr(element, 'http-equiv')?.toLowerCase() === 'refresh') {
      const target = /url=(.*)$/i.exec(attr(element, 'content') ?? '')?.[1]?.trim() ?? '';
      report.refreshTarget = target;
      if (EXTERNAL.test(target)) problems.push(`meta refresh points to another origin (${target})`);
    }
    if (element.tagName === 'script') {
      const src = attr(element, 'src');
      if (src !== undefined) {
        report.scriptUrls.push(src);
        continue;
      }
      report.inlineScripts += 1;
      const content = text(element);
      if (!scriptHashes.has(sha256(content))) problems.push('an inline <script> has no matching hash in script-src');
      if (content.includes(PLACEHOLDER)) problems.push('an inline <script> contains the base-path placeholder');
    }
    if (element.tagName === 'style') {
      report.inlineStyles += 1;
      const content = text(element);
      if (!styleHashes.has(sha256(content))) problems.push('an inline <style> has no matching hash in style-src');
      if (content.includes(PLACEHOLDER)) problems.push('an inline <style> contains the base-path placeholder');
      if (CSS_EXTERNAL.test(content)) problems.push('an inline <style> imports from another origin');
    }
    if (element.tagName === 'astro-island') {
      for (const name of ['component-url', 'renderer-url']) {
        const value = attr(element, name);
        if (value) report.scriptUrls.push(value);
      }
      if (placeholderBuild) {
        for (const [, url] of (attr(element, 'props') ?? '').matchAll(/"(\/(?!\/)[^"]*)"/g)) {
          if (url !== undefined && !underBase(url, PLACEHOLDER))
            problems.push(`island prop URL "${url}" does not start with ${PLACEHOLDER}`);
        }
      }
    }
  }
  return report;
}

export function checkCss(css: string): string[] {
  return CSS_EXTERNAL.test(css) ? ['stylesheet imports or references another origin'] : [];
}
