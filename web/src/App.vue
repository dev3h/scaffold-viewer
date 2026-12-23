<script setup>
import { ref, computed, watch, onMounted } from "vue";
import CodeView from "./CodeView.vue";
import GraphView from "./GraphView.vue";
import { color } from "./util.js";

const files = ref([]), changes = ref([]), graph = ref({ nodes: [], edges: [] });
const task = ref(""), file = ref(""), line = ref(0), jump = ref(0), view = ref("code"), diff = ref(false), text = ref("");
const read = ref({}), closed = ref({});
try { read.value = JSON.parse(localStorage.getItem("read")) ?? {}; } catch {}

const views = { code: "Mã nguồn", graph: "Sơ đồ gọi hàm", both: "Cả hai" };
const json = async (url) => (await fetch(url)).json();
const q = (o) => new URLSearchParams(o).toString();
const tasks = computed(() => [...new Set([...files.value, ...changes.value].map((x) => x.task))].sort());
const own = computed(() => files.value.filter((f) => f.task === task.value).map((f) => f.file).sort());
const edited = computed(() => [...new Set(changes.value.filter((c) => c.task === task.value).map((c) => c.path))]);
const done = computed(() => own.value.filter((f) => read.value[task.value + "/" + f]).length);
const rows = computed(() => {
  const out = [], seen = new Set();
  for (const f of own.value) {
    const parts = f.split("/");
    parts.slice(0, -1).forEach((name, i) => {
      const key = parts.slice(0, i + 1).join("/");
      if (!seen.has(key)) { seen.add(key); out.push({ key, name, depth: i }); }
    });
    out.push({ key: f, name: parts.at(-1), depth: parts.length - 1, file: f });
  }
  // ẩn mọi thứ nằm trong thư mục đang đóng
  return out.filter((r) => {
    const parts = r.key.split("/");
    return !parts.slice(0, -1).some((_, i) => closed.value[task.value + "/" + parts.slice(0, i + 1).join("/")]);
  });
});
async function clearTask() {
  const name = task.value;
  if (!confirm(`Xóa toàn bộ file ảo và gợi ý sửa của task "${name}"?`)) return;
  const res = await fetch("/task?" + q({ name }), { method: "DELETE" });
  if (!res.ok) return alert("Không xóa được task " + name);
  for (const key of Object.keys(read.value)) if (key.startsWith(name + "/")) delete read.value[key];
  try { localStorage.setItem("read", JSON.stringify(read.value)); } catch {}
  await load();
}

async function load() {
  [files.value, changes.value] = await Promise.all([json("/files"), json("/changes")]);
  if (!tasks.value.includes(task.value)) task.value = tasks.value[0] ?? "";
  if (!task.value) {
    graph.value = { nodes: [], edges: [] };
    file.value = text.value = "";
    return;
  }
  graph.value = await json("/graph?" + q({ task: task.value }));
  if (!diff.value && !own.value.includes(file.value)) file.value = own.value[0] ?? "";
  text.value = !diff.value && file.value ? await (await fetch("/file?" + q({ task: task.value, path: file.value }))).text() : "";
}
function open(f, l = 0) {
  diff.value = false; file.value = f; line.value = l; jump.value++;
  if (view.value === "graph") view.value = "code";
  load();
}
function openDiff(p) { diff.value = true; file.value = p; view.value = "code"; load(); }
function toggle(f) {
  const key = task.value + "/" + f;
  read.value[key] = !read.value[key];
  try { localStorage.setItem("read", JSON.stringify(read.value)); } catch {}
}
watch(task, () => { diff.value = false; file.value = ""; load(); });
onMounted(() => { load(); new EventSource("/events").onmessage = load; });
</script>

<template>
  <div class="flex h-screen flex-col text-sm">
    <header class="flex items-center gap-4 border-b border-slate-800 bg-[#0c1326] px-3 py-2">
      <b class="text-base">◇ Scaffold Viewer</b>
      <select v-model="task" class="rounded-md border border-slate-700 bg-slate-900 px-2 py-1"><option v-for="t in tasks" :key="t">{{ t }}</option></select>
      <button v-if="task" class="rounded-md border border-red-900 px-2 py-1 text-red-300 hover:bg-red-950" @click="clearTask">Xóa task</button>
      <nav class="ml-auto flex gap-1 rounded-lg border border-slate-800 p-1">
        <button v-for="(label, k) in views" :key="k" class="rounded px-3 py-1" :class="view === k && 'bg-sky-900'" @click="view = k">{{ label }}</button>
      </nav>
    </header>
    <div class="flex min-h-0 flex-1">
      <aside class="w-72 shrink-0 overflow-auto border-r border-slate-800 bg-[#080e20] p-2 font-mono text-[13px]">
        <div class="flex justify-between text-xs text-slate-400"><span>FILE ẢO ({{ own.length }})</span><span class="text-emerald-400">đã đọc {{ done }}/{{ own.length }}</span></div>
        <div class="my-2 h-1 rounded bg-slate-800"><div class="h-1 rounded bg-emerald-400" :style="{ width: (own.length ? (done / own.length) * 100 : 0) + '%' }"></div></div>
        <div v-for="r in rows" :key="r.key" class="flex items-center gap-2 rounded py-1 pr-1" :class="!diff && r.file === file && 'bg-sky-950'" :style="{ paddingLeft: r.depth * 14 + 6 + 'px' }">
          <template v-if="r.file">
            <i class="size-2 shrink-0 rounded-full" :style="{ background: color(r.file) }"></i>
            <button class="min-w-0 flex-1 truncate text-left" :title="r.file" @click="open(r.file)">{{ r.name }}</button>
            <input type="checkbox" :checked="read[task + '/' + r.file]" :aria-label="'Đã đọc ' + r.file" @change="toggle(r.file)" />
          </template>
          <button v-else class="flex-1 text-left font-semibold text-slate-400" :aria-expanded="!closed[task + '/' + r.key]" @click="closed[task + '/' + r.key] = !closed[task + '/' + r.key]">{{ closed[task + "/" + r.key] ? "▸" : "▾" }} {{ r.name }}</button>
        </div>
        <template v-if="edited.length">
          <div class="mt-3 text-xs text-slate-400">GỢI Ý SỬA</div>
          <button v-for="p in edited" :key="p" class="block w-full rounded px-2 py-1 text-left break-all" :class="diff && p === file && 'bg-sky-950'" @click="openDiff(p)">✎ {{ p }}</button>
        </template>
      </aside>
      <CodeView v-if="view !== 'graph'" class="min-w-0 flex-1" :file="file" :files="own" :text="text" :graph="graph" :line="line" :jump="jump" :changes="diff ? changes.filter((c) => c.task === task && c.path === file) : null" @open="open" />
      <GraphView v-if="view !== 'code'" :key="task" class="min-w-0 flex-1 border-l border-slate-800" :graph="graph" @open="open" />
    </div>
  </div>
</template>
