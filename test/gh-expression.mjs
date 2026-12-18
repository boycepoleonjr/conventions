// A small evaluator for the part of the GitHub Actions expression language the synced workflows use in a job `if:` or
// `concurrency.group`: literals, property and index access, the `.*` object filter, ! == != && ||, parentheses, contains(),
// startsWith() and fromJSON().
// Semantics follow https://docs.github.com/actions/learn-github-actions/expressions: string comparison, contains() and startsWith()
// ignore case, a missing property is null, && and || return one of their operands, and null, false, 0, NaN and '' are
// falsy. No dependencies, so the tests stay `node --test` only. It was checked against GitHub's own evaluator
// (@actions/expressions) on the attribution scrub fixtures when it was written; it is not a general implementation.

function lex(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    const two = src.slice(i, i + 2);
    if (["==", "!=", "&&", "||", "<=", ">="].includes(two)) { out.push({ t: "op", v: two }); i += 2; continue; }
    if ("()[].,!<>*".includes(c)) { out.push({ t: "op", v: c }); i++; continue; }
    if (c === "'") {
      let s = "";
      i++;
      for (;;) {
        if (i >= src.length) throw new Error("unterminated string");
        if (src[i] === "'" && src[i + 1] === "'") { s += "'"; i += 2; continue; }
        if (src[i] === "'") { i++; break; }
        s += src[i++];
      }
      out.push({ t: "str", v: s });
      continue;
    }
    const num = src.slice(i).match(/^-?\d+(?:\.\d+)?/);
    if (num) { out.push({ t: "num", v: Number(num[0]) }); i += num[0].length; continue; }
    const id = src.slice(i).match(/^[A-Za-z_][A-Za-z0-9_-]*/);
    if (id) { out.push({ t: "id", v: id[0] }); i += id[0].length; continue; }
    throw new Error(`unexpected ${JSON.stringify(c)} at ${i}`);
  }
  return out;
}

function parse(src) {
  const toks = lex(src);
  let p = 0;
  const peek = (v) => toks[p] && toks[p].t === "op" && toks[p].v === v;
  const eat = (v) => { if (!peek(v)) throw new Error(`expected ${v} at token ${p}`); p++; };
  const or = () => { let l = and(); while (peek("||")) { p++; l = { k: "or", l, r: and() }; } return l; };
  const and = () => { let l = eq(); while (peek("&&")) { p++; l = { k: "and", l, r: eq() }; } return l; };
  const eq = () => { let l = not(); while (peek("==") || peek("!=")) { const op = toks[p++].v; l = { k: op, l, r: not() }; } return l; };
  const not = () => (peek("!") ? (p++, { k: "not", e: not() }) : postfix());
  const postfix = () => {
    let e = primary();
    for (;;) {
      if (peek(".") && toks[p + 1] && toks[p + 1].t === "op" && toks[p + 1].v === "*") { p += 2; e = { k: "star", e }; }
      else if (peek(".")) { p++; const t = toks[p++]; if (!t || t.t !== "id") throw new Error("expected a property name"); e = { k: "get", e, key: { k: "lit", v: t.v } }; }
      else if (peek("[")) { p++; const key = or(); eat("]"); e = { k: "get", e, key }; }
      else return e;
    }
  };
  const primary = () => {
    const t = toks[p++];
    if (!t) throw new Error("unexpected end");
    if (t.t === "op" && t.v === "(") { const e = or(); eat(")"); return e; }
    if (t.t === "str" || t.t === "num") return { k: "lit", v: t.v };
    if (t.t === "id") {
      if (t.v === "true" || t.v === "false") return { k: "lit", v: t.v === "true" };
      if (t.v === "null") return { k: "lit", v: null };
      if (peek("(")) {
        p++;
        const args = [];
        if (!peek(")")) { args.push(or()); while (peek(",")) { p++; args.push(or()); } }
        eat(")");
        return { k: "call", name: t.v.toLowerCase(), args };
      }
      return { k: "ctx", name: t.v };
    }
    throw new Error(`unexpected token ${JSON.stringify(t.v)}`);
  };
  const ast = or();
  if (p !== toks.length) throw new Error(`trailing tokens at ${p}`);
  return ast;
}

