#!/usr/bin/env node
/**
 * Record product footage by driving the real web app with Playwright.
 *
 *   node scripts/video/app-shots.mjs <shot> [<shot>...]  [--base https://host] [--login user:pass]
 *   node scripts/video/app-shots.mjs --list
 *
 * Each shot writes video/raw/app-<shot>.webm (1920x1080) plus a JSON sidecar with the
 * real URLs visited and timestamps, so the edit can be checked against what happened.
 * Nothing is mocked: shots read whatever the running instance contains.
 */
import { createRequire } from "module";
import { mkdirSync, renameSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(join(ROOT, "apps/web/package.json"));
const { chromium } = require("@playwright/test");
const OUT = join(ROOT, "video/raw");
mkdirSync(OUT, { recursive: true });

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const BASE = opt("--base", process.env.VIDEO_BASE_URL ?? "http://localhost:3000");
const LOGIN = opt("--login", process.env.VIDEO_LOGIN ?? "");
const shots = args.filter((a, i) => !a.startsWith("--") && !(args[i - 1] ?? "").startsWith("--"));

/** Visible cursor + click ripple (headless recordings have no pointer) */
const CURSOR = `
  (() => {
    if (window.__cursor) return; window.__cursor = 1;
    const c = document.createElement('div');
    c.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;width:22px;height:22px;margin:-3px 0 0 -3px;' +
      'background:url("data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2222%22 height=%2222%22><path d=%22M2 2 L2 18 L7 13 L11 21 L14 19.5 L10 12 L17 12 Z%22 fill=%22white%22 stroke=%22black%22 stroke-width=%221.5%22/></svg>") no-repeat;transition:transform .08s';
    const add = () => document.body && document.body.appendChild(c);
    add(); new MutationObserver(add).observe(document.documentElement, { childList: true });
    addEventListener('mousemove', e => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }, true);
    addEventListener('mousedown', e => {
      const r = document.createElement('div');
      r.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;border:2px solid #b794f4;border-radius:50%;width:10px;height:10px;' +
        'left:' + (e.clientX - 5) + 'px;top:' + (e.clientY - 5) + 'px;transition:all .45s ease-out;opacity:1';
      document.body.appendChild(r);
      requestAnimationFrame(() => { r.style.transform = 'scale(5)'; r.style.opacity = '0'; });
      setTimeout(() => r.remove(), 500);
    }, true);
  })();`;

function helpers(page, log) {
  let mouse = { x: 960, y: 540 };
  const glide = async (x, y, steps = 28) => {
    await page.mouse.move(x, y, { steps });
    mouse = { x, y };
  };
  const t0 = Date.now();
  page.on("framenavigated", (f) => { if (f === page.mainFrame()) log.push({ t: (Date.now() - t0) / 1000, url: f.url() }); });
  return {
    page,
    log,
    signedIn: false,
    mark(name) { log.push({ t: (Date.now() - t0) / 1000, mark: name }); console.log(`  ${((Date.now() - t0) / 1000).toFixed(1)}s ${name}`); },
    pause: (ms) => page.waitForTimeout(ms),
    async go(path, waitFor) {
      log.push({ at: new Date().toISOString(), goto: path });
      await page.goto(BASE + path);
      if (waitFor) await page.locator(waitFor).first().waitFor({ timeout: 20_000 });
      await page.waitForTimeout(600);
    },
    async point(locator) {
      const el = typeof locator === "string" ? page.locator(locator).first() : locator;
      await el.scrollIntoViewIfNeeded();
      const b = await el.boundingBox();
      if (b) await glide(b.x + b.width / 2, b.y + b.height / 2);
      return el;
    },
    async click(locator, after = 700) {
      const el = await this.point(locator);
      await page.waitForTimeout(250);
      await page.mouse.down();
      await page.mouse.up();
      log.push({ at: new Date().toISOString(), click: String(locator) });
      await page.waitForTimeout(after);
      return el;
    },
    /** Smooth scroll so viewers can read */
    async scroll(dy, ms = 1400) {
      const steps = Math.max(10, Math.round(ms / 40));
      for (let i = 0; i < steps; i++) {
        await page.mouse.wheel(0, dy / steps);
        await page.waitForTimeout(ms / steps);
      }
    },
    async type(locator, text) {
      await this.click(locator, 200);
      await page.keyboard.type(text, { delay: 45 });
    },
    get mouse() { return mouse; },
  };
}

/** Sign in through the API in an unrecorded context; only the session cookie reaches the recording */
async function sessionState(browser) {
  if (!LOGIN) return undefined;
  const i = LOGIN.indexOf(":");
  const ctx = await browser.newContext();
  const res = await ctx.request.post(BASE + "/api/reanimate/auth/login", {
    data: { email: LOGIN.slice(0, i), password: LOGIN.slice(i + 1) },
    headers: { Origin: new URL(BASE).origin },
  });
  if (!res.ok()) throw new Error(`login failed: HTTP ${res.status()}`);
  const state = await ctx.storageState();
  await ctx.close();
  return state;
}
async function login(h) {
  if (!LOGIN || h.signedIn) return;
  const [user, pass] = LOGIN.split(":");
  await h.go("/login", "form");
  await h.type('input[name="email"]', user);
  await h.type('input[name="password"]', pass);
  await h.click('button[type="submit"]', 1500);
}

/** Shot catalog. Each receives helpers; footage is whatever the live instance shows. */
const SHOTS = {
  async landing(h) {
    await h.go("/", "h1");
    await h.pause(1500);
    await h.scroll(700, 2500);
    await h.pause(1200);
  },
  async "replay-a"(h) {
    await h.go("/replay/scenario-a", "h1");
    await h.pause(1200);
    await h.scroll(900, 3000);
    await h.pause(1000);
    await h.scroll(900, 3000);
    await h.pause(1500);
  },
  async "replay-b"(h) {
    await h.go("/replay/scenario-b", "h1");
    await h.pause(1200);
    await h.scroll(900, 3000);
    await h.pause(1500);
  },
  /** Paced to the narration: ~17 s each */
  async "landing-long"(h) {
    await h.go("/", "h1");
    await h.pause(5000);
    await h.scroll(650, 4500);
    await h.pause(2500);
    await h.scroll(700, 4000);
    await h.pause(2000);
  },
  async "replay-b-long"(h) {
    await h.go("/replay/scenario-b", "h1");
    await h.pause(3500);
    await h.scroll(420, 2500);
    await h.pause(3500);
    await h.scroll(900, 4500);
    await h.pause(1500);
    await h.scroll(700, 3000);
    await h.pause(1500);
  },
  async "mission-control"(h) {
    await login(h);
    await h.go("/incidents", "h1");
    await h.pause(1500);
    await h.point('table[aria-label="Incidents"] a');
    await h.pause(800);
  },
  /** The whole scenario A journey on a live instance. Marks let the edit cut waiting time. */
  async "live-flow"(h) {
    const { page } = h;
    const waitText = async (text, ms, reload = false) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (await page.getByText(text).first().isVisible().catch(() => false)) return true;
        if (reload) await page.reload();
        await page.waitForTimeout(3000);
      }
      throw new Error(`timed out waiting for "${text}"`);
    };
    await h.go("/lab", 'ul[aria-label="Readiness checks"]');
    h.mark("lab");
    await h.pause(2500);
    await h.point(page.getByRole("heading", { name: "Client timeout regression" }));
    await h.pause(1500);
    await h.click(page.getByRole("button", { name: "Start this fault" }).first(), 1500);
    h.mark("started");
    await waitText("A real alert fired", 240_000);
    h.mark("alert");
    await h.pause(1500);
    await h.click(page.getByText("A real alert fired"), 2500);
    const incidentUrl = page.url();
    h.mark("incident");
    await waitText("Most likely cause", 150_000);
    await page.waitForTimeout(1500);
    h.mark("diagnosis");
    await h.pause(3500);
    await h.scroll(450, 2500);
    await h.pause(3000);
    h.mark("analysis");
    await h.scroll(650, 3500);
    await h.pause(3000);
    await h.scroll(650, 3500);
    await h.pause(2500);
    h.mark("chip");
    await h.click(page.locator('section[aria-labelledby="analysis-heading"] a[href^="#ev-"]').first(), 3500);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
    await h.pause(1500);
    h.mark("request");
    await h.click(page.getByRole("button", { name: "Request a verified fix" }), 1500);
    await waitText("Open the proposed fix", 90_000);
    await h.pause(1200);
    await h.click(page.getByText("Open the proposed fix"), 2500);
    h.mark("proposal");
    await waitText("Approve exact diff", 90_000);
    await h.pause(2500);
    await h.scroll(500, 2500);
    await h.pause(3500);
    h.mark("approve");
    await h.click(page.getByRole("button", { name: "Approve exact diff" }), 2500);
    await waitText("Open draft PR", 30_000);
    h.mark("pr-click");
    await h.click(page.getByRole("button", { name: "Open draft PR" }), 1500);
    await waitText("Draft PR created", 90_000);
    await page.waitForTimeout(2000);
    h.mark("pr-opened");
    await h.point(page.locator('a[href*="/pull/"]').first());
    await h.pause(3500);
    await h.go("/lab", 'ul[aria-label="Readiness checks"]');
    h.mark("reset");
    await h.click(page.getByRole("button", { name: /Reset: stop traffic/ }), 2000);
    await h.pause(2500);
    await page.goto(incidentUrl);
    await waitText("It's alive", 240_000, true);
    h.mark("alive");
    await h.pause(4000);
  },
  /** After live-flow: the opened PR on the proposal page, then the recovered incident */
  async finish(h) {
    const { page } = h;
    await page.goto(process.env.VIDEO_PROPOSAL_URL);
    await page.getByText("DRAFT PULL REQUEST").first().waitFor({ timeout: 30_000 });
    h.mark("pr");
    await h.pause(1200);
    await h.point(page.locator('a[href*="/pull/"]').first());
    await h.pause(4000);
    await page.goto(process.env.VIDEO_INCIDENT_URL);
    for (let i = 0; i < 60 && !(await page.getByText("It's alive").first().isVisible().catch(() => false)); i++) {
      await page.waitForTimeout(5000);
      await page.reload();
    }
    h.mark("alive");
    await h.pause(1500);
    await h.point(page.getByText("Service alive again").first());
    await h.pause(4000);
  },
  async lab(h) {
    await login(h);
    await h.go("/lab", 'ul[aria-label="Readiness checks"]');
    await h.pause(1800);
    await h.point("text=Start run");
    await h.pause(1000);
  },
};

