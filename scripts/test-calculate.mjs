import { calculate } from "../server/tools/calculate.js";

let failed = 0;
function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : ` ${detail}`}`);
  if (!ok) failed += 1;
}
const val = (expr) => calculate(expr).result;

check("precedence", val("2 + 3 * 4") === 14);
check("parentheses and power", val("(2 + 3) ^ 2") === 25);
check("right-assoc power", val("2 ^ 3 ^ 2") === 512);
check("unary minus", val("-3 + 5") === 2);
check("modulo", val("10 % 4") === 2);
check("functions", val("floor(7.9) + mod(-1, 7)") === 13);
check("pi", Math.abs(val("pi * 2") - 2 * Math.PI) < 1e-12);
check("unix()", val('unix("2026-12-09T21:42:53Z")') === 1796852573);
check("now()", Math.abs(val("now()") - Date.now() / 1000) < 2);

const gpsSeconds = val('unix("2026-12-09T21:42:53Z") - unix("1980-01-06T00:00:00Z") + 18');
check("GPS week", Math.floor(gpsSeconds / 604800) === 2448);
check("GPS week via one expression", val('floor((unix("2026-12-09T21:42:53Z") - 315964800 + 18) / 604800)') === 2448);
check("GPS seconds of week", val('mod(unix("2026-12-09T21:42:53Z") - 315964800 + 18, 604800)') === 337391);

for (const bad of ["", "2 +", "foo(1)", "process", "1; 2", "constructor.constructor('x')()", "(1", "1 / 0", '"abc"', "a".repeat(600)]) {
  check(`rejects ${JSON.stringify(bad.slice(0, 30))}`, calculate(bad).ok === false);
}

process.exit(failed ? 1 : 0);