const str = (v) => (v === null || v === undefined ? "" : typeof v === "object" ? (Array.isArray(v) ? "Array" : "Object") : String(v));
const num = (v) => (v === null || v === undefined ? 0 : typeof v === "boolean" ? Number(v) : typeof v === "number" ? v : typeof v === "string" ? (v.trim() === "" ? 0 : Number(v)) : NaN);
export const truthy = (v) => !(v === null || v === undefined || v === false || v === "" || (typeof v === "number" && (v === 0 || Number.isNaN(v))));
function looseEq(a, b) {
  a = a === undefined ? null : a;
  b = b === undefined ? null : b;
  if (typeof a === "object" && a !== null) return a === b;
  if (typeof b === "object" && b !== null) return false;
  if (typeof a === typeof b || a === null || b === null) {
    if (a === null && b === null) return true;
    if (typeof a === "string" && typeof b === "string") return a.toUpperCase() === b.toUpperCase();
    if (typeof a === typeof b) return a === b;
  }
  return num(a) === num(b);
}
// The `.*` filter makes an array of every element (array) or value (object); a property access on that array then maps over
// it, as in `labels.*.name`. Plain arrays index as usual.
const FILTERED = Symbol("filtered");
const filtered = (items) => Object.assign(items, { [FILTERED]: true });
function get(obj, key) {
  if (Array.isArray(obj) && obj[FILTERED]) return filtered(obj.map((x) => get(x, key)));
  if (obj === null || typeof obj !== "object") return null;
  if (Array.isArray(obj)) return typeof key === "number" && key in obj ? obj[key] : null;
  const k = Object.keys(obj).find((x) => x.toLowerCase() === str(key).toLowerCase());
  return k === undefined || obj[k] === undefined ? null : obj[k];
}

function run(n, ctx) {
  switch (n.k) {
    case "lit": return n.v;
    case "ctx": return get(ctx, n.name);
    case "get": return get(run(n.e, ctx), run(n.key, ctx));
    case "star": { const v = run(n.e, ctx); return filtered(Array.isArray(v) ? [...v] : v && typeof v === "object" ? Object.values(v) : []); }
    case "not": return !truthy(run(n.e, ctx));
    case "==": return looseEq(run(n.l, ctx), run(n.r, ctx));
    case "!=": return !looseEq(run(n.l, ctx), run(n.r, ctx));
    case "and": { const l = run(n.l, ctx); return truthy(l) ? run(n.r, ctx) : l; }
    case "or": { const l = run(n.l, ctx); return truthy(l) ? l : run(n.r, ctx); }
    case "call": {
      const a = n.args.map((x) => run(x, ctx));
      if (n.name === "contains") {
        if (Array.isArray(a[0])) return a[0].some((x) => looseEq(x, a[1]));
        return str(a[0]).toLowerCase().includes(str(a[1]).toLowerCase());
      }
      if (n.name === "startswith") return str(a[0]).toLowerCase().startsWith(str(a[1]).toLowerCase());
      if (n.name === "fromjson") return JSON.parse(str(a[0]));
      if (n.name === "format") return str(a[0]).replace(/\{(\d+)\}/g, (m, i) => str(a[1 + Number(i)]));
      throw new Error(`function ${n.name} is not supported here`);
    }
  }
  throw new Error(`node ${n.k}`);
}

// Evaluates `expr` with `ctx` as the contexts ({ github: {...} }) and returns the raw value.
export function evaluate(expr, ctx) {
  return run(parse(expr), ctx);
}

// Renders a string with `${{ expr }}` parts, as GitHub does for a value such as `concurrency.group`.
export function interpolate(text, ctx) {
  return text.replace(/\$\{\{([\s\S]*?)\}\}/g, (m, e) => str(evaluate(e, ctx)));
}

// The value of a folded (`>-`) or plain `if:` at a given indentation, as one expression string.
export function foldedValue(yamlText, key, indent) {
  const pad = " ".repeat(indent);
  const block = yamlText.match(new RegExp(`\\n${pad}${key}: >-\\n((?:${pad}  .*\\n)+)`));
  if (block) return block[1].split("\n").filter(Boolean).map((l) => l.trim()).join(" ");
  const plain = yamlText.match(new RegExp(`\\n${pad}${key}: (.+)\\n`));
  return plain ? plain[1].trim() : null;
}
