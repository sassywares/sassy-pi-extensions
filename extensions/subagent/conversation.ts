import { getMarkdownTheme } from "@earendil-works/pi-coding-agent";
import { Markdown, stripTerminalSequences, truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import type { AgentRow, TranscriptEntry } from "./history.js";

const markdownCache = new Map<string, string[]>();
const themeIds = new WeakMap<object, number>();
let nextTheme = 0;
const safe = (text: string) => stripTerminalSequences(String(text)).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, " ");
const plain = (text: string) => safe(text).replace(/[\r\n\t]/g, " ");
const wrap = (text: string, width: number) => safe(text).split(/\r?\n/).flatMap(line => wrapTextWithAnsi(line, Math.max(1, width)));

export function conversationEntries(row: AgentRow): TranscriptEntry[] | undefined {
  return row.entries;
}

export function conversationLines(row: AgentRow, width: number, selected: number, expanded: Set<string>, theme: any, toolOffsets?: Map<string, number>): string[] {
  if (width <= 0) return [];
  const color = (name: string, text: string) => theme?.fg ? theme.fg(name, text) : text;
  const divider = color("dim", "─".repeat(width));
  const lines = [color("accent", "Task"), ...wrap(row.task, width), divider];
  const entries = conversationEntries(row);
  if (!entries) return [...lines, ...row.lines.flatMap(line => wrap(line, width))];
  let toolIndex = 0;
  for (const entry of entries) {
    if (entry.kind === "assistant") {
      const markdownTheme = getMarkdownTheme();
      const identity = theme && typeof theme === "object" ? theme : markdownTheme;
      if (!themeIds.has(identity)) themeIds.set(identity, ++nextTheme);
      const key = `${themeIds.get(identity)}:${width}:${entry.text}`;
      let rendered = markdownCache.get(key);
      if (!rendered) {
        rendered = new Markdown(safe(entry.text), 0, 0, markdownTheme).render(width);
        markdownCache.set(key, rendered);
        if (markdownCache.size > 64) markdownCache.delete(markdownCache.keys().next().value!);
      }
      lines.push(...rendered, divider);
    } else {
      const index = toolIndex++;
      toolOffsets?.set(entry.id, lines.length);
      const isOpen = expanded.has(entry.id) || entry.state === "error";
      const prefix = `${index === selected ? "❯" : " "} ${isOpen ? "▾" : "▸"} ${plain(entry.name)}${entry.summary ? ` · ${plain(entry.summary)}` : ""} · ${entry.state}${!isOpen && entry.state === "success" && entry.output ? ` · ${plain(entry.output).slice(0, 120)}` : ""}`;
      lines.push(color(entry.state === "error" ? "error" : entry.state === "running" ? "accent" : "muted", truncateToWidth(prefix, width)));
      if (isOpen && entry.output) lines.push(...wrap(entry.output, width).map(line => color(entry.state === "error" ? "error" : "dim", line)));
      lines.push(divider);
    }
  }
  return lines;
}
