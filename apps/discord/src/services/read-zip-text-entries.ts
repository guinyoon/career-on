import { lstatSync } from "node:fs";
import { spawn } from "node:child_process";

const MAX_ARCHIVE_BYTES = 50_000_000;
const MAX_ENTRY_BYTES = 180_000;
const MAX_STDOUT_BYTES = 500_000;
const PYTHON_SCRIPT = String.raw`
import base64, json, sys, zipfile
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
path = sys.argv[1]
names = json.loads(sys.argv[2])
with zipfile.ZipFile(path, "r") as archive:
    entries = archive.infolist()
    if len(entries) > 256:
        raise ValueError("archive_entry_limit")
    for name in names:
        matches = [entry for entry in entries if entry.filename == name]
        if len(matches) != 1 or matches[0].file_size < 1 or matches[0].file_size > 180000:
            raise ValueError("archive_entry_invalid")
        data = archive.read(matches[0])
        data.decode("utf-8", errors="strict")
        print(name + ":" + base64.b64encode(data).decode("ascii"))
`;

export async function readZipTextEntries(
  archivePath: string,
  names: readonly string[],
  signal?: AbortSignal,
): Promise<Map<string, string>> {
  try {
    const info = lstatSync(archivePath);
    if (!info.isFile() || info.isSymbolicLink() || info.size > MAX_ARCHIVE_BYTES) throw new Error();
  } catch { throw new Error("brief_archive_not_found"); }

  const executable = process.platform === "win32" ? "py.exe" : "python3";
  const args = process.platform === "win32"
    ? ["-3", "-c", PYTHON_SCRIPT, archivePath, JSON.stringify(names)]
    : ["-c", PYTHON_SCRIPT, archivePath, JSON.stringify(names)];
  const child = spawn(executable, args, { cwd: process.cwd(), env: { ...process.env, PYTHONIOENCODING: "utf-8" }, windowsHide: true, shell: false, stdio: ["ignore", "pipe", "pipe"] });
  return await new Promise((resolveResult, rejectResult) => {
    let stdout = "";
    let stderrBytes = 0;
    let settled = false;
    const finish = (error?: Error, result?: Map<string, string>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      error ? rejectResult(error) : resolveResult(result!);
    };
    const abort = () => { child.kill(); finish(new Error("brief_archive_read_cancelled")); };
    const timer = setTimeout(() => { child.kill(); finish(new Error("brief_archive_read_timeout")); }, 15_000);
    signal?.addEventListener("abort", abort, { once: true });
    child.stdout.on("data", (chunk: Buffer) => {
      if (Buffer.byteLength(stdout) + chunk.length > MAX_STDOUT_BYTES) { child.kill(); finish(new Error("brief_archive_output_limit")); return; }
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderrBytes += chunk.length;
      if (stderrBytes > 16_000) { child.kill(); finish(new Error("brief_archive_reader_output_limit")); }
    });
    child.on("error", () => finish(new Error("brief_archive_reader_unavailable")));
    child.on("close", (code) => {
      if (settled) return;
      if (signal?.aborted) { finish(new Error("brief_archive_read_cancelled")); return; }
      if (code !== 0) { finish(new Error("brief_archive_read_failed")); return; }
      try {
        const result = new Map<string, string>();
        for (const line of stdout.trim().split(/\r?\n/u)) {
          const separator = line.indexOf(":");
          if (separator < 1) throw new Error();
          const name = line.slice(0, separator);
          if (!names.includes(name) || result.has(name)) throw new Error();
          const bytes = Buffer.from(line.slice(separator + 1), "base64");
          if (bytes.length < 1 || bytes.length > MAX_ENTRY_BYTES) throw new Error();
          result.set(name, new TextDecoder("utf-8", { fatal: true }).decode(bytes));
        }
        if (result.size !== names.length) throw new Error();
        finish(undefined, result);
      } catch { finish(new Error("brief_archive_invalid")); }
    });
  });
}
