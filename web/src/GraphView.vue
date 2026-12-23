<script setup>
import { ref, computed, watch } from "vue";
import { color } from "./util.js";

const props = defineProps(["graph"]);
const emit = defineEmits(["open"]);
const pos = ref({}), zoom = ref(0.9), selected = ref(null), hovered = ref(null);
let drag = null;

function layout(keep) {
  const { nodes, edges } = props.graph;
  const level = new Map(nodes.map((n) => [n.id, 0]));
  for (let i = 0; i < 8; i++) for (const e of edges) level.set(e.to, Math.min(8, Math.max(level.get(e.to), level.get(e.from) + 1)));
  const count = [], next = {};
  for (const n of nodes) {
    const c = level.get(n.id);
    count[c] = (count[c] ?? 0) + 1;
    next[n.id] = (keep && pos.value[n.id]) || { x: 30 + c * 280, y: 60 + (count[c] - 1) * 74 };
  }
  pos.value = next;
}
watch(() => props.graph, () => layout(true), { immediate: true });

const nodes = computed(() => props.graph.nodes.filter((n) => pos.value[n.id]));
const byId = computed(() => Object.fromEntries(nodes.value.map((n) => [n.id, n])));
const files = computed(() => [...new Set(nodes.value.map((n) => n.file))]);
const active = computed(() => hovered.value ?? selected.value);
const near = computed(() => new Set([active.value, ...props.graph.edges.filter((e) => e.from === active.value || e.to === active.value).flatMap((e) => [e.from, e.to])]));
const hot = (e) => active.value && (e.from === active.value || e.to === active.value);
const path = (e) => {
  const a = pos.value[e.from], b = pos.value[e.to];
  return `M${a.x + 220} ${a.y + 26} C${a.x + 280} ${a.y + 26} ${b.x - 60} ${b.y + 26} ${b.x - 3} ${b.y + 26}`;
};
const size = computed(() => ({
  w: Math.max(600, ...Object.values(pos.value).map((p) => p.x + 260)),
  h: Math.max(400, ...Object.values(pos.value).map((p) => p.y + 90)),
}));
const info = computed(() => byId.value[selected.value]);
const groups = computed(() => [["GỌI TỚI", "from", "to"], ["ĐƯỢC GỌI BỞI", "to", "from"]].map(([label, mine, other]) => ({
  label,
  items: props.graph.edges.filter((e) => e[mine] === selected.value).map((e) => ({ ...byId.value[e[other]], sure: e.sure })),
})));

function down(ev, id) {
  drag = { id, x: ev.clientX, y: ev.clientY, start: pos.value[id] };
  ev.currentTarget.setPointerCapture(ev.pointerId);
  selected.value = id;
}
function move(ev) {
  if (!drag) return;
  pos.value[drag.id] = { x: drag.start.x + (ev.clientX - drag.x) / zoom.value, y: drag.start.y + (ev.clientY - drag.y) / zoom.value };
}
</script>

<template>
  <section class="relative flex flex-col">
    <div class="flex flex-wrap items-center gap-3 border-b border-slate-800 px-3 py-2 text-xs">
      <span v-for="f in files" :key="f" class="flex items-center gap-1"><i class="size-2 rounded-full" :style="{ background: color(f) }"></i>{{ f.split("/").pop() }}</span>
      <span class="ml-auto flex gap-2">
        <button aria-label="Thu nhỏ" @click="zoom = Math.max(0.4, zoom - 0.1)">−</button>{{ Math.round(zoom * 100) }}%
        <button aria-label="Phóng to" @click="zoom = Math.min(1.6, zoom + 0.1)">+</button>
        <button @click="layout(false)">Sắp xếp lại</button>
      </span>
    </div>
    <div class="flex-1 overflow-auto bg-[radial-gradient(#1e293b_1px,transparent_1px)] bg-size-[20px_20px]">
      <svg :width="size.w * zoom" :height="size.h * zoom" :viewBox="`0 0 ${size.w} ${size.h}`" class="font-mono" @click.self="selected = null">
        <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0L10 5L0 10z" fill="context-stroke" /></marker>
        <template v-for="e in graph.edges" :key="e.from + e.to">
          <path v-if="pos[e.from] && pos[e.to]" :d="path(e)" fill="none" :stroke="color(byId[e.from].file)" :stroke-width="hot(e) ? 2.5 : 1.3" :stroke-dasharray="e.sure ? null : '3 4'" :opacity="active && !hot(e) ? 0.12 : 0.85" :class="hot(e) && 'flow'" marker-end="url(#arrow)" />
        </template>
        <g v-for="n in nodes" :key="n.id" :transform="`translate(${pos[n.id].x},${pos[n.id].y})`" :opacity="active && !near.has(n.id) ? 0.25 : 1" class="cursor-grab select-none" tabindex="0"
          @pointerdown="down($event, n.id)" @pointermove="move" @pointerup="drag = null" @dblclick="emit('open', n.file, n.line)" @keydown.enter="selected = n.id" @mouseenter="hovered = n.id" @mouseleave="hovered = null">
          <rect width="220" height="52" rx="7" fill="#111b33" :stroke="selected === n.id ? '#f8fafc' : color(n.file)" />
          <rect width="4" height="52" rx="2" :fill="color(n.file)" />
          <text x="14" y="22" fill="#f1f5f9" font-size="13" font-weight="600">{{ n.name.slice(-24) }}()</text>
          <text x="14" y="40" fill="#64748b" font-size="11">{{ n.file.split("/").pop().slice(-24) }}:{{ n.line }}</text>
        </g>
      </svg>
    </div>
    <div class="px-3 py-1 text-xs text-slate-500">{{ nodes.length }} hàm · {{ graph.edges.length }} liên kết · kéo node để di chuyển · bấm đúp để mở code · nét chấm = đoán theo tên</div>
    <aside v-if="info" class="absolute right-3 bottom-8 max-h-[70%] w-72 overflow-auto rounded-xl border border-slate-700 bg-[#0e1730] p-3 font-mono shadow-xl">
      <button class="float-right" aria-label="Đóng" @click="selected = null">×</button>
      <div class="font-bold break-all"><span :style="{ color: color(info.file) }">●</span> {{ info.name }}()</div>
      <div class="text-xs break-all text-slate-500">{{ info.file }}:{{ info.line }}</div>
      <button class="my-2 w-full rounded bg-sky-950 py-1 text-sky-200" @click="emit('open', info.file, info.line)">Mở code →</button>
      <template v-for="g in groups" :key="g.label">
        <div class="mt-2 text-xs text-slate-500">{{ g.label }} ({{ g.items.length }})</div>
        <button v-for="i in g.items" :key="i.id" class="block w-full py-0.5 text-left break-all" @click="selected = i.id"><span :style="{ color: color(i.file) }">●</span> {{ i.name }}()<span v-if="!i.sure" class="text-xs text-slate-500"> (đoán)</span></button>
      </template>
    </aside>
  </section>
</template>
