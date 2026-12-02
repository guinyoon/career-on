import { resolve } from "node:path";
import { readJsonFile, updateJsonFile } from "../../storage/atomic-file.js";

export type CalendarMapping = {
  externalKey: string;
  projectId: string;
  calendarId: string;
  eventId: string;
  source: "issue" | "milestone" | "discord";
  repository?: string;
  number?: number;
};

export function calendarExternalKey(projectId: string, repository: string, source: string, number: number): string {
  return `${projectId}:${repository.toLowerCase()}:${source}:${number}`;
}

export class CalendarStateStore {
  constructor(private readonly file = resolve(process.cwd(), "data", "calendar-state.json")) {}

  private async read(): Promise<CalendarMapping[]> {
    return readJsonFile<CalendarMapping[]>(this.file, []);
  }

  async find(externalKey: string): Promise<CalendarMapping | null> {
    return (await this.read()).find((item) => item.externalKey === externalKey) ?? null;
  }

  // Read-modify-write runs under the per-file lock and writes atomically (src/storage/atomic-file.ts).
  async upsert(mapping: CalendarMapping): Promise<void> {
    await updateJsonFile<CalendarMapping[], void>(this.file, [], (items) => {
      const index = items.findIndex((item) => item.externalKey === mapping.externalKey);
      if (index >= 0) items[index] = mapping;
      else items.push(mapping);
      return { next: items, result: undefined };
    });
  }

  async removeProject(projectId: string): Promise<number> {
    return updateJsonFile<CalendarMapping[], number>(this.file, [], (items) => {
      const next = items.filter((item) => item.projectId !== projectId);
      const removed = items.length - next.length;
      return { next, result: removed, write: removed > 0 };
    });
  }

  async remove(externalKey: string): Promise<boolean> {
    return updateJsonFile<CalendarMapping[], boolean>(this.file, [], (items) => {
      const next = items.filter((item) => item.externalKey !== externalKey);
      const removed = next.length !== items.length;
      return { next, result: removed, write: removed };
    });
  }
}
