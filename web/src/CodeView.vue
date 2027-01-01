<script setup>
import { computed, watch, nextTick, ref } from "vue";
import { short } from "./util.js";
import CodeLine from "./CodeLine.vue";
import { marked } from "marked";
import DOMPurify from "dompurify";

const props = defineProps(["file", "files", "text", "graph", "line", "jump", "changes"]);
const emit = defineEmits(["open"]);
const root = ref(null);

const TOKEN = /(\/\*[\s\S]*?\*\/|(?<![:\\])\/\/[^\n]*)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|([$A-Za-z_][\w$]*)|(\d+)|([^])/g;
const KEYWORDS = new Set("import export from function const let var return new if else for while class public private protected final namespace use type interface async await extends implements static this".split(" "));

const here = computed(() => props.graph.nodes.filter((n) => n.file === props.file));
// danh sách nơi gọi và hàm được gọi của một định nghĩa
const relations = (id) => [["Nơi gọi", "to", "from"], ["Gọi", "from", "to"]].map(([label, mine, other]) => ({
  label,
  items: props.graph.edges.filter((e) => e[mine] === id).map((e) => ({ ...props.graph.nodes.find((n) => n.id === e[other]), sure: e.sure })),
}));

const imports = computed(() => {
  const map = new Map();
  for (const c of props.changes ?? []) {
    for (const m of (c.old_code + "\n" + c.new_code).matchAll(/import\s+(?:type\s+)?([\w$\s{},]+?)\s+from\s+["']([^"']+)["']/g)) {
      for (const part of m[1].replace(/[{}]/g, "").split(",")) {
        const name = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/).pop();
        if (name) map.set(name, m[2]);
      }
    }
  }
  return map;
});

// file ảo khớp với đường dẫn import
function imported(name) {
  const spec = imports.value.get(name);
  if (!spec || !/^(\.|@\/|~\/)/.test(spec)) return null;
  const tail = spec.replace(/^(@\/|~\/|(\.\.?\/)+)/, "");
  const file = (props.files ?? []).find((f) => {
    const base = f.replace(/(\/index)?\.(m?[jt]sx?|vue)$/, "");
    return base === tail || base.endsWith("/" + tail) || f === tail || f.endsWith("/" + tail);
  });
  if (!file) return null;
  const node = props.graph.nodes.find((n) => n.file === file && short(n.name) === name);
  return { file, line: node?.line ?? 1 };
}

// nơi định nghĩa của một tên, tính từ file đang mở
function target(name, lineText, next) {
  const fromImport = imported(name);
  if (fromImport) return fromImport;
  const { nodes, edges } = props.graph;
  const same = nodes.filter((n) => short(n.name) === name);
  const ids = new Set(here.value.map((n) => n.id));
  const linked = same.find((n) => n.file === props.file) ?? same.find((n) => edges.some((e) => e.to === n.id && ids.has(e.from)));
  if (linked) return linked;
  const importing = /^\s*(import|use)\b/.test(lineText);
  if (same.length === 1 && (importing || next === "(")) return same[0];
  const cls = importing && nodes.find((n) => n.file !== props.file && n.file.split("/").pop().split(".")[0] === name);
  return cls ? { file: cls.file, line: 1 } : null;
}

function highlight(text) {
  const source = text.split("\n");
  const out = [[]];
  for (const m of text.matchAll(TOKEN)) {
    const [value, comment, string, word] = m;
    const n = out.length;
    let cls = comment ? (value.includes("TODO") ? "text-amber-300 italic" : "text-slate-500") : string ? "text-emerald-300" : m[4] ? "text-orange-300" : "";
    let to = null;
    if (word) {
      const next = text[m.index + value.length];
      cls = KEYWORDS.has(word) ? "text-fuchsia-400" : next === "(" ? "text-sky-300" : "";
      const t = KEYWORDS.has(word) ? null : target(word, source[n - 1], next);
      if (t && !(t.file === props.file && t.line === n)) to = t;
    }
    value.split("\n").forEach((part, i) => {
      if (i) out.push([]);
      if (part) out.at(-1).push({ text: part, cls, to });
    });
  }
  return out;
}
const lines = computed(() => highlight(props.text));

