import { z } from "zod";
import type { ChatGPTPlanClient, ChatGPTProfileName } from "./chatgpt-plan.js";
import type { RoleTaskHandler } from "./role-task-worker.js";

const gptPayloadSchema = z.object({ prompt: z.string().trim().min(1).max(250_000) }).strict();

/** Creates only role-local GPT handlers; it never selects or reads the other server's profile. */
export function createRoleTaskGptHandlers(client: ChatGPTPlanClient, profile: ChatGPTProfileName) {
  const run: RoleTaskHandler = async (task, signal) => {
    const parsed = gptPayloadSchema.safeParse(task.payload);
    if (!parsed.success) throw new Error("invalid_gpt_task_payload");
    const purpose = task.kind === "gpt.research" ? "research"
      : task.kind === "gpt.plan" ? "plan"
        : task.kind === "gpt.debate" ? "debate"
          : task.kind === "gpt.review" ? "review" : undefined;
    if (!purpose) throw new Error("unsupported_role_task_kind");
    const response = await client.request({ name: profile, purpose, text: parsed.data.prompt, signal });
    return { model: response.model.slug.slice(0, 120), text: response.text.slice(0, 18_000) };
  };
  return {
    "gpt.research": run,
    "gpt.debate": run,
    "gpt.plan": run,
    "gpt.review": run,
  } as const;
}
