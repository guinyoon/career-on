import { z } from "zod";
import type { RemoteDebateCommand } from "./role-task-api.js";

const responseSchema = z.object({ result: z.record(z.string(), z.unknown()) }).strict();

/** Authenticated HTTPS command client for the dedicated GUINYOON bot server. */
export class RoleTaskDebateCommandClient {
  private readonly endpoint: URL;
  constructor(private readonly token: string, private readonly workerId: string, coordinatorUrl: string, private readonly fetcher: typeof fetch = fetch) {
    this.endpoint = new URL(coordinatorUrl);
    if (this.endpoint.protocol !== "https:" || this.endpoint.username || this.endpoint.password || this.endpoint.search || this.endpoint.hash
      || !token || token.length < 24 || token.length > 4096 || !/^[A-Za-z0-9._:-]{1,120}$/u.test(workerId)) {
      throw new Error("invalid_remote_debate_configuration");
    }
    this.endpoint.pathname = `${this.endpoint.pathname.replace(/\/$/u, "")}/v1/role-tasks/debate`;
  }

  async execute(command: RemoteDebateCommand, signal?: AbortSignal): Promise<Record<string, unknown>> {
    const response = await this.fetcher(this.endpoint, { method: "POST",
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify({ ...command, workerId: this.workerId }),
      signal: AbortSignal.any([signal ?? new AbortController().signal, AbortSignal.timeout(15_000)]),
    });
    const body = await response.json().catch(() => undefined);
    if (!response.ok) throw new Error(`remote_debate_http_${response.status}`);
    const parsed = responseSchema.safeParse(body);
    if (!parsed.success) throw new Error("invalid_remote_debate_response");
    return parsed.data.result;
  }
}
