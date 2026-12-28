import { CustomEditor, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Input, matchesKey, stripTerminalSequences, truncateToWidth, wrapTextWithAnsi, visibleWidth } from "@earendil-works/pi-tui";
import { isLiveAgent as live, type AgentRow } from "./history.js";
import { conversationEntries, conversationLines } from "./conversation.js";

const clean = (value: string) => value.replace(/[\x00-\x1f\x7f-\x9f]/g, " ");
const clip = (value: string, width: number) => truncateToWidth(clean(value), Math.max(0, width));
const modelLabel = (row: AgentRow) => clean(row.model ?? "").trim().toLowerCase();
const count = (n: number) => n < 1000 ? String(n) : n < 1_000_000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}m`;
const elapsed = (row: AgentRow) => row.startedAt === undefined ? "" : `${Math.max(0, Math.floor(((row.endedAt ?? Date.now()) - row.startedAt) / 1000))}s`;
const label = (row: AgentRow) => `${row.role} #${row.id.slice(0, 8)}${row.dispatchId ? ` job:${row.dispatchId.slice(0, 8)}` : ""}`;
const activityIcon = (row: AgentRow, frame: number) => row.status === "queued" ? "○" : row.status === "running" ? ["◜", "◝", "◞", "◟"][frame % 4] : "●";
const summary = (row: AgentRow, frame: number, width: number, color: (name: string, text: string) => string) => {
  const icon = activityIcon(row, frame);
  let prefix = `${icon} ${row.status} ${label(row)} · ${row.task}`;
  let suffix = row.startedAt === undefined ? "" : ` · ↑${count(row.input)} ↓${count(row.output)} · ${elapsed(row)}`;
  let used = visibleWidth(clean(prefix + suffix));
  if (used > width) {
    prefix = `${icon} ${row.status.slice(0, 3)} #${row.id.slice(0, 8)}`;
    suffix = row.startedAt === undefined ? "" : ` ↑${count(row.input)} ↓${count(row.output)} ${elapsed(row)}`;
    used = visibleWidth(clean(prefix + suffix));
  }
  if (used > width) { prefix = icon; used = visibleWidth(clean(prefix + suffix)); }
  const room = Math.max(0, width - used - 3);
  const text = room && visibleWidth(clean(row.activity)) <= room ? `${prefix} · ${clean(row.activity)}${suffix}` : clip(`${prefix}${suffix}`, width);
  return text ? color(row.status === "running" ? "accent" : "muted", text.slice(0, 1)) + text.slice(1) : text;
};
const duration = (row: AgentRow) => {
  if (row.startedAt === undefined) return "";
  const seconds = Math.max(0, Math.floor(((row.endedAt ?? Date.now()) - row.startedAt) / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
};
const spaces = (width: number) => " ".repeat(Math.max(0, width));

export function installAgentUI(pi: ExtensionAPI, list: () => AgentRow[], cancel: (id: string) => void, steer?: (id: string, message: string) => Promise<string>): void {
  let timer: ReturnType<typeof setInterval> | undefined;
  let animationTimer: ReturnType<typeof setInterval> | undefined;
  let frame = 0;
  let open = false;
  let inspectionAnimating = false;
  const offsets = new Map<string, number>();
  const drafts = new Map<string, string>();
  const notices = new Map<string, string>();
  const queuedAt = new Map<string, number>();
  const sending = new Set<string>();
  const selectedTools = new Map<string, number>();
  const expandedTools = new Map<string, Set<string>>();
  const shownIds = new Set<string>();
  let session = 0;
  let refreshView: (() => void) | undefined;
  let refreshWidget: (() => void) | undefined;
  let inlineId: string | undefined;
  let inlineConfirm: string | undefined;
  let installedEditor: { getPaddingX?: () => number } | undefined;
  const paddingFor = (width: number) => {
    const settings = pi.getSettings?.();
    const configured = settings ? (settings.outputPad === 0 ? 0 : 1) : installedEditor?.getPaddingX?.() ?? 0;
    return Math.min(Number.isFinite(configured) ? Math.max(0, Math.floor(configured)) : 0, Math.max(0, Math.floor((width - 1) / 2)));
  };

  pi.on("session_start", (_event, ctx) => {
    session++;
    inlineId = undefined; inlineConfirm = undefined;
    offsets.clear(); drafts.clear(); notices.clear(); queuedAt.clear(); sending.clear(); selectedTools.clear(); expandedTools.clear(); shownIds.clear();
    if (ctx.mode !== "tui") return;
    const prior = ctx.ui.getEditorComponent();
    installedEditor = undefined;
    const factory: NonNullable<typeof prior> = (tui, theme, keys) => {
      const editor = prior ? prior(tui, theme, keys) : new CustomEditor(tui, theme, keys, { embedWorkingStatus: true });
      installedEditor = editor;
      const handle = editor.handleInput.bind(editor);
      editor.handleInput = (data: string) => {
        const state = editor as typeof editor & { focused?: boolean; capturesViewportInput?: boolean };
        if (!open && state.focused !== false && state.capturesViewportInput !== true && editor.getText() === "") {
          const rows = list().filter(live);
          if (inlineId && !rows.some(row => row.id === inlineId)) {
            inlineConfirm = undefined;
            if (rows.length && (matchesKey(data, "up") || matchesKey(data, "down"))) {
              inlineId = rows[matchesKey(data, "up") ? rows.length - 1 : 0].id;
              refreshWidget?.();
              return;
            }
            inlineId = undefined;
            refreshWidget?.();
            handle(data);
            return;
          }
          if (inlineId) {
            if (inlineConfirm) {
              if (data === "y" || data === "Y") { if (list().some(row => row.id === inlineConfirm && live(row))) cancel(inlineConfirm); inlineConfirm = undefined; }
              else if (data === "n" || matchesKey(data, "escape")) inlineConfirm = undefined;
              else { inlineConfirm = undefined; inlineId = undefined; handle(data); }
            } else if (matchesKey(data, "escape")) inlineId = undefined;
            else if (matchesKey(data, "up") || matchesKey(data, "down")) {
              const index = rows.findIndex(row => row.id === inlineId);
              if (index >= 0) inlineId = rows[Math.max(0, Math.min(rows.length - 1, index + (matchesKey(data, "up") ? -1 : 1)))]?.id;
            } else if (matchesKey(data, "enter")) {
              const id = inlineId;
              inlineId = undefined;
              if (list().some(row => row.id === id)) void show(ctx, id);
            } else if (data === "x") {
              if (rows.some(row => row.id === inlineId)) inlineConfirm = inlineId;
            } else { inlineId = undefined; handle(data); }
            refreshWidget?.();
            return;
          }
          if (matchesKey(data, "down") && rows.length) { inlineId = rows[0].id; refreshWidget?.(); return; }
        }
        handle(data);
      };
      return editor;
    };
    ctx.ui.setEditorComponent(factory);
    let widgetPresent = false;
    let renderWidget: (() => void) | undefined;
    const refresh = () => {
      const rows = list().filter(live);
      if (inlineConfirm && !rows.some(row => row.id === inlineConfirm)) inlineConfirm = undefined;
      if (!rows.length) { inlineId = undefined; inlineConfirm = undefined; }
      if (rows.length && !open) {
        widgetPresent = true;
        ctx.ui.setWidget("subagent-monitor", (tui, theme) => {
          renderWidget = () => tui.requestRender();
          return ({
          render(width) {
            const padding = paddingFor(width);
            const innerWidth = Math.max(0, width - 2 * padding);
            const inset = spaces(padding);
            const color = (name: "accent" | "muted" | "dim", text: string) => theme?.fg ? theme.fg(name, text) : text;
            const running = rows.filter(row => row.status === "running").length;
            const queued = rows.length - running;
            const heading = `Sub-agents • ${running} running${queued ? ` · ${queued} queued` : ""}`;
            const hint = inlineConfirm ? "y confirm · n/Esc back" : inlineId ? "↑↓ select · Enter open · x cancel · Esc back" : "↓ inspect · /agents";
            const header = visibleWidth(heading) + 2 + visibleWidth(hint) <= innerWidth
              ? heading + spaces(innerWidth - visibleWidth(heading) - visibleWidth(hint)) + color("dim", hint)
              : clip(heading, innerWidth);
            const inputs = rows.map(row => row.startedAt === undefined ? "" : `↑${count(row.input)}`);
            const outputs = rows.map(row => row.startedAt === undefined ? "" : `↓${count(row.output)}`);
            const times = rows.map(duration);
            const inputWidth = Math.max(...inputs.map(visibleWidth));
            const outputWidth = Math.max(...outputs.map(visibleWidth));
            const timeWidth = Math.max(...times.map(visibleWidth));
            const roleWidth = Math.max(...rows.map(row => visibleWidth(clean(row.role))));
            const models = rows.map(modelLabel);
            const modelWidth = Math.max(...models.map(visibleWidth));
            const showModels = modelWidth > 0 && rows.every((row, i) => 2 + roleWidth + 4 + modelWidth + 2 + visibleWidth(spaces(inputWidth - visibleWidth(inputs[i])) + inputs[i] + " " + spaces(outputWidth - visibleWidth(outputs[i])) + outputs[i] + "   " + spaces(timeWidth - visibleWidth(times[i])) + times[i]) <= innerWidth - 2);
            const lines = rows.map((row, i) => {
              if (innerWidth === 0) return "";
              const icon = activityIcon(row, frame);
              const gutter = innerWidth >= 2 ? color(row.id === inlineId ? "accent" : "dim", row.id === inlineId ? "❯ " : "  ") : "";
              const rowWidth = innerWidth - visibleWidth(gutter);
              if (!rowWidth) return gutter;
              const glyph = color(row.status === "queued" ? "muted" : "accent", icon);
              const role = clean(row.role);
              const stats = spaces(inputWidth - visibleWidth(inputs[i])) + inputs[i] + " " + spaces(outputWidth - visibleWidth(outputs[i])) + outputs[i] + "   " + spaces(timeWidth - visibleWidth(times[i])) + times[i];
              const baseWidth = 2 + visibleWidth(role);
              if (baseWidth + 2 + visibleWidth(stats) > rowWidth) return gutter + glyph + clip(` ${role}`, Math.max(0, rowWidth - 1));
              const model = showModels ? spaces(modelWidth - visibleWidth(models[i])) + models[i] + "  " : "";
              const available = rowWidth - baseWidth - 2 - visibleWidth(stats) - visibleWidth(model);
              const roleGap = roleWidth - visibleWidth(role);
              const excerptRoom = available - roleGap - 2;
              const excerpt = excerptRoom > 0 ? stripTerminalSequences(clip(row.task, excerptRoom)) : "";
              const middle = excerpt ? spaces(roleGap + 2) + color("dim", excerpt) : "";
              return gutter + glyph + ` ${role}` + middle + spaces(rowWidth - baseWidth - visibleWidth(middle) - visibleWidth(model) - visibleWidth(stats)) + color("dim", model + stats);
            });
            const headers = inlineConfirm && visibleWidth(heading) + 2 + visibleWidth(hint) > innerWidth
              ? wrapTextWithAnsi(hint, Math.max(1, innerWidth)).map(line => clip(line, innerWidth))
              : [header];
            return [...headers, ...lines].map(line => inset + line + inset);
          },
          invalidate() {},
        }); });
      } else if (widgetPresent) {
        ctx.ui.setWidget("subagent-monitor", undefined);
        widgetPresent = false;
        renderWidget = undefined;
      }
      refreshView?.();
    };
    refreshWidget = refresh;
    refresh();
    timer = setInterval(refresh, 500);
    animationTimer = setInterval(() => {
      if (!list().some(row => row.status === "running") || (open ? !inspectionAnimating : !widgetPresent || !renderWidget)) return;
      frame++;
      if (open) refreshView?.(); else renderWidget?.();
    }, 100);
    cleanup = () => {
      if (timer) clearInterval(timer);
      if (animationTimer) clearInterval(animationTimer);
      animationTimer = undefined;
      timer = undefined;
      if (widgetPresent) ctx.ui.setWidget("subagent-monitor", undefined);
      widgetPresent = false;
      if (ctx.ui.getEditorComponent() === factory) ctx.ui.setEditorComponent(prior);
      refreshView = undefined; refreshWidget = undefined;
      inlineId = undefined; inlineConfirm = undefined;
    };
  });
  let cleanup: (() => void) | undefined;
  pi.on("session_shutdown", () => { session++; cleanup?.(); cleanup = undefined; });
  pi.registerCommand("agents", { description: "Inspect and cancel subagents", handler: async (_args, ctx) => { if (ctx.mode === "tui") await show(ctx); } });

  async function show(ctx: ExtensionContext, initialConversation?: string): Promise<void> {
    if (open) return;
    inlineId = undefined; inlineConfirm = undefined;
    open = true;
    refreshWidget?.();
    let selected = 0;
    let selectedId: string | undefined;
    let conversation: string | undefined = initialConversation;
    let confirming: string | undefined;
    let composer: Input | undefined;
    try {
      await ctx.ui.custom<void>((tui, theme, _keys, done) => {
        refreshView = () => tui.requestRender();
        let viewWidth = 80;
        const bodyHeight = (row: AgentRow) => {
          const detail = confirming || notices.has(row.id) || shownIds.has(row.id);
          const rows = tui.terminal.rows;
          return Math.max(1, rows - (rows >= 9 ? 7 : 2) - (detail && rows >= 5 ? 1 : 0));
        };
        const tools = (row: AgentRow) => (conversationEntries(row) ?? []).filter(entry => entry.kind === "tool");
        const linesFor = (row: AgentRow, offsets?: Map<string, number>) => conversationLines(row, viewWidth, selectedTools.get(row.id) ?? 0, expandedTools.get(row.id) ?? new Set(), theme, offsets);
        return {
          invalidate() {},
          dispose() { refreshView = undefined; },
          render(width: number) {
            const padding = paddingFor(width);
            const inset = spaces(padding);
            width = Math.max(0, width - 2 * padding);
            viewWidth = width;
            const pad = (lines: string[]) => lines.map(line => inset + line + inset);
            const allRows = list();
            const rows = allRows;
            inspectionAnimating = false;
            if (selectedId) {
              const index = rows.findIndex(row => row.id === selectedId);
              if (index >= 0) selected = index;
            }
            selected = Math.max(0, Math.min(selected, rows.length - 1));
            selectedId = rows[selected]?.id;
            const height = Math.max(1, tui.terminal.rows - 4);
            if (conversation) {
              const row = allRows.find(item => item.id === conversation);
              if (!row) return pad([clip("Agent no longer available · Esc main", width)]);
              if (composer) { const notice = notices.get(row.id); return pad([clip(`Steer ${row.role} · Enter queue · Esc main`, width), ...composer.render(width), ...(notice ? [clip(notice, width)] : [])].slice(0, Math.max(0, tui.terminal.rows))); }
              const lines = linesFor(row);
              const max = Math.max(0, lines.length - bodyHeight(row));
              const offset = Math.min(offsets.get(row.id) ?? max, max);
              if (offsets.has(row.id)) offsets.set(row.id, offset);
              const queuedVersion = queuedAt.get(row.id);
              if (queuedVersion !== undefined && (row.status !== "running" || (row.userMessages ?? 0) !== queuedVersion)) { notices.delete(row.id); queuedAt.delete(row.id); }
              const notice = confirming ? "y confirm · n/Esc back" : shownIds.has(row.id) ? notices.get(row.id) : notices.get(row.id)?.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "worker");
              inspectionAnimating = row.status === "running" && width > 0;
              const stats = row.startedAt === undefined ? "" : ` · ${duration(row)} · ↑${count(row.input)} ↓${count(row.output)}`;
              const failure = tools(row).some(tool => tool.state === "error") ? " · tool failed" : "";
              const left = clean(`${activityIcon(row, frame)} ${row.role} · ${row.status}`) + failure;
              const model = modelLabel(row);
              const right = model && visibleWidth(left) + 2 + visibleWidth(model + stats) <= width ? model + stats : stats;
              const header = visibleWidth(left + right) + 2 <= width ? left + spaces(width - visibleWidth(left + right)) + right : clip(left + stats, width);
              const detail = notice ?? (shownIds.has(row.id) ? `Worker ID: ${row.id}${row.dispatchId ? ` · Job ID: ${row.dispatchId}` : ""}` : "");
              const footer = `Esc main · ↑↓ scroll${tools(row).length ? " · Tab tool · Enter expand" : ""}${steer && row.status === "running" && row.steerReady ? " · s steer" : ""}${live(row) ? " · x cancel" : ""} · i IDs`;
              const color = (name: string, text: string) => theme?.fg ? theme.fg(name, text) : text;
              const top = confirming ? color("error", clip("y confirm n/Esc back" + failure, width)) :
                right && visibleWidth(left + right) + 2 <= width
                  ? color("accent", left) + spaces(width - visibleWidth(left + right)) + color("dim", right)
                  : color("accent", header);
              const spacious = tui.terminal.rows >= 9;
              const rule = color("dim", "─".repeat(width));
              const extra = detail && tui.terminal.rows >= 5 ? [color("dim", clip(detail, width))] : [];
              return pad([top, ...(spacious ? [rule, ""] : []), ...lines.slice(offset, offset + bodyHeight(row)), ...extra, ...(spacious ? [rule] : []), color("dim", clip(confirming ? "y confirm n/Esc" : footer, width)), ...(spacious ? [rule, ""] : [])].slice(0, Math.max(0, tui.terminal.rows)));
            }
            const heading = confirming ? "y confirm · n/Esc back" : "Agents · ↑↓ select · Enter open · x cancel · Esc return";
            const start = Math.max(0, Math.min(selected - height + 1, rows.length - height));
            const visibleRows = rows.slice(start, start + height);
            inspectionAnimating = width > 2 && visibleRows.some(row => row.status === "running");
            const color = (name: string, text: string) => theme?.fg ? theme.fg(name, text) : text;
            return pad([clip(heading, width), ...(rows.length ? visibleRows.map((row, i) => `${start + i === selected ? ">" : " "} ${summary(row, frame, Math.max(0, width - 2), color)}`) : [clip("No agents in this session", width)])]);
          },
          handleInput(data: string) {
            const allRows = list();
            const rows = allRows;
            if (selectedId) {
              const index = rows.findIndex(row => row.id === selectedId);
              if (index >= 0) selected = index;
              else selected = Math.max(0, Math.min(selected, rows.length - 1));
            }
            if (composer && conversation) {
              const input = composer;
              input.handleInput(data);
              const safeValue = clean(input.getValue());
              if (safeValue !== input.getValue()) input.setValue(safeValue);
              drafts.set(conversation, safeValue);
            } else if (confirming) {
              if ((data === "y" || data === "Y") && viewWidth >= 1 && tui.terminal.rows >= 1) { const row = rows.find(item => item.id === confirming); if (row && live(row)) cancel(row.id); confirming = undefined; }
              else if (data === "n" || matchesKey(data, "escape")) confirming = undefined;
            } else if (matchesKey(data, "escape")) {
              done();
            } else if (conversation) {
              const row = allRows.find(item => item.id === conversation);
              if (row && data === "i") {
                if (shownIds.has(row.id)) shownIds.delete(row.id); else shownIds.add(row.id);
              } else if (row && data === "x" && live(row)) confirming = row.id;
              else if (row && matchesKey(data, "tab") && tools(row).length) {
                selectedTools.set(row.id, ((selectedTools.get(row.id) ?? 0) + 1) % tools(row).length);
                const positions = new Map<string, number>();
                linesFor(row, positions);
                const index = positions.get(tools(row)[selectedTools.get(row.id) ?? 0].id) ?? -1;
                if (index >= 0) offsets.set(row.id, Math.max(0, index - Math.floor(bodyHeight(row) / 2)));
              } else if (row && matchesKey(data, "enter") && tools(row).length) {
                const tool = tools(row)[selectedTools.get(row.id) ?? 0];
                if (tool?.kind === "tool") {
                  const expanded = expandedTools.get(row.id) ?? new Set<string>();
                  if (expanded.has(tool.id)) expanded.delete(tool.id); else expanded.add(tool.id);
                  expandedTools.set(row.id, expanded);
                  const positions = new Map<string, number>();
                  linesFor(row, positions);
                  const index = positions.get(tool.id);
                  if (index !== undefined) offsets.set(row.id, Math.max(0, index - Math.floor(bodyHeight(row) / 2)));
                }
              } else if (row && data === "s" && steer && row.status === "running" && row.steerReady) {
                const id = row.id;
                const input = new Input();
                input.focused = true;
                input.setValue(drafts.get(id) ?? "");
                input.onEscape = () => { drafts.set(id, input.getValue()); composer = undefined; done(); };
                input.onSubmit = (message) => {
                  if (sending.has(id)) return;
                  if (!message.trim()) { notices.set(id, "Enter a message to queue."); return; }
                  sending.add(id);
                  queuedAt.delete(id);
                  notices.set(id, "Queueing…");
                  const currentSession = session;
                  const userMessages = row.userMessages ?? 0;
                  void Promise.resolve().then(() => steer(id, message)).then(result => {
                    if (session !== currentSession) return;
                    if (drafts.get(id) === message) drafts.delete(id);
                    if (result.includes("steering queued;")) {
                      if (row.status === "running" && (row.userMessages ?? 0) === userMessages) {
                        notices.set(id, "Steering queued · after current tool calls");
                        queuedAt.set(id, userMessages);
                      } else notices.delete(id);
                    } else notices.set(id, result.replace(/^Worker [^:]+: /, ""));
                    if (composer === input) { input.setValue(""); composer = undefined; }
                  }, error => {
                    if (session !== currentSession) return;
                    notices.set(id, `Could not queue: ${error instanceof Error ? error.message : String(error)}`);
                  }).finally(() => { if (session === currentSession) { sending.delete(id); refreshView?.(); } });
                };
                composer = input;
              } else if (row && (matchesKey(data, "up") || matchesKey(data, "down"))) {
                const max = Math.max(0, linesFor(row).length - bodyHeight(row));
                const next = Math.max(0, Math.min(max, (offsets.get(row.id) ?? max) + (matchesKey(data, "up") ? -1 : 1)));
                if (next === max) offsets.delete(row.id); else offsets.set(row.id, next);
              }
            } else if (matchesKey(data, "up") || matchesKey(data, "down")) {
              selected = Math.max(0, Math.min(rows.length - 1, selected + (matchesKey(data, "up") ? -1 : 1))); selectedId = rows[selected]?.id;
            } else if (matchesKey(data, "enter") && rows[selected]) conversation = rows[selected].id;
            else if (data === "x" && rows[selected] && live(rows[selected])) confirming = rows[selected].id;
            tui.requestRender();
          },
        };
      });
    } finally { open = false; refreshView = undefined; refreshWidget?.(); }
  }
}
