#!/usr/bin/env node
// Node 22, Chrome DevTools Protocol. Each measured visit gets a fresh document and its own profile.
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";

const { positionals: urls, values } = parseArgs({ allowPositionals: true, options: {
  runs: { type: "string", default: "5" }, cache: { type: "string", default: "both" },
  until: { type: "string", default: "2dround:navigation-to-login" }, timeout: { type: "string", default: "60" },
  gpu: { type: "string", default: process.platform === "darwin" ? "metal" : "swiftshader" },
  latency: { type: "string", default: "0" }, kbps: { type: "string", default: "0" }, cpu: { type: "string", default: "1" },
  help: { type: "boolean" },
} });
const usage = "node tools/h5-startup.mjs URL_A URL_B [--runs 5] [--cache both|cold|warm] [--until 2dround:navigation-to-login] [--timeout 60]\n" +
  "  [--gpu metal|swiftshader] [--latency MS] [--kbps KBIT_PER_SECOND] [--cpu SLOWDOWN]\n" +
  "  Bandwidth is symmetric (0 = unlimited), latency defaults to 0 ms and CPU slowdown to 1.";
const runs = Number(values.runs), timeout = Number(values.timeout) * 1000;
const latency = Number(values.latency), kbps = Number(values.kbps), cpu = Number(values.cpu);
if (values.help) { console.log(usage); process.exit(0); }
if (urls.length !== 2 || !urls.every(url => /^https?:$/.test(new URL(url).protocol)) ||
    !Number.isSafeInteger(runs) || runs < 1 || !Number.isFinite(timeout) || timeout <= 0 ||
    !["metal", "swiftshader"].includes(values.gpu) || !Number.isFinite(latency) || latency < 0 ||
    !Number.isFinite(kbps * 125) || kbps < 0 || !Number.isFinite(cpu) || cpu < 1 ||
    !values.until.startsWith("2dround:") || !["both", "warm", "cold"].includes(values.cache)) {
  throw new Error(usage);
}
const chrome = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const profileRoot = join(import.meta.dirname, "..", "tmp");
await mkdir(profileRoot, { recursive: true });

// Chrome's private CDP pipe uses NUL-terminated JSON messages. No shared debugging port.
function connect(child) {
  const [, , , input, output] = child.stdio;
  let id = 0, buffer = "", closed;
  const pending = new Map();
  const close = error => {
    closed = error;
    for (const job of pending.values()) job.reject(error);
    pending.clear();
  };
  child.once("error", close);
  input.on("error", close);
  output.on("error", close);
  output.once("end", () => close(new Error("Chrome closed the debugging pipe")));
  output.setEncoding("utf8").on("data", chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf("\0")) >= 0) {
      const msg = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      const job = pending.get(msg.id);
      if (!job) continue;
      pending.delete(msg.id);
      if (msg.error) job.reject(new Error(msg.error.message));
      else job.resolve(msg.result);
    }
  });
  return (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    if (closed) return reject(closed);
    const key = ++id;
    const timer = setTimeout(() => { pending.delete(key); reject(new Error(method + " timed out")); }, timeout);
    pending.set(key, { resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); } });
    input.write(JSON.stringify({ id: key, method, params, sessionId }) + "\0");
  });
}

function readTimeline(until) {
  const p = performance;
  const end = p.getEntriesByName(until, "measure")[0];
  if (!end) return null;
  const stop = end.startTime + end.duration;
  const timing = e => ({ name: e.name, initiator: e.initiatorType, start: e.startTime, ms: e.duration,
    fetchStart: e.fetchStart, requestStart: e.requestStart, responseStart: e.responseStart, responseEnd: e.responseEnd,
    transfer: e.transferSize, encoded: e.encodedBodySize, decoded: e.decodedBodySize });
  return {
    measures: p.getEntriesByType("measure").filter(e => e.name.startsWith("2dround:"))
      .map(e => ({ name: e.name, start: e.startTime, ms: e.duration })),
    navigation: p.getEntriesByType("navigation").map(timing),
    resources: p.getEntriesByType("resource").filter(e => e.responseEnd <= stop).map(timing),
  };
}

