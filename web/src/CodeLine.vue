<script setup>
defineProps(["tokens"]);
defineEmits(["open"]);
</script>

<template>
  <span><template v-for="(tk, k) in tokens" :key="k"><span v-if="tk.to" class="group relative cursor-pointer underline decoration-dotted underline-offset-4 hover:bg-sky-900" :class="tk.cls" tabindex="0" @click="$emit('open', tk.to.file, tk.to.line)" @keydown.enter="$emit('open', tk.to.file, tk.to.line)">{{ tk.text }}<span class="pointer-events-none absolute bottom-full left-0 z-10 hidden rounded border border-slate-700 bg-slate-900 px-2 text-xs whitespace-nowrap text-slate-200 group-hover:block group-focus:block">Nhảy đến nơi định nghĩa · {{ tk.to.file.split("/").pop() }}:{{ tk.to.line }}</span></span><span v-else :class="tk.cls">{{ tk.text }}</span></template></span>
</template>
