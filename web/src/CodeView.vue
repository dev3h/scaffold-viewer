<script setup>
import { computed, watch, nextTick, ref } from "vue";
import { short } from "./util.js";

const props = defineProps(["file", "text", "graph", "line", "jump", "changes"]);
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

// nơi định nghĩa của một tên, tính từ file đang mở
function target(name, lineText, next) {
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

const lines = computed(() => {
  const source = props.text.split("\n");
  const out = [[]];
  for (const m of props.text.matchAll(TOKEN)) {
    const [value, comment, string, word] = m;
    const n = out.length;
    let cls = comment ? (value.includes("TODO") ? "text-amber-300 italic" : "text-slate-500") : string ? "text-emerald-300" : m[4] ? "text-orange-300" : "";
    let to = null;
    if (word) {
      const next = props.text[m.index + value.length];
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
});

const defs = (n) => here.value.filter((d) => d.line === n && d.name !== props.file.split("/").pop().replace(".vue", ""));
watch([() => props.jump, lines], async () => {
  await nextTick();
  root.value?.querySelector("[data-mark]")?.scrollIntoView({ block: "center" });
});
const copy = () => navigator.clipboard.writeText(props.text);

// diff theo dòng (LCS)
function diffLines(before, after) {
  const a = before.split("\n"), b = after.split("\n");
  const t = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out = [];
  for (let i = 0, j = 0; i < a.length || j < b.length; ) {
    if (i < a.length && j < b.length && a[i] === b[j]) { out.push(["", "  " + a[i++]]); j++; }
    else if (i < a.length && (j === b.length || t[i + 1][j] >= t[i][j + 1])) out.push(["bg-red-500/20", "- " + a[i++]]);
    else out.push(["bg-emerald-500/20", "+ " + b[j++]]);
  }
  return out;
}
</script>

<template>
  <section ref="root" class="flex flex-col font-mono text-[13px]">
    <div class="flex items-center gap-3 border-b border-slate-800 px-4 py-2">
      <span class="truncate">{{ file }}</span>
      <span class="rounded bg-indigo-950 px-2 text-xs text-indigo-200">{{ changes ? "gợi ý sửa" : "file ảo" }} · không ghi vào dự án</span>
      <button v-if="!changes" class="ml-auto rounded border border-slate-700 px-2 py-1 text-xs" @click="copy">Chép code</button>
    </div>
    <div v-if="changes" class="flex-1 overflow-auto p-4">
      <div v-for="c in changes" :key="c.id" class="mb-6">
        <p class="mb-2 font-sans text-slate-300">{{ c.explanation }}</p>
        <div v-for="([cls, t], i) in diffLines(c.old_code, c.new_code)" :key="i" class="whitespace-pre-wrap" :class="cls">{{ t }}</div>
      </div>
    </div>
    <div v-else class="flex-1 overflow-auto py-2 leading-6">
      <div v-for="(tokens, i) in lines" :key="file + i" class="flex whitespace-pre" :class="line === i + 1 && 'bg-sky-950'" :data-mark="line === i + 1 || null">
        <span class="w-12 shrink-0 pr-3 text-right text-slate-600 select-none">{{ i + 1 }}</span>
        <span><template v-for="(tk, k) in tokens" :key="k"><span v-if="tk.to" class="group relative cursor-pointer underline decoration-dotted underline-offset-4 hover:bg-sky-900" :class="tk.cls" tabindex="0" @click="emit('open', tk.to.file, tk.to.line)" @keydown.enter="emit('open', tk.to.file, tk.to.line)">{{ tk.text }}<span class="pointer-events-none absolute bottom-full left-0 z-10 hidden rounded border border-slate-700 bg-slate-900 px-2 text-xs text-slate-200 group-hover:block group-focus:block">Nhảy đến nơi định nghĩa · {{ tk.to.file.split("/").pop() }}:{{ tk.to.line }}</span></span><span v-else :class="tk.cls">{{ tk.text }}</span></template></span>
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
  </section>
</template>
