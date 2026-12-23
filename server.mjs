#!/usr/bin/env node
import http from "node:http";
import { watch } from "node:fs";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { analyze } from "./graph.mjs";

const PORT = 4777;
const ROOT = path.join(os.homedir(), ".scaffold");
const CHANGES = path.join(os.homedir(), ".scaffold-changes");
const clients = new Set();

async function saveChange(change) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(change.task)) throw new Error("task chỉ gồm a-z, 0-9 và dấu -");
  const dir = path.join(CHANGES, change.task);
  await fs.mkdir(dir, { recursive: true });
  // mỗi gợi ý một file, để các lời gọi song song không ghi đè nhau
  await fs.writeFile(path.join(dir, Date.now() + "-" + Math.random().toString(36).slice(2, 8) + ".json"), JSON.stringify(change));
  for (const res of clients) res.write(`data: ${JSON.stringify({ task: change.task })}\n\n`);
}

async function listChanges() {
  const out = [];
  for (const task of await fs.readdir(CHANGES).catch(() => [])) {
    for (const f of (await fs.readdir(path.join(CHANGES, task))).sort()) {
      try {
        out.push({ ...JSON.parse(await fs.readFile(path.join(CHANGES, task, f), "utf8")), id: f });
      } catch (err) { console.error(f, err.message); }
    }
  }
  return out;
}

async function save(task, file, content) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(task)) throw new Error("task chỉ gồm a-z, 0-9 và dấu -");
  const base = path.join(ROOT, task);
  const target = path.resolve(base, file);
  if (!target.startsWith(base + path.sep)) throw new Error("path phải là đường dẫn tương đối trong task");
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, "utf8");
  for (const res of clients) res.write(`data: ${JSON.stringify({ task, file })}\n\n`);
}

async function list() {
  const out = [];
  const entries = await fs.readdir(ROOT, { recursive: true, withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    if (!e.isFile()) continue;
    const rel = path.relative(ROOT, path.join(e.parentPath, e.name)).split(path.sep);
    if (rel.length > 1) out.push({ task: rel[0], file: rel.slice(1).join("/") });
  }
  return out.sort((a, b) => (a.task + a.file).localeCompare(b.task + b.file));
}

function createMcp() {
  const mcp = new McpServer({ name: "scaffold", version: "0.1.0" });
  mcp.registerTool(
    "propose_file",
    {
      description: "Gợi ý một file code để người dùng tham khảo. KHÔNG ghi vào dự án. Gọi một lần cho mỗi file.",
      inputSchema: {
        task: z.string().describe("tên task ngắn, vd: search-debounce"),
        path: z.string().describe("đường dẫn tương đối, vd: src/api/search.ts"),
        content: z.string().describe("nội dung đầy đủ của file"),
      },
    },
    async ({ task, path: file, content }) => {
      await save(task, file, content);
      return { content: [{ type: "text", text: `Đã lưu file ảo. Xem tại http://127.0.0.1:${PORT}` }] };
    },
  );
  mcp.registerTool(
    "propose_change",
    {
      description: "Gợi ý sửa một file ĐÃ CÓ trong dự án. Không sửa file thật. Đọc file trước, mỗi chỗ sửa gọi một lần.",
      inputSchema: {
        task: z.string().describe("tên task, giống propose_file"),
        path: z.string().describe("đường dẫn file trong dự án"),
        old_code: z.string().describe("đoạn code hiện tại, chép nguyên văn kèm vài dòng xung quanh"),
        new_code: z.string().describe("đoạn code sau khi sửa"),
        explanation: z.string().describe("vì sao sửa, viết bằng tiếng Việt"),
      },
    },
    async (change) => {
      await saveChange(change);
      return { content: [{ type: "text", text: `Đã lưu gợi ý sửa. Xem tại http://127.0.0.1:${PORT}` }] };
    },
  );
  return mcp;
}

const DIST = fileURLToPath(new URL("./web/dist/", import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css" };

const server = http.createServer(async (req, res) => {
  try {
    // chỉ nhận request gọi đúng địa chỉ local (chống DNS rebinding)
    if (![`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(req.headers.host)) return res.writeHead(403).end();
    const url = new URL(req.url, "http://127.0.0.1");

    if (url.pathname === "/mcp") {
      if (req.method !== "POST") return res.writeHead(405).end();
      const mcp = createMcp();
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on("close", () => { transport.close(); mcp.close(); });
      await mcp.connect(transport);
      return await transport.handleRequest(req, res);
    }
    if (url.pathname === "/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
      res.write(": ok\n\n");
      clients.add(res);
      return req.on("close", () => clients.delete(res));
    }
    if (url.pathname === "/files") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(await list()));
    }
    if (url.pathname === "/task" && req.method === "DELETE") {
      const task = url.searchParams.get("name") ?? "";
      if (!/^[a-z0-9][a-z0-9-]*$/.test(task)) return res.writeHead(400).end();
      for (const root of [ROOT, CHANGES]) await fs.rm(path.join(root, task), { recursive: true, force: true });
      for (const client of clients) client.write(`data: ${JSON.stringify({ task })}\n\n`);
      return res.writeHead(204).end();
    }
    if (url.pathname === "/changes") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(await listChanges()));
    }
    if (url.pathname === "/graph") {
      const task = url.searchParams.get("task");
      const files = (await list()).filter((f) => f.task === task);
      for (const f of files) f.code = await fs.readFile(path.join(ROOT, f.task, f.file), "utf8");
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(analyze(files)));
    }
    if (url.pathname === "/file") {
      const target = path.resolve(ROOT, url.searchParams.get("task") ?? "", url.searchParams.get("path") ?? "");
      if (!target.startsWith(ROOT + path.sep)) return res.writeHead(400).end();
      const text = await fs.readFile(target, "utf8");
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end(text);
    }
    // giao diện Vue đã build
    const asset = path.join(DIST, url.pathname === "/" ? "index.html" : url.pathname);
    const body = asset.startsWith(DIST) ? await fs.readFile(asset).catch(() => null) : null;
    if (!body) return res.writeHead(404).end("Không tìm thấy. Đã chạy npm run build trong web/ chưa?");
    res.writeHead(200, { "Content-Type": TYPES[path.extname(asset)] ?? "application/octet-stream" });
    res.end(body);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});

// --stdio: CLI agent tự khởi động tiến trình này. Stdout dành riêng cho MCP, log đi qua stderr.
const stdio = process.argv.includes("--stdio");

server.on("error", (err) => {
  if (err.code !== "EADDRINUSE" || !stdio) {
    console.error(err.message);
    process.exit(1);
  }
  // tiến trình khác đang phục vụ trang xem; thử lại để thay thế khi nó tắt
  setTimeout(() => server.listen(PORT, "127.0.0.1"), 3000).unref();
});
server.on("listening", () => console.error(`Scaffold Viewer: http://127.0.0.1:${PORT}`));

// theo dõi thư mục để trang cập nhật cả khi file do tiến trình khác ghi
for (const dir of [ROOT, CHANGES]) {
  await fs.mkdir(dir, { recursive: true });
  let timer;
  watch(dir, { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => { for (const res of clients) res.write("data: {}\n\n"); }, 200);
  }).unref();
}

server.listen(PORT, "127.0.0.1");
if (stdio) {
  await createMcp().connect(new StdioServerTransport());
  process.stdin.on("end", () => process.exit(0));
}