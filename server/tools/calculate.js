const MAX_EXPRESSION = 500;

const CONSTANTS = { pi: Math.PI, e: Math.E };

const FUNCTIONS = {
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  trunc: Math.trunc,
  abs: Math.abs,
  sqrt: Math.sqrt,
  exp: Math.exp,
  ln: Math.log,
  log10: Math.log10,
  log2: Math.log2,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  min: Math.min,
  max: Math.max,
  pow: Math.pow,
  mod: (a, b) => ((a % b) + b) % b,
  now: () => Date.now() / 1000,
  unix: (text) => {
    const ms = Date.parse(text);
    if (!Number.isFinite(ms)) throw new Error(`unix(): cannot parse "${text}"`);
    return ms / 1000;
  },
};

function tokenize(source) {
  const tokens = [];
  const re = /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)|([A-Za-z_][A-Za-z0-9_]*)|"([^"]*)"|(\*\*|[-+*/%^(),]))/giy;
  let last = 0;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    last = re.lastIndex;
    if (m[1] !== undefined) tokens.push({ type: "num", value: Number(m[1]) });
    else if (m[2] !== undefined) tokens.push({ type: "id", value: m[2].toLowerCase() });
    else if (m[3] !== undefined) tokens.push({ type: "str", value: m[3] });
    else tokens.push({ type: "op", value: m[4] === "**" ? "^" : m[4] });
  }
  if (source.slice(last).trim()) {
    throw new Error(`Unexpected character near "${source.slice(last).trim().slice(0, 12)}"`);
  }
  return tokens;
}

/** Recursive-descent evaluator: numbers, + - * / % ^, parentheses, and a fixed function table. No JS eval. */
function evaluate(source) {
  const tokens = tokenize(source);
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (value) => peek()?.type === "op" && peek().value === value;
  const expect = (value) => {
    if (!isOp(value)) throw new Error(`Expected "${value}"`);
    pos += 1;
  };

  function expression() {
    let left = term();
    while (isOp("+") || isOp("-")) {
      const op = tokens[pos++].value;
      const right = term();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }

  function term() {
    let left = unary();
    while (isOp("*") || isOp("/") || isOp("%")) {
      const op = tokens[pos++].value;
      const right = unary();
      if (op === "*") left *= right;
      else if (op === "/") left /= right;
      else left %= right;
    }
    return left;
  }

  function unary() {
    if (isOp("-")) {
      pos += 1;
      return -unary();
    }
    if (isOp("+")) {
      pos += 1;
      return unary();
    }
    return power();
  }

  function power() {
    const base = primary();
    if (isOp("^")) {
      pos += 1;
      return base ** unary();
    }
    return base;
  }

  function primary() {
    const token = tokens[pos++];
    if (!token) throw new Error("Unexpected end of expression");
    if (token.type === "num") return token.value;
    if (token.type === "str") return token.value;
    if (token.type === "op" && token.value === "(") {
      const value = expression();
      expect(")");
      return value;
    }
    if (token.type === "id") {
      if (isOp("(")) {
        const fn = FUNCTIONS[token.value];
        if (!fn) throw new Error(`Unknown function ${token.value}()`);
        pos += 1;
        const args = [];
        if (!isOp(")")) {
          args.push(expression());
          while (isOp(",")) {
            pos += 1;
            args.push(expression());
          }
        }
        expect(")");
        return fn(...args);
      }
      if (token.value in CONSTANTS) return CONSTANTS[token.value];
      throw new Error(`Unknown name ${token.value}`);
    }
    throw new Error(`Unexpected "${token.value}"`);
  }

  const value = expression();
  if (pos < tokens.length) throw new Error(`Unexpected "${tokens[pos].value}"`);
  return value;
}

export function calculate(expression) {
  const source = String(expression ?? "").trim();
  if (!source) return { ok: false, error: "expression required" };
  if (source.length > MAX_EXPRESSION) return { ok: false, error: "expression too long" };
  try {
    const result = evaluate(source);
    if (typeof result !== "number" || !Number.isFinite(result)) {
      return { ok: false, expression: source, error: "result is not a finite number" };
    }
    return { ok: true, expression: source, result };
  } catch (error) {
    return { ok: false, expression: source, error: String(error?.message || error) };
  }
}
