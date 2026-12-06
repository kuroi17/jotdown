export function getSpeakerInitials(name: string): string {
  if (!name || name === "Speaker") return "SP";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function getSpeakerColor(name: string): { bg: string; color: string } {
  if (!name || name === "Speaker") return { bg: "#f1f5f9", color: "#475569" };
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash << 5) - hash + name.charCodeAt(i);
    hash |= 0;
  }
  const palettes = [
    { bg: "#ede9fe", color: "#5b21b6" },
    { bg: "#e0e7ff", color: "#3730a3" },
    { bg: "#e0f2fe", color: "#075985" },
    { bg: "#ccfbf1", color: "#115e59" },
    { bg: "#fef3c7", color: "#92400e" },
    { bg: "#fce7f3", color: "#9d174d" },
    { bg: "#dcfce7", color: "#166534" },
  ];
  const idx = Math.abs(hash) % palettes.length;
  return palettes[idx];
}
