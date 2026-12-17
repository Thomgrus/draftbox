import type { Space } from "../domain/space.ts";

export interface SpaceRepository {
  save(space: Space): Promise<void>;
}
