export const short = (name) => name.split("::").pop();
const PALETTE = ["#a3e635", "#34d399", "#facc15", "#f472b6", "#fb923c", "#22d3ee", "#a78bfa", "#38bdf8"];
export const color = (file) => PALETTE[[...file].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % PALETTE.length];
