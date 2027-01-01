import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { SMOKE_TOOLS } from "../src/smoke.js";

const root = fileURLToPath(new URL("..", import.meta.url));

function runConfig(args: string[], extraEnv: NodeJS.ProcessEnv) {
  return spawnSync(process.execPath, ["--import", "tsx", "src/index.ts", ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, TYPESAFE_API_KEY: "", ...extraEnv },
  });
}

test("config set-key writes the store and status never prints the key", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-jev-cli-"));
  const set = runConfig(["config", "set-key", "sk-cli-secret"], { MCP_JEV_CONFIG: dir });
  assert.equal(set.status, 0, set.stderr);
  assert.ok(!set.stdout.includes("sk-cli-secret"));
  assert.ok(fs.existsSync(path.join(dir, ".env")));

  const status = runConfig(["config", "status"], { MCP_JEV_CONFIG: dir });
  assert.equal(status.status, 0, status.stderr);
  const body = JSON.parse(status.stdout) as { api_key_set: boolean; api_key_source: string };
  assert.equal(body.api_key_set, true);
  assert.ok(!status.stdout.includes("sk-cli-secret"));
});

test("config path prints the override directory", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-jev-path-"));
  const result = runConfig(["config", "path"], { MCP_JEV_CONFIG: dir });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), dir);
});

test("help lists doctor, dogfood, scan, urlcheck, smoke, and help", () => {
  const result = runConfig(["help"], {});
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /mcp_jev doctor/);
  assert.match(result.stdout, /mcp_jev dogfood/);
  assert.match(result.stdout, /mcp_jev scan/);
  assert.match(result.stdout, /mcp_jev urlcheck/);
  assert.match(result.stdout, /mcp_jev smoke/);
  assert.match(result.stdout, /mcp_jev help/);
  assert.match(result.stdout, /Antigravity\/fx/);
});

test("hosts print includes fx stdio command array and MCP_JEV_HOME, never the key", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-jev-cli-fx-print-"));
  const configDir = path.join(home, ".mcp_jev");
  const printed = runConfig(["hosts", "print"], {
    HOME: home,
    MCP_JEV_HOME: configDir,
    TYPESAFE_API_KEY: "sk-cli-fx-secret",
  });
  assert.equal(printed.status, 0, printed.stderr);
  assert.match(printed.stdout, /=== fx/);
  assert.match(printed.stdout, /"type": "stdio"/);
  assert.match(printed.stdout, /"command": \[/);
  assert.match(printed.stdout, /"MCP_JEV_HOME":/);
  assert.ok(!printed.stdout.includes("sk-cli-fx-secret"));
  assert.doesNotMatch(printed.stdout, /"TYPESAFE_API_KEY"/);
});

test("hosts write fx merges ~/.fx/mcp.json without the key", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-jev-cli-fx-write-"));
  const configDir = path.join(home, ".mcp_jev");
  fs.mkdirSync(path.join(home, ".fx"), { recursive: true });
  fs.writeFileSync(
    path.join(home, ".fx", "mcp.json"),
    JSON.stringify({ mcpServers: { keep: { type: "http", url: "https://example.test/mcp" } } }, null, 2),
  );
  const written = runConfig(["hosts", "write", "fx"], {
    HOME: home,
    MCP_JEV_HOME: configDir,
    TYPESAFE_API_KEY: "sk-cli-fx-write",
  });
  assert.equal(written.status, 0, written.stdout + written.stderr);
  const body = JSON.parse(fs.readFileSync(path.join(home, ".fx", "mcp.json"), "utf8")) as {
    mcpServers: Record<string, { url?: string; type?: string; command?: string[]; env?: Record<string, string> }>;
  };
  assert.equal(body.mcpServers.keep.url, "https://example.test/mcp");
  assert.equal(body.mcpServers.mcp_jev.type, "stdio");
  assert.ok(Array.isArray(body.mcpServers.mcp_jev.command));
  assert.equal(body.mcpServers.mcp_jev.env?.MCP_JEV_HOME, configDir);
  const raw = fs.readFileSync(path.join(home, ".fx", "mcp.json"), "utf8");
  assert.ok(!raw.includes("sk-cli-fx-write"));
  assert.ok(!written.stdout.includes("sk-cli-fx-write"));
});

test("smoke CLI via index.ts prints ok and does not call TypeSafe", () => {
  const result = runConfig(["smoke"], { TYPESAFE_API_KEY: "sk-must-not-be-used" });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /mcp_jev smoke: ok/);
  assert.match(result.stdout, new RegExp(`tools: ${SMOKE_TOOLS.join(", ")}`));
  assert.match(result.stdout, /code_audit/);
  assert.ok(!result.stdout.includes("sk-must-not-be-used"));
  assert.ok(!result.stderr.includes("sk-must-not-be-used"));
});

test("smoke runs initialize, tools/list, ping, list_packs without TypeSafe", async () => {
  const { runSmoke, formatSmokeResult } = await import("../src/smoke.js");
  const result = await runSmoke({
    command: process.execPath,
    args: ["--import", "tsx", "src/index.ts"],
    cwd: root,
  });
  assert.equal(result.ok, true);
  assert.equal(result.server, "mcp_jev");
  assert.deepEqual(result.tools, [...SMOKE_TOOLS]);
  assert.ok(result.packs.includes("code_audit"));
  assert.ok(result.packs.includes("review_diff"));
  const text = formatSmokeResult(result);
  assert.match(text, /mcp_jev smoke: ok/);
  assert.ok(!text.includes("TYPESAFE_API_KEY"));
});
