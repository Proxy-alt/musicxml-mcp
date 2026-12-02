import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import type { ScoreDoc } from "./score.js";

export function homeDir(): string {
  return process.env.MUSICXML_MCP_HOME ?? join(homedir(), ".musicxml-mcp");
}

function slug(s: string): string {
  return (
    s
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, "-")
      .slice(0, 40) || "score"
  );
}

export class ScoreStore {
  private cache = new Map<string, ScoreDoc>();
  constructor(private readonly dir = join(homeDir(), "scores")) {}

  private file(id: string) {
    if (!/^[\w-]+$/.test(id)) throw new Error(`Invalid score id "${id}"`);
    return join(this.dir, `${id}.json`);
  }

  newId(title?: string): string {
    let id: string;
    do id = `${slug(title ?? "score")}-${randomBytes(2).toString("hex")}`;
    while (this.cache.has(id) || existsSync(this.file(id)));
    return id;
  }

  get(id: string): ScoreDoc {
    const cached = this.cache.get(id);
    if (cached) return cached;
    const f = this.file(id);
    if (!existsSync(f)) throw new Error(`No score with id "${id}". Use list_scores to see available scores.`);
    const doc = JSON.parse(readFileSync(f, "utf8")) as ScoreDoc;
    this.cache.set(id, doc);
    return doc;
  }

  list(): ScoreDoc[] {
    if (existsSync(this.dir)) {
      for (const f of readdirSync(this.dir)) {
        if (!f.endsWith(".json")) continue;
        const id = f.slice(0, -5);
        if (!this.cache.has(id)) {
          try {
            this.get(id);
          } catch {
            // ignore unreadable files
          }
        }
      }
    }
    return [...this.cache.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  save(doc: ScoreDoc) {
    doc.updatedAt = new Date().toISOString();
    mkdirSync(this.dir, { recursive: true });
    const f = this.file(doc.id);
    const tmp = `${f}.tmp`;
    writeFileSync(tmp, JSON.stringify(doc, null, 1));
    renameSync(tmp, f);
    this.cache.set(doc.id, doc);
  }

  /** Applies a mutation to a copy; `check` may throw to reject the change. */
  update(id: string, fn: (doc: ScoreDoc) => void, check?: (doc: ScoreDoc) => void): ScoreDoc {
    const copy = structuredClone(this.get(id));
    fn(copy);
    check?.(copy);
    this.save(copy);
    return copy;
  }

  delete(id: string) {
    const f = this.file(id);
    if (existsSync(f)) rmSync(f);
    this.cache.delete(id);
  }
}
