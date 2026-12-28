const fs = require("node:fs");
const path = require("node:path");
const task = process.argv.find(x => x.startsWith("Task: ")).slice(6);
const name = task.split(" ")[0];
if (name === "detached") {
  const { spawn } = require("node:child_process");
  const child = spawn(process.execPath, ["-e", `process.on('SIGTERM', () => {}); require('fs').writeFileSync(${JSON.stringify(path.join(process.cwd(), name + ".pid"))}, String(process.pid)); setInterval(() => {}, 1000)`], { detached: true, stdio: "ignore" });
  child.unref();
}
fs.writeFileSync(path.join(process.cwd(), name + ".started"), task);
const timer = setInterval(() => {
  if (!fs.existsSync(path.join(process.cwd(), name + ".release"))) return;
  clearInterval(timer);
  console.log(JSON.stringify({type:"message_end",message:{role:"assistant",content:[{type:"text",text:"output-" + name}],stopReason:name.startsWith("fail") ? "error" : "stop",errorMessage:name.startsWith("fail") ? "fixture failure" : undefined}}));
  process.exit(0);
}, 10);
