import { createHash } from "node:crypto";
import { z } from "zod";
// F-18 rehearsal provider only. No SDK, token, runtime registration or HTTP transport.
const requestSchema = z.object({
 workspace: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:@-]{0,159}$/u),
 taskId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:@-]{0,159}$/u),
 kind: z.enum(["channel", "repository"]), key: z.string().regex(/^PROVISION-[a-f0-9]{64}$/u),
}).strict();
type Request = z.infer<typeof requestSchema>;
export type ProvisionReceipt = Request & { id: string };
export class SyntheticProjectProvisionExecutor {
 readonly mode = "synthetic" as const;
 readonly resources = new Map<string, ProvisionReceipt>();
 readonly createCounts = { channel: 0, repository: 0 };
 private parse(raw: unknown): Request {
  const value = requestSchema.parse(raw);
  const hash = createHash("sha256").update(JSON.stringify([value.workspace, value.taskId, value.kind])).digest("hex");
  if (value.key !== "PROVISION-" + hash) throw new Error("Invalid synthetic provisioning identity");
  return value;
 }
 async lookup(raw: unknown) {
  const input = this.parse(raw), receipt = this.resources.get(input.key);
  return receipt ? { state: "found" as const, receipt: structuredClone(receipt) } : { state: "absent" as const };
 }
 async create(raw: unknown) {
  const input = this.parse(raw), current = this.resources.get(input.key);
  if (current) return { state: "created" as const, receipt: structuredClone(current) };
  const receipt = { ...input, id: "SYNTH-" + input.key.slice(10) };
  this.resources.set(input.key, receipt);this.createCounts[input.kind]++;
  return { state: "created" as const, receipt: structuredClone(receipt) };
 }
}
