import { z } from "zod";
import type { RemoteCommand } from "./mobile-command-ledger.js";
import type { OutboundRelayHandler } from "./mobile-outbound-relay.js";

const emptyPayload = z.object({}).strict();
const taskPayload = z.object({ taskId: z.string().min(1).max(120), version: z.number().int().nonnegative() }).strict();
const factoryStatus = z.object({
  online: z.boolean(), paused: z.boolean(), activeWorkers: z.number().int().min(0).max(100),
  workerCapacity: z.number().int().min(0).max(100), activeTaskCount: z.number().int().min(0).max(10_000),
}).strict();
const pauseResult = z.object({ state: z.enum(["paused", "already_paused"]) }).strict();
const taskResult = z.object({ state: z.enum(["resumed", "stopped"]), version: z.number().int().positive() }).strict();

export type FactoryStatusSnapshot = z.infer<typeof factoryStatus>;
export type FactoryPauseResult = z.infer<typeof pauseResult>;
export type FactoryTaskResult = z.infer<typeof taskResult>;

export interface FactoryCommandOperations {
  status(): FactoryStatusSnapshot | Promise<FactoryStatusSnapshot>;
  pause(input: { operationId: string }): FactoryPauseResult | Promise<FactoryPauseResult>;
  resumeTask(input: { operationId: string; taskId: string; expectedVersion: number }): FactoryTaskResult | Promise<FactoryTaskResult>;
  stopTask(input: { operationId: string; taskId: string; expectedVersion: number }): FactoryTaskResult | Promise<FactoryTaskResult>;
}

/**
 * Creates the fixed local command allowlist for the outbound worker. Operations
 * receive the durable command ID for idempotency and task controls receive the
 * exact target version again; no command name is dynamically resolved.
 */
export function createFactoryCommandHandlers(operations: FactoryCommandOperations): Record<string, OutboundRelayHandler> {
  return {
    "factory.status": async (command) => {
      assertName(command, "factory.status");
      assertEmpty(command);
      return factoryStatus.parse(await operations.status());
    },
    "factory.pause": async (command) => {
      assertName(command, "factory.pause");
      assertEmpty(command);
      return pauseResult.parse(await operations.pause({ operationId: command.id }));
    },
    "task.resume": async (command) => {
      const task = taskControl(command, "task.resume");
      return taskResult.extend({ state: z.literal("resumed") }).parse(
        await operations.resumeTask({ operationId: command.id, taskId: task.taskId, expectedVersion: task.version }),
      );
    },
    "task.stop": async (command) => {
      const task = taskControl(command, "task.stop");
      return taskResult.extend({ state: z.literal("stopped") }).parse(
        await operations.stopTask({ operationId: command.id, taskId: task.taskId, expectedVersion: task.version }),
      );
    },
  };
}

function assertName(command: RemoteCommand, expected: string): void {
  if (command.command !== expected) throw new Error("remote_handler_command_mismatch");
}

function assertEmpty(command: RemoteCommand): void {
  if (!emptyPayload.safeParse(command.payload).success || command.targetId || command.targetVersion !== undefined) {
    throw new Error("remote_handler_payload_mismatch");
  }
}

function taskControl(command: RemoteCommand, expected: "task.resume" | "task.stop"): z.infer<typeof taskPayload> {
  assertName(command, expected);
  const parsed = taskPayload.safeParse(command.payload);
  if (!parsed.success || command.targetId !== parsed.data.taskId || command.targetVersion !== parsed.data.version) {
    throw new Error("remote_handler_target_mismatch");
  }
  return parsed.data;
}
