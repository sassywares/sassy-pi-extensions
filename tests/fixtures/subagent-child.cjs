const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");

const rpc = process.argv.includes("rpc");
const emit = event => console.log(JSON.stringify(event));
let name, timer, running = false;
const steers = [];
const file = suffix => path.join(process.cwd(), name + suffix);

function start(task) {
  name = task.split(" ")[0];
  running = true;
  if (name === "pinkshift" || name === "ordinary") {
    fs.writeFileSync(file(".launch"), JSON.stringify({ args: process.argv.slice(2), context: process.env.PINKSHIFT_DELEGATION_CONTEXT }));
  }
  if (name === "pinkshift") {
    emit({ type: "message_start", message: { role: "assistant", provider: "fixture", model: "small", thinkingLevel: "off" } });
  }
  if (name === "detached") {
    const { spawn } = require("node:child_process");
    const child = spawn(process.execPath, ["-e", `process.on('SIGTERM', () => {}); require('fs').writeFileSync(${JSON.stringify(path.join(process.cwd(), name + ".pid"))}, String(process.pid)); setInterval(() => {}, 1000)`], { detached: true, stdio: "ignore" });
    child.unref();
  }
  if (rpc) emit({ type: "agent_start" });
  if (name === "reported-model") emit({ type: "message_start", message: { role: "assistant", model: "Child-Model-Suffix" } });
  // A barrier task holds a simulated tool open until its ordinary release key.
  if (rpc && name.startsWith("barrier")) {
    emit({ type: "tool_execution_start", toolCallId: "fixture-tool", toolName: "fixture", args: {} });
  }
  fs.writeFileSync(file(".started"), task);
  timer = setInterval(() => {
    if (!fs.existsSync(file(".release"))) return;
    clearInterval(timer);
    if (rpc && name.startsWith("barrier")) {
      emit({ type: "tool_execution_end", toolCallId: "fixture-tool", toolName: "fixture", result: { content: [{ type: "text", text: "released" }] }, isError: false });
    }
    if (name === "post-start-failure") { running = false; emit({ type: "agent_settled", aborted: false }); return; }
    emit({type:"message_end",message:{role:"assistant",content:[{type:"text",text:"first-" + name}],usage:{input:10,output:3}}});
    const output = "output-" + name + (name.startsWith("barrier") && steers.length ? " " + steers.join(" ") : "");
    emit({type:"message_update",assistantMessageEvent:{type:"text_delta",delta:output}});
    const message = {role:"assistant",content:[{type:"text",text:output}],usage:{input:5,output:2},stopReason:name.startsWith("fail") ? "error" : "stop",errorMessage:name.startsWith("fail") ? "fixture failure" : undefined};
    emit({type:"message_end",message});
    running = false;
    if (rpc) {
      emit({ type: "agent_end", messages: [message] });
      emit({ type: "agent_settled", aborted: false });
    } else process.exit(0);
  }, 10);
}

if (!rpc) {
  const arg = process.argv.find(x => x.startsWith("Task: "));
  start(arg.slice(6));
} else {
  const input = readline.createInterface({ input: process.stdin });
  const respond = (command, data) => emit({ id: command.id, type: "response", command: command.type, success: true, ...(data === undefined ? {} : { data }) });
  input.on("line", line => {
    let command;
    try { command = JSON.parse(line); } catch { return; }
    if (command.type === "prompt") {
      if (running || name) {
        emit({ id: command.id, type: "response", command: command.type, success: false, error: "Already running" });
        return;
      }
      const task = command.message.startsWith("Task: ") ? command.message.slice(6) : command.message;
      if (task.startsWith("barrier-delayed")) { start(task); setTimeout(() => respond(command, { disposition: "started" }), 300); }
      else { respond(command, { disposition: "started" }); start(task); }
    } else if (command.type === "steer") {
      steers.push(command.message);
      if (name) fs.writeFileSync(file(".steers"), JSON.stringify(steers));
      respond(command, { disposition: "queued" });
    } else if (command.type === "abort") {
      respond(command);
      if (running) {
        clearInterval(timer);
        running = false;
        emit({ type: "agent_end", messages: [] });
        emit({ type: "agent_settled", aborted: true });
      }
    } else {
      emit({ id: command.id, type: "response", command: command.type, success: false, error: "Unknown command: " + command.type });
    }
  });
  input.on("close", () => {
    clearInterval(timer);
    if (name !== "pinkshift") process.exit(0);
    fs.writeFileSync(file(".eof"), "");
    setInterval(() => { if (fs.existsSync(file(".exit"))) process.exit(0); }, 10);
  });
}
