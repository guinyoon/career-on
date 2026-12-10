import { z } from "zod";

/** Per-request provider choice. It never changes an employee's saved account or the GPT default. */
export const modelSelectionSchema = z.object({
  provider: z.enum(["guinyoon-gpt", "codex", "custom"]),
  modelId: z.string().trim().min(1).max(100).optional(),
}).strict().superRefine((value, context) => {
  if (value.provider === "custom" && !value.modelId) {
    context.addIssue({ code: "custom", message: "custom_model_id_required", path: ["modelId"] });
  }
  if (value.provider === "codex" && value.modelId) {
    context.addIssue({ code: "custom", message: "model_id_only_for_custom_provider", path: ["modelId"] });
  }
});

export type ModelSelection = z.infer<typeof modelSelectionSchema>;
export type ModelRouteStatus = "available" | "not_connected";

export interface ModelRouteCatalog {
  default: ModelSelection;
  routes: Array<ModelSelection & { label: string; status: ModelRouteStatus; description: string }>;
}

/** Adapter boundary for GUINYOON's existing GPT program and separately connected providers. */
export interface ModelRequestRouter {
  catalog(input: { bot: "iseol" | "guinyoon"; userId: string }): Promise<ModelRouteCatalog>;
  submit(input: {
    bot: "iseol" | "guinyoon";
    userId: string;
    requestId: string;
    content: string;
    selection: ModelSelection;
  }): Promise<{ status: "accepted"; route: ModelSelection; message: string }>;
}

export class ModelRouteUnavailableError extends Error {
  constructor(readonly reason: "provider_not_connected" | "unknown_model" | "request_timeout") {
    super(reason);
    this.name = "ModelRouteUnavailableError";
  }
}

/** Defaults to the GUINYOON GPT program. The GPT and Codex adapters are injected by the host app. */
export class InHouseModelRequestRouter implements ModelRequestRouter {
  private readonly timeoutMs: number;

  constructor(private readonly options: {
    gpt: (input: { bot: "iseol" | "guinyoon"; userId: string; requestId: string; content: string; accountRef: string; modelId: string; signal: AbortSignal }) => Promise<string>;
    botAccounts?: Partial<Record<"iseol" | "guinyoon", { accountRef: string; modelId: string }>>;
    /** May be a callback because the owner can connect a profile after startup. */
    gptConnected?: boolean | ((input: { bot: "iseol" | "guinyoon"; userId: string; accountRef: string }) => boolean);
    codex?: (input: { bot: "iseol" | "guinyoon"; userId: string; requestId: string; content: string; signal: AbortSignal }) => Promise<string>;
    custom?: (input: { bot: "iseol" | "guinyoon"; userId: string; requestId: string; content: string; modelId: string; accountRef?: string; signal: AbortSignal }) => Promise<string>;
    listCustomModels?: (input: { bot: "iseol" | "guinyoon"; userId: string; signal: AbortSignal }) => Promise<string[]>;
    timeoutMs?: number;
  }) {
    const timeoutMs = options.timeoutMs ?? 90_000;
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 120_000) {
      throw new Error("invalid_model_request_timeout");
    }
    this.timeoutMs = timeoutMs;
  }

  async catalog(input: { bot: "iseol" | "guinyoon"; userId: string }): Promise<ModelRouteCatalog> {
    return withRequestTimeout(this.timeoutMs, async (signal) => {
      const customModels = await this.options.listCustomModels?.({ ...input, signal }) ?? [];
      const account = this.options.botAccounts?.[input.bot];
      const connected = account ? this.isGptConnected({ ...input, accountRef: account.accountRef }) : false;
      return {
        default: { provider: "guinyoon-gpt", modelId: account?.modelId ?? "gpt-default" },
        routes: [
          { provider: "guinyoon-gpt", modelId: account?.modelId ?? "gpt-default", label: "GPT · GUINYOON 프로그램", status: connected ? "available" : "not_connected", description: "기본 모델. 연결된 봇별 GPT 프로필을 사용합니다." },
          { provider: "codex", label: "Codex", status: this.options.codex ? "available" : "not_connected", description: "개발 작업용 별도 Codex 연결." },
          ...customModels.map((modelId) => ({
            provider: "custom" as const, modelId, label: modelId, status: this.options.custom ? "available" as const : "not_connected" as const,
            description: "사용자가 추가한 모델 연결.",
          })),
        ],
      };
    });
  }

  async submit(input: { bot: "iseol" | "guinyoon"; userId: string; requestId: string; content: string; selection: ModelSelection }) {
    const parsed = modelSelectionSchema.parse(input.selection);
    const output = await withRequestTimeout(this.timeoutMs, async (signal) => {
      if (parsed.provider === "guinyoon-gpt") {
        const account = this.options.botAccounts?.[input.bot];
        if (parsed.modelId && parsed.modelId !== (account?.modelId ?? "gpt-default")) {
          throw new ModelRouteUnavailableError("unknown_model");
        }
        if (!account || !this.isGptConnected({ bot: input.bot, userId: input.userId, accountRef: account.accountRef })) throw new ModelRouteUnavailableError("provider_not_connected");
        return this.options.gpt({ ...input, ...account, signal });
      }
      if (parsed.provider === "codex") {
        if (!this.options.codex) throw new ModelRouteUnavailableError("provider_not_connected");
        return this.options.codex({ ...input, signal });
      }
      const customModels = await this.options.listCustomModels?.({ bot: input.bot, userId: input.userId, signal }) ?? [];
      if (!customModels.includes(parsed.modelId!)) throw new ModelRouteUnavailableError("unknown_model");
      if (!this.options.custom) throw new ModelRouteUnavailableError("provider_not_connected");
      const account = this.options.botAccounts?.[input.bot];
      if (account && !this.isGptConnected({ bot: input.bot, userId: input.userId, accountRef: account.accountRef })) {
        throw new ModelRouteUnavailableError("provider_not_connected");
      }
      return this.options.custom({ ...input, modelId: parsed.modelId!, ...(account ? { accountRef: account.accountRef } : {}), signal });
    });
    return { status: "accepted" as const, route: parsed, message: output };
  }

  private isGptConnected(input: { bot: "iseol" | "guinyoon"; userId: string; accountRef: string }): boolean {
    return typeof this.options.gptConnected === "function"
      ? this.options.gptConnected(input)
      : this.options.gptConnected === true;
  }
}

async function withRequestTimeout<T>(timeoutMs: number, operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new ModelRouteUnavailableError("request_timeout"));
    }, timeoutMs);
  });
  try {
    return await Promise.race([operation(controller.signal), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
