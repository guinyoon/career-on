import { collectOpportunityCandidateBatch } from "./services/contests.js";
import {
  buildOpportunityCandidateBatch,
  toCandidateContractBatches,
  type OpportunityResearchLead,
} from "./services/opportunity-candidates.js";

async function readResearchLeads(): Promise<OpportunityResearchLead[]> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    const buffer = Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > 256 * 1024) throw new Error("Research input exceeds 256 KiB");
    chunks.push(buffer);
  }

  let input: unknown;
  try {
    input = JSON.parse(Buffer.concat(chunks).toString("utf8").replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("Expected a UTF-8 JSON array of research leads");
  }
  if (!Array.isArray(input) || input.length > 250) throw new Error("Expected at most 250 research leads");
  return input.map((item, index) => {
    if (!item || typeof item !== "object" || typeof item.title !== "string" ||
        typeof item.sourceUrl !== "string" ||
        (item.organizerUrlHint !== undefined && typeof item.organizerUrlHint !== "string")) {
      throw new Error(`Invalid research lead at item ${index + 1}`);
    }
    return { title: item.title, sourceUrl: item.sourceUrl, organizerUrlHint: item.organizerUrlHint };
  });
}

async function main() {
  const args = process.argv.slice(2);
  const [mode] = args;
  if (args.length > 1 || (mode && mode !== "--with-research" && mode !== "--research-only" && mode !== "--contract")) {
    throw new Error("Usage: npm run opportunity:export -- [--with-research | --research-only | --contract]");
  }
  if (mode === "--contract") {
    // v1 candidate batches (one per source, with source health) for `node src/intake/cli.mjs record`.
    const { batches, dropped } = toCandidateContractBatches({ ...await collectOpportunityCandidateBatch(), collectionRan: true });
    if (dropped.listings > 0 || dropped.attachments > 0) {
      process.stderr.write(`Dropped ${dropped.listings} listings and ${dropped.attachments} attachments with links outside the contract\n`);
    }
    process.stdout.write(JSON.stringify(batches, null, 2) + "\n");
    return;
  }
  const leads = mode ? await readResearchLeads() : [];
  const batch = mode === "--research-only"
    ? { ...buildOpportunityCandidateBatch([], new Date(), leads), collectionRan: false }
    : { ...await collectOpportunityCandidateBatch(leads), collectionRan: true };
  process.stdout.write(JSON.stringify(batch, null, 2) + "\n");
}

main().catch((error: unknown) => {
  process.stderr.write((error instanceof Error ? error.message : "Opportunity export failed") + "\n");
  process.exitCode = 1;
});