if (args.includes("--list") || shots.length === 0) {
  console.log("shots:", Object.keys(SHOTS).join(", "));
  process.exit(shots.length === 0 && !args.includes("--list") ? 2 : 0);
}

const browser = await chromium.launch();
const storageState = await sessionState(browser);
for (const name of shots) {
  const shot = SHOTS[name];
  if (!shot) { console.error(`unknown shot ${name}`); continue; }
  const ctx = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    recordVideo: { dir: OUT, size: { width: 1920, height: 1080 } },
    ...(storageState ? { storageState } : {}),
  });
  await ctx.addInitScript(CURSOR);
  const page = await ctx.newPage();
  const log = [];
  const started = Date.now();
  try {
    const h = helpers(page, log);
    h.signedIn = !!storageState;
    await shot(h);
  } catch (err) {
    console.error(`${name}: ${err.message}`);
  }
  const video = page.video();
  await ctx.close();
  const file = join(OUT, `app-${name}.webm`);
  try {
    renameSync(await video.path(), file);
  } catch {
    console.error(`${name}: no footage (is ${BASE} reachable?)`);
    continue;
  }
  writeFileSync(join(OUT, `app-${name}.json`), JSON.stringify({ shot: name, base: BASE, seconds: (Date.now() - started) / 1000, log }, null, 2));
  console.log(`recorded ${file}`);
}
await browser.close();
