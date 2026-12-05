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
  const url = assertPublicHttpUrl(rawUrl);
  let context;
  try {
    const browser = await getBrowser();
    context = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
      javaScriptEnabled: true,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    const response = await page.goto(url.href, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForTimeout(800);
    const html = await page.content();
    const finalUrl = page.url();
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
