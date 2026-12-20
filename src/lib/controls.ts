import { useMutation } from "convex/react";
import { useCallback } from "react";
import { api } from "../../convex/_generated/api";
import type { Room } from "./room";

export type MixPatch = Partial<Room["mix"]>;

/**
 * Changes the shared mic sound. The change shows on this screen straight away and reaches
 * the host screen, which makes the actual sound, a moment later.
 */
export function useSetMix(code: string) {
  const mutate = useMutation(api.rooms.setMix).withOptimisticUpdate((store, args) => {
    const room = store.getQuery(api.rooms.get, { code: args.code });
    if (room) {
      store.setQuery(
        api.rooms.get,
        { code: args.code },
        { ...room, mix: { ...room.mix, ...args.patch } },
      );
    }
  });
  return useCallback((patch: MixPatch) => void mutate({ code, patch }), [mutate, code]);
}

export function useSetMusicVolume(code: string) {
  const mutate = useMutation(api.rooms.setMusicVolume).withOptimisticUpdate((store, args) => {
    const room = store.getQuery(api.rooms.get, { code: args.code });
    if (room)
      store.setQuery(api.rooms.get, { code: args.code }, { ...room, musicVolume: args.volume });
  });
  return useCallback((volume: number) => void mutate({ code, volume }), [mutate, code]);
}
