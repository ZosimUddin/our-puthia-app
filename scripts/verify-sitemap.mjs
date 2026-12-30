#!/usr/bin/env node
/**
 * scripts/verify-sitemap.mjs
 *
 * Automated post-build verifier:
 * 1. Spawns the built production server (dist/server.cjs) on an ephemeral port.
 * 2. Requests EVERY URL listed in dist/sitemap.xml and confirms HTTP 200 (no redirects, no 404s, no noindex).
 * 3. Verifies key dynamic/privacy/404/redirect cases:
 *    - /profile/:id returns 200 with meta robots "noindex, follow" (and zero PII leakage)
 *    - Unknown paths & nonexistent dynamic IDs return real HTTP 404
 *    - Duplicate / wrong-case routes return 301 redirect
 * 4. Always shuts down the temporary server cleanly.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const SITEMAP_PATH = path.join(ROOT_DIR, 'dist', 'sitemap.xml');
const SERVER_PATH = path.join(ROOT_DIR, 'dist', 'server.cjs');
const ORIGIN = 'https://ourputhia.com';
const PORT = 4123;
const LOCAL_BASE = `http://127.0.0.1:${PORT}`;

async function waitForServer(timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${LOCAL_BASE}/`, { redirect: 'manual' });
      if (res.status > 0) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Timed out waiting for temporary dist/server.cjs to start');
}

async function main() {
  if (!fs.existsSync(SITEMAP_PATH)) {
    throw new Error(`Missing ${SITEMAP_PATH}`);
  }
  if (!fs.existsSync(SERVER_PATH)) {
    throw new Error(`Missing ${SERVER_PATH}`);
  }

  const xml = fs.readFileSync(SITEMAP_PATH, 'utf-8');
  const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].trim());
  const uniqueLocs = [...new Set(locs)];

  const profileLocs = uniqueLocs.filter((u) => /\/(profile|citizen)\//.test(u));
  if (profileLocs.length > 0) {
    console.error(`[verify-sitemap] FAIL: Found ${profileLocs.length} profile URL(s) in sitemap.xml!`);
    profileLocs.forEach((u) => console.error(`  - ${u}`));
    process.exit(1);
  }

  const child = spawn(process.execPath, [SERVER_PATH, '--port', String(PORT)], {
    cwd: ROOT_DIR,
    env: { ...process.env, NODE_ENV: 'production' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForServer();

    let okCount = 0;
    const failures = [];
    const noindexWarnings = [];

    // Check sitemap URLs in small concurrent batches
    const CONCURRENCY = 6;
    for (let i = 0; i < uniqueLocs.length; i += CONCURRENCY) {
      const batch = uniqueLocs.slice(i, i + CONCURRENCY);
      await Promise.all(
        batch.map(async (loc) => {
          const urlPath = loc.startsWith(ORIGIN) ? loc.slice(ORIGIN.length) || '/' : loc;
          try {
            const res = await fetch(`${LOCAL_BASE}${urlPath}`, { redirect: 'manual' });
            const body = await res.text();
            if (res.status === 200) {
              okCount++;
              const robotsMatch = body.match(/<meta[^>]+name=["']robots["'][^>]+content=["']([^"']+)["']/i);
              if (robotsMatch && /noindex/i.test(robotsMatch[1])) {
                noindexWarnings.push({ url: loc, robots: robotsMatch[1] });
              }
            } else {
              failures.push({
                url: loc,
                status: res.status,
                location: res.headers.get('location') || '',
              });
            }
          } catch (err) {
            failures.push({ url: loc, status: 'ERR', location: err?.message || String(err) });
          }
        })
      );
    }

    console.log('=== SITEMAP VERIFICATION ===');
    console.log(`Total URLs: ${uniqueLocs.length}`);
    console.log(`HTTP 200:   ${okCount}`);
    console.log(`Non-200:    ${failures.length}`);
    console.log(`Profiles in sitemap: ${profileLocs.length}`);
    if (failures.length > 0) {
      console.log('Non-200 URLs:');
      for (const f of failures) {
        console.log(`  [${f.status}] ${f.url}${f.location ? ` -> ${f.location}` : ''}`);
      }
    }
    if (noindexWarnings.length > 0) {
      console.log('Unexpected noindex on sitemap URLs:');
      for (const w of noindexWarnings) {
        console.log(`  [${w.robots}] ${w.url}`);
      }
    }

    // Verify dynamic profile, real 404s, redirects, and SPA shell
    console.log('\n=== EDGE CASE CHECKS ===');
    const checks = [
      { label: 'PROFILE_VALID', path: '/profile/19FUJuyZpkOW86D326X4GZFiNdr1', expectStatus: 200, expectRobots: 'noindex, follow', forbidText: '01729597319' },
      { label: 'PROFILE_FAKE', path: '/profile/nonexistent-fake-uid-xyz', expectStatus: 404 },
      { label: 'SERVICE_JOB_FAKE', path: '/service/job/nonexistent-fake-job-xyz', expectStatus: 404 },
      { label: 'SERVICE_UNKNOWN_KEY', path: '/service/not-a-real-service-xyz', expectStatus: 404 },
      { label: 'NEWS_FAKE', path: '/news/nonexistent-fake-news-xyz', expectStatus: 404 },
      { label: 'UNKNOWN_PATH', path: '/totally-fake-url-xyz', expectStatus: 404 },
      { label: 'DUP_DOCTOR', path: '/service/doctor', expectStatus: 301, expectLocation: '/doctors' },
      { label: 'DUP_EDUCATION', path: '/service/education', expectStatus: 301, expectLocation: '/education' },
      { label: 'UPPER_NEWS', path: '/NEWS', expectStatus: 301, expectLocation: '/news' },
      { label: 'ADMIN_SPA', path: '/admin', expectStatus: 200, expectRobots: 'noindex, nofollow' },
    ];

    let edgeFailed = false;
    for (const c of checks) {
      const res = await fetch(`${LOCAL_BASE}${c.path}`, { redirect: 'manual' });
      const body = await res.text();
      const loc = res.headers.get('location') || '';
      const robots = (body.match(/<meta[^>]+name=["']robots["'][^>]+content=["']([^"']+)["']/i) || [])[1] || '';
      const title = (body.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || '';

      let ok = res.status === c.expectStatus;
      if (c.expectRobots && !robots.toLowerCase().includes(c.expectRobots.toLowerCase())) ok = false;
      if (c.expectLocation && !loc.endsWith(c.expectLocation)) ok = false;
      if (c.forbidText && body.includes(c.forbidText)) ok = false;

      if (!ok) edgeFailed = true;
      console.log(
        `  ${ok ? 'PASS' : 'FAIL'} | ${c.label} | ${c.path} | HTTP=${res.status}${loc ? ` -> ${loc}` : ''}${robots ? ` | robots="${robots}"` : ''}${title ? ` | title="${title}"` : ''}`
      );
    }

    if (failures.length > 0 || noindexWarnings.length > 0 || edgeFailed) {
      process.exitCode = 1;
    } else {
      console.log('\n[verify-sitemap] ALL CHECKS PASSED (0 non-200 URLs in sitemap.xml).');
    }
  } finally {
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 300));
    if (!child.killed) {
      try { child.kill('SIGKILL'); } catch {}
    }
  }
}

main().catch((err) => {
  console.error('[verify-sitemap] FATAL:', err);
  process.exit(1);
});