async function visit(call, url, cold) {
  const { targetId } = await call("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
  const page = (method, params) => call(method, params, sessionId);
  try {
    await page("Page.enable");
    await page("Network.enable");
    await page("Network.setBypassServiceWorker", { bypass: true });
    await page("Network.setCacheDisabled", { cacheDisabled: cold });
    if (latency || kbps) {
      const bytesPerSecond = kbps ? kbps * 125 : -1;
      await page("Network.emulateNetworkConditionsByRule", { offline: false,
        matchedNetworkConditions: [{ urlPattern: "", latency, downloadThroughput: bytesPerSecond, uploadThroughput: bytesPerSecond }] });
    }
    if (cpu !== 1) await page("Emulation.setCPUThrottlingRate", { rate: cpu });
    await page("Emulation.setDeviceMetricsOverride", { width: 720, height: 1280, deviceScaleFactor: 1, mobile: false });
    await page("Page.addScriptToEvaluateOnNewDocument", { source: "performance.setResourceTimingBufferSize(20000)" });
    await page("Page.bringToFront");
    const nav = await page("Page.navigate", { url });
    if (nav.errorText) throw new Error(nav.errorText);
    const deadline = Date.now() + timeout;
    const expression = '(' + readTimeline.toString() + ')(' + JSON.stringify(values.until) + ')';
    do {
      const { result, exceptionDetails } = await page("Runtime.evaluate", { expression, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      if (result.value) return result.value;
      await delay(150);
    } while (Date.now() < deadline);
    throw new Error("Timed out waiting for " + values.until);
  } finally { await call("Target.closeTarget", { targetId }); }
}

async function sample(url, cache) {
  const profile = await mkdtemp(join(profileRoot, "h5-startup-"));
  const gpuFlags = values.gpu === "metal"
    ? ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"]
    : ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"];
  const child = spawn(chrome, ["--headless=new", "--remote-debugging-pipe", "--user-data-dir=" + profile,
    ...gpuFlags, "--ignore-gpu-blocklist",
    "--disable-extensions", "--no-first-run", "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const finished = new Promise(resolve => child.once("close", resolve));
  const call = connect(child);
  try {
    if (cache === "warm") await visit(call, url, false);
    const timeline = await visit(call, url, cache === "cold");
    const info = await call("SystemInfo.getInfo").catch(() => null);
    return { timeline, gpuRenderer: info?.gpu?.auxAttributes?.glRenderer ?? null };
  } finally {
    if (child.pid && child.exitCode === null && child.signalCode === null) child.kill();
    await finished;
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}

function distribution(numbers) {
  const sorted = numbers.slice().sort((a, b) => a - b), mid = Math.floor(sorted.length / 2);
  return { n: sorted.length, median: (sorted[mid] + sorted[Math.floor((sorted.length - 1) / 2)]) / 2, max: sorted.at(-1) };
}

function summarize(samples) {
  const metrics = new Map(), resources = new Map();
  const add = (map, name, value) => {
    if (!map.has(name)) map.set(name, []);
    map.get(name).push(value);
  };
  for (const { timeline } of samples) {
    if (!timeline) continue;
    for (const m of timeline.measures) add(metrics, m.name, m.ms);
    add(metrics, "resourceCount", timeline.resources.length);
    add(metrics, "resourceTransferBytes", timeline.resources.reduce((n, r) => n + r.transfer, 0));
    add(metrics, "slowestResourceMs", timeline.resources.reduce((ms, r) => Math.max(ms, r.ms), 0));
    const perVisit = new Map();
    for (const r of timeline.resources) perVisit.set(r.name, Math.max(perVisit.get(r.name) ?? 0, r.ms));
    for (const [url, ms] of perVisit) add(resources, url, ms);
  }
  const stats = map => Object.fromEntries(Array.from(map, ([name, list]) => [name, distribution(list)]));
  return { ...stats(metrics), resourceMsByURL: stats(resources) };
}

const samples = [], summary = {};
for (const cache of values.cache === "both" ? ["cold", "warm"] : [values.cache]) {
  summary[cache] = {};
  for (let pair = 1; pair <= runs; pair++) {
    for (const index of pair % 2 ? [0, 1] : [1, 0]) {
      const variant = ["A", "B"][index], row = { pair, cache, variant };
      samples.push(row);
      try {
        Object.assign(row, await sample(urls[index], cache));
        console.error(cache, pair, variant, row.timeline.measures.find(m => m.name === values.until).ms, "ms");
      } catch (e) {
        row.error = e.message;
        console.error(cache, pair, variant, row.error);
        process.exitCode = 1;
      }
    }
  }
  for (const variant of ["A", "B"]) {
    summary[cache][variant] = summarize(samples.filter(s => s.cache === cache && s.variant === variant));
    console.error(cache, variant, values.until, summary[cache][variant][values.until] ?? "no completed samples");
  }
}
const conditions = { gpu: values.gpu, latencyMs: latency, kbps, cpuSlowdown: cpu };
console.log(JSON.stringify({ urls, runs, until: values.until, timeoutSeconds: timeout / 1000, conditions, summary, samples }, null, 2));
