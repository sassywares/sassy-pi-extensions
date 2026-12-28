import { expect, mock, test } from "bun:test";

mock.module("@earendil-works/pi-ai", () => ({ uuidv7: () => "fixture-id" }));
mock.module("@earendil-works/pi-coding-agent", () => ({
 BorderedLoader: class { signal = new AbortController().signal; onAbort = () => {}; },
 convertToLlm: (messages: unknown) => messages,
 serializeConversation: () => "fixture conversation",
}));

const { default: handoff } = await import("../extensions/handoff.ts");

// The mocked completion checks input instructions and the editable, non-submitting flow only;
// it cannot verify live model adherence for one-phase, remaining-work, ambiguous, or skill-unavailable outcomes.
test("handoff sends conditional phase guidance and seeds the edited prompt without submitting", async () => {
 let handler: any;
 handoff({ registerCommand: (_name: string, command: any) => { handler = command.handler; } } as any);
 let request: any;
 let seeded = "";
 let parent = "";
 let notifications: string[] = [];
 const notify = (text: string) => notifications.push(text);
 const ctx = {
  mode: "tui", model: { id: "fixture" },
  sessionManager: { getBranch: () => [{ type: "message", message: { role: "user", content: "hello" } }], getSessionFile: () => "old-session" },
  modelRegistry: { complete: async (_model: unknown, input: unknown) => { request = input; return { content: [{ type: "text", text: "generated" }] }; } },
  ui: {
   notify,
   custom: (factory: any) => new Promise((resolve) => { factory({}, {}, {}, resolve); }),
   editor: async (_title: string, text: string) => { expect(text).toBe("generated"); return "user edited prompt"; },
  },
  newSession: async (options: any) => {
   parent = options.parentSession;
   await options.withSession({ ui: { setEditorText: (text: string) => { seeded = text; }, notify } });
   return { cancelled: false };
  },
 };
 await handler("  plan.md phase 2 only  ", ctx);
 expect(request.messages[0].content[0].text).toContain("plan.md phase 2 only");
 expect(request.systemPrompt).toContain("/skill:sassy-work <plan> mode:phase phase:<n>");
 expect(request.systemPrompt).toContain("only if sassy-work is available in the target session");
 expect(request.systemPrompt).toContain("explicitly requests remaining work");
 expect(request.systemPrompt).toContain("scope is ambiguous");
 expect(request.systemPrompt).toContain("standalone instruction");
 expect(request.systemPrompt).toContain("Do not submit or execute anything automatically");
 expect(parent).toBe("old-session");
 expect(seeded).toBe("user edited prompt");
 expect(notifications).toContain("Handoff ready. Submit when ready.");
});
