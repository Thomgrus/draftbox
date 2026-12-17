import type { SpaceRepository } from "../application/space-repository.ts";
import type { Space } from "../domain/space.ts";

export class MemorySpaceRepository implements SpaceRepository {
  readonly spaces: Space[] = [];

  async save(space: Space): Promise<void> {
    this.spaces.push(space);
  }
}
