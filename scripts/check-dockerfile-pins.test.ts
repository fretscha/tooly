import { describe, expect, it } from 'vitest';
import { findUnpinnedImages } from './lib/dockerfilePins.ts';

const DIGEST = `sha256:${'a'.repeat(64)}`;

describe('findUnpinnedImages', () => {
  it('passes when every FROM and every *_IMAGE default is pinned', () => {
    const dockerfile = [
      `ARG NODE_IMAGE=docker.io/library/node:24-bookworm-slim@${DIGEST}`,
      `ARG RUNTIME_IMAGE=gcr.io/distroless/nodejs24-debian12:nonroot@${DIGEST}`,
      'FROM ${NODE_IMAGE} AS build',
      'RUN true',
      'FROM ${RUNTIME_IMAGE}',
      'COPY --from=build /a /a',
    ].join('\n');
    expect(findUnpinnedImages(dockerfile)).toEqual([]);
  });

  it('names the line of an ARG *_IMAGE default that is a bare tag', () => {
    const dockerfile = [
      `ARG NODE_IMAGE=node:24@${DIGEST}`,
      'ARG RUNTIME_IMAGE=gcr.io/distroless/nodejs24-debian12:nonroot',
      'FROM ${NODE_IMAGE} AS build',
      'FROM ${RUNTIME_IMAGE}',
    ].join('\n');
    const found = findUnpinnedImages(dockerfile);
    // The FROM that uses the ARG is not reported again: one finding per cause.
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ line: 2, reference: 'gcr.io/distroless/nodejs24-debian12:nonroot' });
    expect(found[0]?.problem).toMatch(/ARG RUNTIME_IMAGE/);
  });

  it('flags a literal FROM without a digest', () => {
    expect(findUnpinnedImages('FROM node:24-bookworm-slim AS build')).toEqual([
      expect.objectContaining({ line: 1, reference: 'node:24-bookworm-slim' }),
    ]);
  });

  it('accepts a literal FROM with a digest, and a --platform flag', () => {
    expect(findUnpinnedImages(`FROM --platform=linux/amd64 node:24@${DIGEST}`)).toEqual([]);
  });

  it('rejects a digest that is not 64 hex characters', () => {
    for (const bad of [
      'sha256:abc',
      `sha256:${'g'.repeat(64)}`,
      `sha256:${'a'.repeat(63)}`,
      `sha256:${'a'.repeat(65)}`,
      `sha512:${'a'.repeat(64)}`,
    ]) {
      expect(findUnpinnedImages(`FROM node:24@${bad}`), bad).toHaveLength(1);
    }
  });

  it('does not count a digest mentioned in a comment', () => {
    expect(findUnpinnedImages(`# was node:24@${DIGEST}\nFROM node:24`)).toHaveLength(1);
  });

  it('exempts scratch and earlier build stages', () => {
    const dockerfile = [`FROM node:24@${DIGEST} AS build`, 'FROM build AS test', 'FROM scratch'].join('\n');
    expect(findUnpinnedImages(dockerfile)).toEqual([]);
  });

  it('flags a FROM whose variable has no default', () => {
    const found = findUnpinnedImages('ARG BASE\nFROM ${BASE}');
    expect(found.length).toBeGreaterThan(0);
    expect(found.some((f) => f.line === 2)).toBe(true);
  });

  it('flags an ARG *_IMAGE without any default', () => {
    expect(findUnpinnedImages('ARG BASE_IMAGE')).toEqual([expect.objectContaining({ line: 1 })]);
  });

  it('reads instructions that continue over several lines', () => {
    const dockerfile = `ARG RUNTIME_IMAGE=\\\n  gcr.io/distroless/nodejs24-debian12:nonroot\nFROM \${RUNTIME_IMAGE}`;
    expect(findUnpinnedImages(dockerfile).length).toBeGreaterThan(0);
  });

  it('does not count a bare ARG inside a stage that re-exposes a pinned global one', () => {
    const dockerfile = [`ARG RUNTIME_IMAGE=gcr.io/x/y:1@${DIGEST}`, `FROM node:24@${DIGEST}`, 'ARG RUNTIME_IMAGE'].join(
      '\n',
    );
    expect(findUnpinnedImages(dockerfile)).toEqual([]);
  });

  it('ignores ARGs that are not images', () => {
    expect(findUnpinnedImages(`ARG PNPM_VERSION=11.25.0\nFROM node:24@${DIGEST}`)).toEqual([]);
  });

  describe('build inputs that are not FROM lines', () => {
    it('flags a syntax directive without a digest, and accepts a pinned one', () => {
      const found = findUnpinnedImages(`# syntax=docker/dockerfile:1\nFROM node:24@${DIGEST}`);
      expect(found).toEqual([expect.objectContaining({ line: 1, reference: 'docker/dockerfile:1' })]);
      expect(findUnpinnedImages(`# syntax=docker/dockerfile:1@${DIGEST}\nFROM node:24@${DIGEST}`)).toEqual([]);
    });

    it('ignores a syntax comment that is not in the leading block', () => {
      expect(findUnpinnedImages(`FROM node:24@${DIGEST}\n# syntax=docker/dockerfile:1`)).toEqual([]);
    });

    it('flags COPY --from with an image that has no digest, and accepts stages, indexes and pinned images', () => {
      const dockerfile = [
        `FROM node:24@${DIGEST} AS build`,
        'COPY --from=busybox:1 /bin/sh /sh',
        'COPY --from=build /a /a',
        'COPY --from=0 /a /b',
        'COPY --chown=1:1 --from=build /a /c',
        `COPY --from=busybox:1@${DIGEST} /bin/sh /sh2`,
        'COPY --from=7 /a /d',
      ].join('\n');
      const found = findUnpinnedImages(dockerfile);
      expect(found.map((f) => [f.line, f.reference])).toEqual([
        [2, 'busybox:1'],
        [7, '7'],
      ]);
    });

    it('flags RUN --mount from= with an image that has no digest', () => {
      const dockerfile = [
        `FROM node:24@${DIGEST} AS build`,
        'RUN --mount=type=bind,from=tools:latest,target=/t true',
        'RUN --mount=type=bind,from=build,target=/t true',
        `RUN --mount=type=cache,target=/c --mount=type=bind,source=/x,from=x:1@${DIGEST},target=/t true`,
      ].join('\n');
      expect(findUnpinnedImages(dockerfile).map((f) => [f.line, f.reference])).toEqual([[2, 'tools:latest']]);
    });
  });

  it('finds no problem in the repository Dockerfile: every base image is pinned', async () => {
    const { readFileSync } = await import('node:fs');
    const text = readFileSync(new URL('../docker/Dockerfile', import.meta.url), 'utf8');
    expect(findUnpinnedImages(text).map((f) => f.reference)).toEqual([]);
    // An empty result would also come from a file the check cannot read: the distroless reference must be there.
    expect(text).toMatch(/gcr\.io\/distroless\/nodejs24-debian12:nonroot@sha256:[0-9a-f]{64}/);
  });
});
