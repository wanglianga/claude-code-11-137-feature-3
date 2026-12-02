// 分块缓存的“脏标记 / 引用追踪”账本（不触碰 Canvas，可在 Node 测试中直接验证）。
//
// 正确性要点（对应验收“旧块不能盖回新接头”）：
//  - 格变化后，affectedChunkKeys 已把“变化格 + 四邻”所在块全部标记脏；
//  - 撤销/重做恢复身份后走同一条失效路径，因此旧块绝不会被继续合成；
//  - 映射或图集变更时，按块重建时记录的地形引用集合精确失效相关块，
//    而不是只改映射表却让引用旧索引的块继续保留。

export interface ChunkRecord {
  key: string;
  dirty: boolean;
  /** 最近一次重建时，该块内出现过的地形身份集合。 */
  refs: Set<string>;
  /**
   * 最近一次重建时，该块内每个动画格的求值结果签名 `${layerId}:${x},${y}:${frame}`，
   * 键为格键。用于“只有真正换帧的块才重建”，长时间不变的水面不产生工作。
   */
  animFrames: Map<string, number>;
  /** 块画布原生像素边长（CHUNK_SIZE * atlas.tileSize）。 */
  pixelSize: number;
}

export class ChunkIndex {
  private records = new Map<string, ChunkRecord>();

  // 累计指标（由渲染器在实际重建/合成时写入，这里只记账本相关部分）。
  chunkRebuildsTotal = 0;
  rebuiltPixelsTotal = 0;

  /** 标记一批块为脏；不存在的块也先建记录（表示“需要重建/创建”）。 */
  markDirty(keys: ReadonlySet<string> | Iterable<string>): void {
    for (const key of keys) {
      let rec = this.records.get(key);
      if (!rec) {
        rec = { key, dirty: true, refs: new Set(), animFrames: new Map(), pixelSize: 0 };
        this.records.set(key, rec);
      } else {
        rec.dirty = true;
      }
    }
  }

  /** 全部块失效（换图集 / 载入工程 / 图层结构大改）。 */
  markAllDirty(): void {
    for (const rec of this.records.values()) rec.dirty = true;
  }

  /**
   * 映射变更：只让引用了该地形的块变脏（“追到引用块”）。
   * 返回被标记的块键。
   */
  markTerrainDirty(terrainId: string): string[] {
    const hit: string[] = [];
    for (const rec of this.records.values()) {
      if (rec.refs.has(terrainId)) {
        rec.dirty = true;
        hit.push(rec.key);
      }
    }
    return hit;
  }

  /** 图层被删除：移除其全部块记录（避免缓存泄漏与键冲突）。 */
  dropLayer(layerId: string): void {
    const prefix = `${layerId}@`;
    for (const key of Array.from(this.records.keys())) {
      if (key.startsWith(prefix)) this.records.delete(key);
    }
  }

  /** 渲染器在重建完成后回写引用、动画帧签名与干净状态。 */
  markRebuilt(
    key: string,
    refs: ReadonlySet<string> | Iterable<string>,
    pixelSize: number,
    animFrames: ReadonlyMap<string, number> = new Map(),
  ): void {
    let rec = this.records.get(key);
    if (!rec) {
      rec = { key, dirty: false, refs: new Set(), animFrames: new Map(), pixelSize };
      this.records.set(key, rec);
    }
    rec.dirty = false;
    rec.refs = new Set(refs);
    rec.animFrames = new Map(animFrames);
    rec.pixelSize = pixelSize;
    this.chunkRebuildsTotal += 1;
    this.rebuiltPixelsTotal += pixelSize * pixelSize;
  }

  isDirty(key: string): boolean {
    return this.records.get(key)?.dirty ?? true; // 从未建立的块视为需要构建
  }

  has(key: string): boolean {
    return this.records.has(key);
  }

  get(key: string): ChunkRecord | undefined {
    return this.records.get(key);
  }

  /** 当前缓存（已建立画布）块数量由渲染器另行维护；这里返回记录数。 */
  get size(): number {
    return this.records.size;
  }

  dirtyKeys(): string[] {
    return Array.from(this.records.values())
      .filter((r) => r.dirty)
      .map((r) => r.key);
  }

  clear(): void {
    this.records.clear();
    this.chunkRebuildsTotal = 0;
    this.rebuiltPixelsTotal = 0;
  }
}