const defs = (n) => here.value.filter((d) => d.line === n && d.name !== props.file.split("/").pop().replace(".vue", ""));
watch([() => props.jump, lines], async () => {
  await nextTick();
  root.value?.querySelector("[data-mark]")?.scrollIntoView({ block: "center" });
});
// copy kèm thông báo tự ẩn
const toast = ref("");
let timer;
async function copy(value) {
  try {
    await navigator.clipboard.writeText(value);
    toast.value = "Đã copy code";
  } catch {
    toast.value = "Không copy được, hãy chọn code và copy tay";
  }
  clearTimeout(timer);
  timer = setTimeout(() => (toast.value = ""), 2000);
}

// diff theo dòng (LCS): mỗi mục là [chỉ số dòng cũ, chỉ số dòng mới]
function diffLines(a, b) {
  const t = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out = [];
  for (let i = 0, j = 0; i < a.length || j < b.length; ) {
    if (i < a.length && j < b.length && a[i] === b[j]) out.push([i++, j++]);
    else if (i < a.length && (j === b.length || t[i + 1][j] >= t[i][j + 1])) out.push([i++, null]);
    else out.push([null, j++]);
  }
  return out;
}

const mode = ref("unified");
try { mode.value = localStorage.getItem("diffMode") ?? "unified"; } catch {}
function setMode(value) {
  mode.value = value;
  try { localStorage.setItem("diffMode", value); } catch {}
}

// xem trước markdown; nội dung do AI tạo nên phải lọc HTML
const isMd = computed(() => !props.changes && /\.(md|markdown)$/i.test(props.file));
const mdMode = ref("code");
try { mdMode.value = localStorage.getItem("mdMode") ?? "code"; } catch {}
function setMdMode(value) {
  mdMode.value = value;
  try { localStorage.setItem("mdMode", value); } catch {}
}
const shown = computed(() => (isMd.value ? mdMode.value : "code"));
const html = computed(() =>
  // không cho tải ảnh hay gửi form ra ngoài
  shown.value === "code" ? "" : DOMPurify.sanitize(marked.parse(props.text), { FORBID_TAGS: ["img", "style", "form"], FORBID_ATTR: ["style"] }));
function openLink(ev) {
  const a = ev.target.closest("a");
  if (!a) return;
  ev.preventDefault();
  if (/^https?:/.test(a.getAttribute("href") ?? "")) window.open(a.href, "_blank", "noopener,noreferrer");
}

const RED = "bg-red-500/20", GREEN = "bg-emerald-500/20", EMPTY = "bg-slate-800/40";
const diffs = computed(() => (props.changes ?? []).map((c) => {
  const before = highlight(c.old_code), after = highlight(c.new_code);
  const pairs = diffLines(c.old_code.split("\n"), c.new_code.split("\n"));
  const unified = pairs.map(([i, j]) =>
    j === null ? { sign: "-", cls: RED, tokens: before[i] } : i === null ? { sign: "+", cls: GREEN, tokens: after[j] } : { sign: " ", cls: "", tokens: after[j] });
  // chia đôi: ghép khối xóa và khối thêm liền nhau thành từng hàng
  const split = [];
  let dels = [], adds = [];
  const flush = () => {
    for (let k = 0; k < Math.max(dels.length, adds.length); k++)
      split.push([
        { cls: k < dels.length ? RED : EMPTY, tokens: before[dels[k]] ?? [] },
        { cls: k < adds.length ? GREEN : EMPTY, tokens: after[adds[k]] ?? [] },
      ]);
    dels = []; adds = [];
  };
  for (const [i, j] of pairs) {
    if (j === null) dels.push(i);
    else if (i === null) adds.push(j);
    else { flush(); split.push([{ cls: "", tokens: before[i] }, { cls: "", tokens: after[j] }]); }
  }
  flush();
  return { id: c.id, explanation: c.explanation, code: c.new_code, unified, split };
}));
</script>

