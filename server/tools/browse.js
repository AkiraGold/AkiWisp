import { chromium } from "playwright";
import { assertPublicHttpUrl, extractReadable, MAX_TEXT } from "./fetchPage.js";

let browserPromise = null;

async function getBrowser() {
  if (!browserPromise) {
    browserPromise = chromium.launch({
      headless: true,
      args: ["--disable-dev-shm-usage"],
    });
  }
  return browserPromise;
}

export async function browsePage(rawUrl) {
  let url;
  try {
    url = await assertPublicHttpUrl(rawUrl);
  } catch (error) {
    return {
      ok: false,
      url: String(rawUrl || ""),
      engine: "playwright",
      error: String(error?.message || error),
    };
  }

  let context;
  try {
    const browser = await getBrowser();
    context = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
      javaScriptEnabled: true,
      serviceWorkers: "block",
      acceptDownloads: false,
    });
    await context.route("**/*", async (route) => {
      try {
        await assertPublicHttpUrl(route.request().url());
        await route.continue();
      } catch {
        await route.abort("blockedbyclient");
      }
    });
    // WebSockets skip route(); refuse them.
    await context.routeWebSocket(/.*/, (ws) => ws.close());
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);

    const response = await page.goto(url.href, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForTimeout(800);

    const finalUrl = page.url();
    await assertPublicHttpUrl(finalUrl);

    const html = await page.content();
    const extracted = extractReadable(html, finalUrl);
    return {
      ok: true,
      url: finalUrl,
      status: response?.status() ?? null,
      engine: "playwright",
      ...extracted,
      text: extracted.text.slice(0, MAX_TEXT),
    };
  } catch (error) {
    return {
      ok: false,
      url: url.href,
      engine: "playwright",
      error: String(error?.message || error),
    };
  } finally {
    await context?.close().catch(() => {});
  }
}
