#!/usr/bin/env bun
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bridgeDir = path.join(root, "bridge");
const distDir = path.join(bridgeDir, "dist");
const appName = "AkiWisp Bridge.app";
const zipName = "AkiWisp-Bridge.zip";
const developerDir =
  process.env.DEVELOPER_DIR ||
  "/Applications/Xcode.app/Contents/Developer";

function fail(message) {
  console.error(message);
  process.exit(1);
}

function run(cmd, args, opts = {}) {
  const result = spawnSync(cmd, args, {
    cwd: opts.cwd || bridgeDir,
    env: { ...process.env, DEVELOPER_DIR: developerDir },
    stdio: "inherit",
    encoding: "utf8",
  });
  if (result.status !== 0) {
    fail(`${cmd} ${args.join(" ")} failed (${result.status})`);
  }
}

const version = readFileSync(path.join(bridgeDir, "VERSION"), "utf8")
  .trim()
  .replace(/^v/i, "");
if (!/^\d+\.\d+\.\d+/.test(version)) {
  fail(`Invalid bridge/VERSION: ${version}`);
}

writeFileSync(
  path.join(bridgeDir, "Sources/AkiWispBridge/BridgeVersion.swift"),
  `enum BridgeVersion {\n  static let current = "${version}"\n}\n`
);

console.log(`Packaging AkiWisp Bridge ${version}`);
run("swift", ["build", "-c", "release"]);

const binary = path.join(bridgeDir, ".build/release/akiwisp-bridge");
try {
  chmodSync(binary, 0o755);
} catch {
  fail(`Missing release binary at ${binary}`);
}

rmSync(distDir, { recursive: true, force: true });
const appRoot = path.join(distDir, appName);
const macOsDir = path.join(appRoot, "Contents/MacOS");
const contentsDir = path.join(appRoot, "Contents");
mkdirSync(macOsDir, { recursive: true });

copyFileSync(binary, path.join(macOsDir, "akiwisp-bridge"));
chmodSync(path.join(macOsDir, "akiwisp-bridge"), 0o755);

const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>en</string>
  <key>CFBundleExecutable</key>
  <string>akiwisp-bridge</string>
  <key>CFBundleIdentifier</key>
  <string>com.akiwisp.bridge</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>AkiWisp Bridge</string>
  <key>CFBundleDisplayName</key>
  <string>AkiWisp Bridge</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${version}</string>
  <key>CFBundleVersion</key>
  <string>${version}</string>
  <key>LSMinimumSystemVersion</key>
  <string>26.0</string>
  <key>LSUIElement</key>
  <true/>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`;
writeFileSync(path.join(contentsDir, "Info.plist"), plist);

const zipPath = path.join(distDir, zipName);
rmSync(zipPath, { force: true });
run("ditto", ["-c", "-k", "--sequesterRsrc", "--keepParent", appName, zipName], {
  cwd: distDir,
});

const meta = {
  version,
  builtAt: new Date().toISOString(),
  app: appName,
  zip: zipName,
};
writeFileSync(
  path.join(distDir, "version.json"),
  `${JSON.stringify(meta, null, 2)}\n`
);

console.log(`Wrote ${path.relative(root, appRoot)}`);
console.log(`Wrote ${path.relative(root, zipPath)}`);
console.log(`Wrote ${path.relative(root, path.join(distDir, "version.json"))}`);
