import path from "node:path";
import ts from "typescript";
import { parse } from "@vue/compiler-sfc";
import { analyzePhp } from "./php.mjs";

const EXT = ["", ".ts", ".tsx", ".js", ".jsx", ".vue", "/index.ts", "/index.js"];

export function analyze(files) {
  const nodes = [];
  const infos = [];
  const names = new Set(files.map((f) => f.file));

  for (const { file, code } of files) {
    if (!/\.(m?[jt]sx?|vue)$/.test(file)) continue;
    const info = { file, fns: new Map(), imports: new Map(), calls: [], def: null };
    let source = code;
    let template = "";
    const add = (name, line) => {
      const node = { id: file + "#" + name + "#" + line, name, file, line };
      nodes.push(node);
      info.fns.set(name, node);
      return node;
    };
    let root = null;
    if (file.endsWith(".vue")) {
      const d = parse(code).descriptor;
      // giữ nguyên số dòng của file .vue
      source = "";
      for (const b of [d.script, d.scriptSetup].filter(Boolean).sort((a, b) => a.loc.start.line - b.loc.start.line)) {
        source += "\n".repeat(Math.max(0, b.loc.start.line - source.split("\n").length)) + b.content;
      }
      template = d.template?.content ?? "";
      root = info.def = add(path.posix.basename(file, ".vue"), 1);
    }
    const kind = /\.[jt]sx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);

    const visit = (n, owner) => {
      if (ts.isImportDeclaration(n)) {
        const spec = n.moduleSpecifier.text;
        const local = spec.startsWith(".") || spec.startsWith("@/");
        const base = spec.startsWith("@/") ? "src/" + spec.slice(2) : path.posix.join(path.posix.dirname(file), spec);
        const target = local ? EXT.map((e) => base + e).find((p) => names.has(p)) : null;
        const c = n.importClause;
        if (c?.name) info.imports.set(c.name.text, { target, name: "default" });
        if (c?.namedBindings && ts.isNamedImports(c.namedBindings)) {
          for (const el of c.namedBindings.elements) {
            info.imports.set(el.name.text, { target, name: (el.propertyName ?? el.name).text });
          }
        }
        return;
      }
      let fn = null;
      if ((ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) && n.name) fn = n.name.getText(sf);
      else if (ts.isVariableDeclaration(n) && n.initializer && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))) fn = n.name.getText(sf);
      if (fn) {
        owner = add(fn, sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1);
        if (ts.getCombinedModifierFlags(n) & ts.ModifierFlags.Default) info.def = owner;
      }
      if (owner) {
        if (ts.isCallExpression(n)) {
          const e = n.expression;
          if (ts.isIdentifier(e)) info.calls.push({ owner, name: e.text });
          else if (ts.isPropertyAccessExpression(e)) {
            info.calls.push({ owner, name: e.name.text, member: e.expression.kind !== ts.SyntaxKind.ThisKeyword });
          }
        } else if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && /^[A-Z]/.test(n.tagName.getText(sf))) {
          info.calls.push({ owner, name: n.tagName.getText(sf) });
        }
      }
      ts.forEachChild(n, (child) => visit(child, owner));
    };
    visit(sf, root);

    if (root) {
      for (const name of new Set([...info.fns.keys(), ...info.imports.keys()])) {
        const kebab = name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
        const used = new RegExp("(?<![.\\w-])" + name + "(?![\\w-])").test(template) || (/^[A-Z]/.test(name) && template.includes("<" + kebab));
        if (used) info.calls.push({ owner: root, name });
      }
    }
    infos.push(info);
  }

  const byFile = new Map(infos.map((i) => [i.file, i]));
  const edges = new Map();
  for (const info of infos) {
    for (const { owner, name, member } of info.calls) {
      let to = null;
      let sure = true;
      const imp = info.imports.get(name);
      if (!member && info.fns.has(name)) to = info.fns.get(name);
      else if (!member && imp) {
        const t = byFile.get(imp.target);
        to = imp.name === "default" ? t?.def : t?.fns.get(imp.name);
      } else {
        // chỉ đoán theo tên: nối khi cả task có đúng một hàm trùng tên
        const same = nodes.filter((n) => n.name === name);
        if (same.length === 1) [to, sure] = [same[0], false];
      }
      if (to && to !== owner) edges.set(owner.id + ">" + to.id, { from: owner.id, to: to.id, sure });
    }
  }
  const php = analyzePhp(files);
  return { nodes: [...nodes, ...php.nodes], edges: [...edges.values(), ...php.edges] };
}