import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { writeJsonAtomic } from "../../storage/atomic-file.js";

type ReviewState = { repository: string; pullNumber: number; headSha: string; reviewedAt: string };

export class ReviewStateStore {
  constructor(private readonly file = resolve(process.cwd(), "data", "review-state.json")) {}

  private async read(): Promise<ReviewState[]> {
    try { return JSON.parse(await readFile(this.file, "utf8")) as ReviewState[]; }
    catch { return []; }
  }

  private async write(items: ReviewState[]): Promise<void> {
    await writeJsonAtomic(this.file, items);
  }

  async hasReviewed(repository: string, pullNumber: number, headSha: string): Promise<boolean> {
    const repo = repository.toLowerCase();
    return (await this.read()).some((item) => item.repository.toLowerCase() === repo && item.pullNumber === pullNumber && item.headSha === headSha);
  }

  async markReviewed(repository: string, pullNumber: number, headSha: string): Promise<void> {
    const items = await this.read();
    if (items.some((item) => item.repository.toLowerCase() === repository.toLowerCase() && item.pullNumber === pullNumber && item.headSha === headSha)) return;
    items.push({ repository, pullNumber, headSha, reviewedAt: new Date().toISOString() });
    await this.write(items);
  }
}
