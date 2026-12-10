import { spawn } from "node:child_process";
import { lstatSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const MAX_ENTRY_BYTES = 180_000;
const MAX_STDOUT_BYTES = 400_000;
const POWERSHELL_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [System.IO.Compression.ZipFile]::OpenRead($env:GUINYOON_PLAN_ZIP_PATH)
try {
  $index = 0
  foreach ($name in @('기획.md', '기획-lite.md')) {
    $entry = $archive.GetEntry($name)
    if ($null -eq $entry -or $entry.Length -lt 1 -or $entry.Length -gt 180000) { throw 'planning brief entry invalid' }
    $stream = $entry.Open()
    try {
      $memory = [System.IO.MemoryStream]::new()
      try {
        $stream.CopyTo($memory)
        if ($memory.Length -gt 180000) { throw 'planning brief size exceeded' }
        $encoded = [Convert]::ToBase64String($memory.ToArray())
        if ($index -eq 0) { [Console]::Out.WriteLine('MASTER:' + $encoded) }
        else { [Console]::Out.WriteLine('LITE:' + $encoded) }
        $index++
      } finally { $memory.Dispose() }
    } finally { $stream.Dispose() }
  }
} finally { $archive.Dispose() }
`;

export interface PlanningBrief {
  master: string;
  lite: string;
  sourcePath: string;
}

/** Reads the founder supplied planning ZIP without extracting or modifying it. */
export async function readPlanningBrief(signal?: AbortSignal): Promise<PlanningBrief> {
  if (process.platform !== "win32") throw new Error("planning_brief_windows_reader_required");
  const configured = process.env.GUINYOON_PLANNING_BRIEF_ZIP?.trim();
  const sourcePath = resolve(configured || join(homedir(), "Downloads", "기획-v4.1.zip"));
  try {
    const info = lstatSync(sourcePath);
    if (!info.isFile() || info.isSymbolicLink()) throw new Error();
  } catch { throw new Error("planning_brief_not_found"); }

  const child = spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", POWERSHELL_SCRIPT], {
    cwd: process.cwd(),
    env: { ...process.env, GUINYOON_PLAN_ZIP_PATH: sourcePath },
    windowsHide: true,
    shell: false,
    stdio: ["ignore", "pipe", "pipe"],
  });
  return new Promise((resolveResult, reject) => {
    let stdout = "";
    let stderrBytes = 0;
    let finished = false;
    const finish = (error?: Error, result?: PlanningBrief) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      error ? reject(error) : resolveResult(result!);
    };
    const abort = () => { child.kill(); finish(new Error("planning_brief_read_cancelled")); };
    const timer = setTimeout(() => { child.kill(); finish(new Error("planning_brief_read_timeout")); }, 15_000);
    signal?.addEventListener("abort", abort, { once: true });
    child.stdout.on("data", (chunk: Buffer) => {
      if (Buffer.byteLength(stdout) + chunk.length > MAX_STDOUT_BYTES) { child.kill(); finish(new Error("planning_brief_size_exceeded")); return; }
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderrBytes += chunk.length;
      if (stderrBytes > 16_000) { child.kill(); finish(new Error("planning_brief_reader_output_exceeded")); }
    });
    child.on("error", () => finish(new Error("planning_brief_reader_unavailable")));
    child.on("close", (code) => {
      if (finished) return;
      if (signal?.aborted) { finish(new Error("planning_brief_read_cancelled")); return; }
      if (code !== 0) { finish(new Error("planning_brief_read_failed")); return; }
      try {
        const entries = new Map<string, string>();
        for (const line of stdout.trim().split(/\r?\n/u)) {
          const separator = line.indexOf(":");
          if (separator < 1) throw new Error();
          const label = line.slice(0, separator);
          const name = label === "MASTER" ? "기획.md" : label === "LITE" ? "기획-lite.md" : undefined;
          if (!name || entries.has(name)) throw new Error();
          const bytes = Buffer.from(line.slice(separator + 1), "base64");
          if (bytes.length < 1 || bytes.length > MAX_ENTRY_BYTES) throw new Error();
          entries.set(name, new TextDecoder("utf-8", { fatal: true }).decode(bytes));
        }
        const master = entries.get("기획.md");
        const lite = entries.get("기획-lite.md");
        if (!master?.startsWith("# 기획.md") || !master.includes("v4.1") || !lite?.startsWith("# 기획-lite.md") || !lite.includes("v4.1")) throw new Error();
        finish(undefined, { master, lite, sourcePath });
      } catch { finish(new Error("planning_brief_invalid")); }
    });
  });
}
