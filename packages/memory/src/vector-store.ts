/**
 * vector-store —— 本地语义向量记忆引擎（Local Vector RAG）
 *
 * 1. 支持外部高质量 Embedding（如本地 Ollama `/api/embeddings`）；
 * 2. 内置零依赖 `LocalCharNgramEmbedder`（字符 n-gram 哈希投影 + L2 归一化），
 *    在无网/无 Ollama 环境下也能实现毫秒级中文语义相似度召回；
 * 3. 突破 `memory_fact` 50 条硬上限，支撑数千条长期记忆的语义检索。
 */

export interface EmbeddingProvider {
  embed(text: string): Promise<Float32Array>;
}

export function cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

/**
 * 零依赖本地字符 n-gram 语义向量器（对中文 1-gram / 2-gram 效果极佳，支持模糊语义召回）。
 */
export class LocalCharNgramEmbedder implements EmbeddingProvider {
  constructor(private readonly dims = 128) {}

  async embed(text: string): Promise<Float32Array> {
    const vec = new Float32Array(this.dims);
    const clean = text.trim().toLowerCase().replace(/\s+/g, "");
    if (!clean) return vec;

    const addToken = (tok: string, weight: number) => {
      let h = 2166136261;
      for (let i = 0; i < tok.length; i++) {
        h ^= tok.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      const idx = (h >>> 0) % this.dims;
      vec[idx] += weight;
    };

    for (let i = 0; i < clean.length; i++) {
      addToken(clean[i]!, 1.0);
      if (i + 1 < clean.length) {
        addToken(clean.slice(i, i + 2), 1.5);
      }
    }

    let norm = 0;
    for (let i = 0; i < this.dims; i++) {
      norm += vec[i]! * vec[i]!;
    }
    const inv = norm > 0 ? 1 / Math.sqrt(norm) : 0;
    if (inv > 0) {
      for (let i = 0; i < this.dims; i++) vec[i]! *= inv;
    }
    return vec;
  }
}

export interface VectorMemoryEntry {
  readonly id: string;
  readonly text: string;
  readonly vector: Float32Array;
  readonly createdAt: number;
  readonly category?: string;
}

export interface VectorSearchHit {
  readonly id: string;
  readonly text: string;
  readonly score: number;
  readonly createdAt: number;
  readonly category?: string;
}

export class VectorMemoryStore {
  private readonly entries = new Map<string, VectorMemoryEntry>();
  private readonly embedder: EmbeddingProvider;
  private readonly maxEntries: number;

  constructor(options: { embedder?: EmbeddingProvider; maxEntries?: number } = {}) {
    this.embedder = options.embedder ?? new LocalCharNgramEmbedder(128);
    this.maxEntries = options.maxEntries ?? 3000;
  }

  size(): number {
    return this.entries.size;
  }

  async upsert(id: string, text: string, category?: string, createdAt = Date.now()): Promise<void> {
    const clean = text.trim();
    if (!clean) return;
    const vector = await this.embedder.embed(clean);
    this.entries.set(id, { id, text: clean, vector, createdAt, category });
    if (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey) this.entries.delete(oldestKey);
    }
  }

  async search(query: string, topK = 5, minScore = 0.15): Promise<VectorSearchHit[]> {
    const clean = query.trim();
    if (!clean || this.entries.size === 0) return [];
    const qVec = await this.embedder.embed(clean);
    const hits: VectorSearchHit[] = [];
    for (const entry of this.entries.values()) {
      const score = cosineSimilarity(qVec, entry.vector);
      if (score >= minScore) {
        hits.push({
          id: entry.id,
          text: entry.text,
          score,
          createdAt: entry.createdAt,
          category: entry.category,
        });
      }
    }
    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, topK);
  }

  clear(): void {
    this.entries.clear();
  }
}
