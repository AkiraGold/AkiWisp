import { assertPublicHttpUrl, isPrivateIp } from "../server/tools/fetchPage.js";

const cases = [
  ["8.8.8.8", false],
  ["127.0.0.1", true],
  ["10.0.0.1", true],
  ["192.168.1.1", true],
  ["172.16.0.1", true],
  ["169.254.1.1", true],
  ["0.0.0.0", true],
  ["224.0.0.1", true],
  ["::ffff:192.168.1.1", true],
  ["::ffff:c0a8:101", true],
  ["::ffff:cb00:7105", false],
  ["::ffff:0808:0808", false],
  ["::ffff:8.8.8.8", false],
  ["::ffff:127.0.0.1", true],
  ["0:0:0:0:0:ffff:192.168.1.1", true],
  ["0:0:0:0:0:ffff:c0a8:101", true],
  ["0:0:0:0:0:ffff:0808:0808", false],
  ["::ffff::", true],
  ["::ffff:", true],
  ["::::ffff:1.2.3.4", true],
  ["::1", true],
  ["0:0:0:0:0:0:0:1", true],
  ["::", true],
  ["fc00::1", true],
  ["fc00:0:0:0:0:0:0:1", true],
  ["fd12:3456:789a::1", true],
  ["fe80::1", true],
  ["fe80:0:0:0:0:0:0:1", true],
  ["ff02::1", true],
  ["2001:4860:4860::8888", false],
  ["2001:db8::1", false],
  ["::ffff:8.8.8.8%eth0", false],
  ["[::1]", true],
  ["[::ffff:127.0.0.1]", true],
  ["[::ffff:8.8.8.8]", false],
  ["[::1", true],
  ["::1]", true],
  ["64:ff9b::7f00:1", true],
  ["64:ff9b::127.0.0.1", true],
  ["64:ff9b::a9fe:a9fe", true],
  ["64:ff9b::808:808", false],
  ["64:ff9b:1::1", true],
  ["::ffff:0:7f00:1", true],
  ["::ffff:0:808:808", false],
  ["2002:7f00:1::", true],
  ["2002:a9fe:a9fe::1", true],
  ["2002:c0a8:101::1", true],
  ["2002:808:808::1", false],
  ["::7f00:1", true],
  ["::a00:1", true],
  ["::808:808", false],
  ["fec0::1", true],
  ["100::1", true],
  ["2001::1", true],
  ["2001:1::1", true],
  ["2001:200::1", false],
  ["100.63.255.255", false],
  ["100.64.0.0", true],
  ["100.127.255.255", true],
  ["100.128.0.0", false],
  ["172.15.255.255", false],
  ["172.32.0.0", false],
  ["198.18.0.1", true],
  ["168.63.129.15", false],
  ["ff05::1:3", true],
  ["::ffff:127.0.0.1%eth0", true],
  ["[[::1]]", true],
  ["0:0:0:0:0:0:127.0.0.1", true],
  ["64:ff9b:1:ffff::1", true],
  ["2002:ac10:1::", true],
  ["168.63.129.16", true],
  ["100.100.100.200", true],
  ["192.0.0.192", true],
  ["169.254.169.254", true],
  ["192.88.99.1", true],
  ["255.255.255.255", true],
  ["not-an-ip", true],
  ["", true],
];

let failed = 0;
for (const [ip, want] of cases) {
  const got = isPrivateIp(ip);
  if (got !== want) {
    failed += 1;
    console.error(`FAIL ${JSON.stringify(ip)}: got ${got}, want ${want}`);
  }
}

const urlCases = [
  ["http://8.8.8.8/", true],
  ["https://1.1.1.1/", true],
  ["http://[2001:4860:4860::8888]/", true],
  ["http://localhost/", false],
  ["http://localhost./", false],
  ["http://metadata.google.internal./", false],
  ["http://metadata/", false],
  ["http://intranet/", false],
  ["http://nas.lan/", false],
  ["http://2130706433/", false],
  ["http://0x7f.1/", false],
  ["http://0177.0.0.1/", false],
  ["http://127.1/", false],
  ["http://0x7f000001/", false],
  ["http://017700000001/", false],
  ["http://0/", false],
  ["http://127。0。0。1/", false],
  ["http://169.254.169.254./", false],
  ["http://8.8.8.8@127.0.0.1/", false],
  ["http://127.0.0.1\\@8.8.8.8/", false],
  ["http://host.docker.internal./", false],
  ["http://localhost../", false],
  ["http://[::]/", false],
  ["http://[::1]/", false],
  ["http://[::ffff:7f00:1]/", false],
  ["http://[64:ff9b::7f00:1]/", false],
  ["http://[2002:7f00:1::]/", false],
  ["http://169.254.169.254/latest/meta-data/", false],
  ["http://user:pw@8.8.8.8/", false],
  ["ftp://8.8.8.8/", false],
  ["file:///etc/passwd", false],
  ["not a url", false],
];
for (const [url, ok] of urlCases) {
  const got = await assertPublicHttpUrl(url).then(() => true, () => false);
  if (got !== ok) {
    failed += 1;
    console.error(`FAIL url ${JSON.stringify(url)}: allowed=${got}, want ${ok}`);
  }
}

if (failed) {
  console.error(`failed: ${failed}/${cases.length + urlCases.length}`);
  process.exit(1);
}
console.log(`OK ${cases.length + urlCases.length} cases`);