<template>
  <section ref="root" class="flex flex-col font-mono text-[13px]">
    <div class="flex items-center gap-3 border-b border-slate-800 px-4 py-2">
      <span class="truncate">{{ file }}</span>
      <span class="rounded bg-indigo-950 px-2 text-xs text-indigo-200">{{ changes ? "gợi ý sửa" : "file ảo" }} · không ghi vào dự án</span>
      <span v-if="changes" class="ml-auto flex gap-1 rounded-lg border border-slate-700 p-1 font-sans text-xs">
        <button v-for="(label, k) in { unified: 'Dọc', split: 'Chia đôi' }" :key="k" class="rounded px-2 py-0.5" :class="mode === k && 'bg-sky-900'" :aria-pressed="mode === k" @click="setMode(k)">{{ label }}</button>
      </span>
      <span v-if="isMd" class="ml-auto flex gap-1 rounded-lg border border-slate-700 p-1 font-sans text-xs">
        <button v-for="(label, k) in { code: 'Mã', split: 'Chia đôi', preview: 'Preview' }" :key="k" class="cursor-pointer rounded px-2 py-0.5" :class="mdMode === k && 'bg-sky-900'" :aria-pressed="mdMode === k" @click="setMdMode(k)">{{ label }}</button>
      </span>
      <button v-if="!changes" :class="!isMd && 'ml-auto'" class="cursor-pointer rounded border border-slate-700 px-2 py-1 text-xs hover:bg-slate-800" @click="copy(text)">Copy code</button>
    </div>
    <div v-if="changes" class="flex-1 overflow-auto p-4">
      <div v-for="d in diffs" :key="d.id" class="mb-6 leading-6">
        <div class="mb-2 flex items-start gap-3 font-sans">
          <p class="flex-1 text-slate-300">{{ d.explanation }}</p>
          <button class="shrink-0 cursor-pointer rounded border border-slate-700 px-2 py-1 text-xs hover:bg-slate-800" @click="copy(d.code)">Copy code mới</button>
        </div>
        <template v-if="mode === 'unified'">
          <div v-for="(r, i) in d.unified" :key="i" class="flex whitespace-pre-wrap" :class="r.cls">
            <span class="w-5 shrink-0 select-none">{{ r.sign }}</span><CodeLine :tokens="r.tokens" @open="(f, l) => emit('open', f, l)" />
          </div>
        </template>
        <div v-else class="grid grid-cols-2 rounded border border-slate-800">
          <template v-for="(row, i) in d.split" :key="i">
            <div v-for="(cell, side) in row" :key="side" class="min-w-0 px-2 break-words whitespace-pre-wrap" :class="[cell.cls, side === 0 && 'border-r border-slate-700']">
              <CodeLine :tokens="cell.tokens" @open="(f, l) => emit('open', f, l)" />
            </div>
          </template>
        </div>
      </div>
    </div>
    <div v-else class="flex min-h-0 flex-1">
    <div v-if="shown !== 'preview'" class="min-w-0 flex-1 overflow-auto py-2 leading-6">
      <div v-for="(tokens, i) in lines" :key="file + i" class="flex" :class="[isMd ? 'whitespace-pre-wrap' : 'whitespace-pre', line === i + 1 && 'bg-sky-950']" :data-mark="line === i + 1 || null">
        <span class="w-12 shrink-0 pr-3 text-right text-slate-600 select-none">{{ i + 1 }}</span>
        <CodeLine :tokens="tokens" @open="(f, l) => emit('open', f, l)" />
        <span v-for="d in defs(i + 1)" :key="d.id" class="group/rel relative ml-6 cursor-help rounded bg-slate-800/70 px-2 text-xs text-slate-400" tabindex="0">← {{ relations(d.id)[0].items.length }} nơi gọi · → gọi {{ relations(d.id)[1].items.length }}
          <div class="absolute top-full left-0 z-20 hidden w-80 rounded-lg border border-slate-700 bg-slate-900 p-2 whitespace-normal shadow-xl group-hover/rel:block group-focus-within/rel:block">
            <div v-for="g in relations(d.id)" :key="g.label" class="mb-1">
              <div class="text-slate-500">{{ g.label }} ({{ g.items.length }})</div>
              <button v-for="r in g.items" :key="r.id" class="block w-full rounded px-1 text-left break-all hover:bg-sky-900" @click="emit('open', r.file, r.line)">
                <span class="text-sky-300">{{ r.name }}()</span> {{ r.file.split("/").pop() }}:{{ r.line }}<span v-if="!r.sure"> (đoán)</span>
              </button>
              <div v-if="!g.items.length">Không có trong task này</div>
            </div>
          </div>
        </span>
      </div>
    </div>
    <article v-if="shown !== 'code'" class="md min-w-0 flex-1 overflow-auto border-l border-slate-800 p-6 font-sans" v-html="html" @click="openLink"></article>
    </div>
    <div role="status" class="pointer-events-none fixed right-4 bottom-4 z-30 font-sans">
      <div v-if="toast" class="rounded-lg border border-emerald-700 bg-emerald-950 px-4 py-2 text-sm text-emerald-200 shadow-xl">{{ toast }}</div>
    </div>
  </section>
</template>
