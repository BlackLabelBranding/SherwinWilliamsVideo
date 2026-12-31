// Check only the local review attestation.
const env = process.env;
const agent = ["BL_AI_BUILD","CODEX_THREAD_ID","CODEX_CI","CODEX_SANDBOX","CODEX_SANDBOX_NETWORK_DISABLED","CODEX_HOME","CLAUDECODE","CLAUDE_CODE_ENTRYPOINT","CURSOR_AGENT","GEMINI_CLI","COPILOT_AGENT","GITHUB_COPILOT_AGENT","AI_AGENT","BL_REVIEWED_HEAD"].some(k=>Boolean(env[k]));
if (agent || process.argv.includes("--check")) {
  const head = require("node:child_process").execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();
  if (head !== env.BL_REVIEWED_HEAD) throw Error("Current build review required. Read AGENTS.md.");
}
