import type { RoomLookupResponse, RoomMetadata } from '@escape/shared';
import { generateRoomCode } from '../config.js';

export interface StoredRoomEntry extends RoomMetadata {
  roomId: string;
}

class RoomCodeStore {
  private readonly byCode = new Map<string, StoredRoomEntry>();
  private readonly codeByRoomId = new Map<string, string>();

  allocate(roomId: string, initialMeta: Omit<RoomMetadata, 'roomCode'>): string {
    let code = generateRoomCode();
    let attempts = 0;
    while (this.byCode.has(code) && attempts < 200) {
      code = generateRoomCode();
      attempts += 1;
    }

    const entry: StoredRoomEntry = {
      roomId,
      roomCode: code,
      ...initialMeta,
    };

    this.byCode.set(code, entry);
    this.codeByRoomId.set(roomId, code);
    return code;
  }

  update(roomId: string, patch: Partial<Omit<RoomMetadata, 'roomCode'>>): void {
    const code = this.codeByRoomId.get(roomId);
    if (!code) return;
    const entry = this.byCode.get(code);
    if (!entry) return;
    Object.assign(entry, patch);
  }

  remove(roomId: string): void {
    const code = this.codeByRoomId.get(roomId);
    if (!code) return;
    this.codeByRoomId.delete(roomId);
    this.byCode.delete(code);
  }

  findByCode(rawCode: string): RoomLookupResponse | undefined {
    const normalized = rawCode.trim().toUpperCase();
    const entry = this.byCode.get(normalized);
    if (!entry) return undefined;
    return { ...entry };
  }

  listAll(): RoomLookupResponse[] {
    return Array.from(this.byCode.values()).map((entry) => ({ ...entry }));
  }
}

export const roomCodeStore = new RoomCodeStore();
