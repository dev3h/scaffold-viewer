import path from "node:path";
import Engine from "php-parser";

const parser = new Engine({ parser: { suppressErrors: true }, ast: { withPositions: true } });
const short = (s) => String(s).split("\\").pop();
const idOf = (x) => (typeof x === "string" ? x : x?.name);

function walk(node, fn, ctx) {
  if (Array.isArray(node)) return node.forEach((n) => walk(n, fn, ctx));
  if (!node || typeof node !== "object" || !node.kind) return;
  const next = fn(node, ctx) ?? ctx;
  for (const [key, child] of Object.entries(node)) {
    if (key !== "loc" && child && typeof child === "object") walk(child, fn, next);
  }
}

export function analyzePhp(files) {
  const nodes = [];
  const classes = new Map(); // tên class -> { methods, props }
  const calls = [];
  const add = (file, name, line) => {
    const node = { id: file + "#" + name + "#" + line, name, file, line };
    nodes.push(node);
    return node;
  };

  for (const { file, code } of files) {
    if (!file.endsWith(".php") || file.endsWith(".blade.php")) continue;
    let ast;
    try { ast = parser.parseCode(code, file); } catch (err) { console.error(file, err.message); continue; }

    const uses = new Map();
    walk(ast, (n) => {
      if (n.kind !== "usegroup") return;
      for (const u of n.items) uses.set(idOf(u.alias) ?? short(u.name), short(u.name));
    });
    const cls = (name) => (name ? uses.get(short(name)) ?? short(name) : null);
    const typeOf = (t) => (t?.kind === "name" ? cls(t.name) : null);
    let top = null; // node cho code nằm ngoài hàm, vd routes/web.php

    walk(ast, (n, ctx) => {
      if (n.kind === "class" || n.kind === "trait" || n.kind === "interface") {
        const name = idOf(n.name);
        if (!name) return;
        const info = { name, methods: new Map(), props: new Map() };
        classes.set(name, info);
        // thuộc tính khai báo kiểu và constructor property promotion
        walk(n.body, (m) => {
          if (m.kind === "property" && typeOf(m.type)) info.props.set(idOf(m.name), typeOf(m.type));
          if (m.kind === "parameter" && m.flags && typeOf(m.type)) info.props.set(idOf(m.name), typeOf(m.type));
        });
        return { cls: info };
      }
      if (n.kind === "method" || n.kind === "function") {
        const name = idOf(n.name);
        const node = add(file, ctx.cls ? ctx.cls.name + "::" + name : name, n.loc.start.line);
        ctx.cls?.methods.set(name, node);
        const vars = new Map();
        for (const p of n.arguments) if (typeOf(p.type)) vars.set(idOf(p.name), typeOf(p.type));
        return { cls: ctx.cls, owner: node, vars };
      }
      if (n.kind === "assign" && ctx.vars && n.right?.kind === "new" && n.left.kind === "variable") {
        ctx.vars.set(n.left.name, cls(n.right.what.name));
      }
      // route kiểu [ProductController::class, 'index']
      if (n.kind === "array" && n.items.length === 2) {
        const [a, b] = n.items.map((i) => i?.value);
        if (a?.kind === "staticlookup" && idOf(a.offset) === "class" && b?.kind === "string") {
          top ??= ctx.owner ?? add(file, path.posix.basename(file, ".php"), 1);
          calls.push({ owner: ctx.owner ?? top, type: cls(a.what.name), name: b.value });
        }
      }
      if (!ctx.owner) return;
      if (n.kind === "new" && n.what.kind === "name") calls.push({ owner: ctx.owner, type: cls(n.what.name), name: "__construct" });
      if (n.kind !== "call") return;
      const w = n.what;
      const name = idOf(w.offset);
      if (w.kind === "staticlookup") {
        const own = ["self", "static", "parent"].includes(w.what.kind.replace("reference", ""));
        calls.push({ owner: ctx.owner, type: own ? ctx.cls?.name : cls(w.what.name), name });
      } else if (w.kind === "propertylookup" || w.kind === "nullsafepropertylookup") {
        const obj = w.what;
        let type = null;
        if (obj.kind === "variable") type = obj.name === "this" ? ctx.cls?.name : ctx.vars.get(obj.name);
        else if (obj.what?.name === "this") type = ctx.cls?.props.get(idOf(obj.offset));
        calls.push({ owner: ctx.owner, type, name });
      } else if (w.kind === "name") {
        calls.push({ owner: ctx.owner, fn: true, name: short(w.name) });
      }
    }, {});
  }

  const edges = new Map();
  for (const { owner, type, name, fn } of calls) {
    let to = null;
    let sure = true;
    if (fn) to = nodes.find((n) => n.name === name);
    else if (type) to = classes.get(type)?.methods.get(name);
    else {
      // không rõ kiểu: nối nét đứt nếu cả task chỉ có một method trùng tên
      const same = nodes.filter((n) => n.name.endsWith("::" + name));
      if (same.length === 1) [to, sure] = [same[0], false];
    }
    if (to && to !== owner) edges.set(owner.id + ">" + to.id, { from: owner.id, to: to.id, sure });
  }
  return { nodes, edges: [...edges.values()] };
}