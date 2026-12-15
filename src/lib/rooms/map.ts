import mapJson from "./map.json";
import type { RoomMap, RoomSeat, RoomZone } from "./types";

export const ROOM_ID = "garden-house";
export const ROOM_ASSETS = {
  house: "/rooms/assets/house.webp",
  houseFallback: "/rooms/assets/house.png",
  standing: "/rooms/assets/avatar-standing.png",
  sitting: "/rooms/assets/avatar-sitting.png",
} as const;

export const ROOM_DESTINATIONS: Record<string, [number, number]> = {
  living: [430, 290],
  gaming: [1000, 280],
  kitchen: [475, 433],
  hall: [700, 480],
  bedroom: [1035, 480],
  pool: [350, 610],
  patio: [1050, 600],
  garden: [700, 720],
};

export const roomMap = mapJson as RoomMap;

export function listSeats(map: RoomMap = roomMap): Array<RoomSeat & { key: string; objectId: string }> {
  const seats: Array<RoomSeat & { key: string; objectId: string }> = [];
  for (const object of map.objects) {
    object.seats?.forEach((seat, index) => {
      seats.push({
        ...seat,
        objectId: object.id,
        key: `${object.id}:${index}`,
      });
    });
  }
  return seats;
}

export function zoneAt(x: number, y: number, map: RoomMap = roomMap): RoomZone | null {
  const indoor = map.zones.find(
    (zone) => zone.id !== "garden" && x >= zone.x && x <= zone.x + zone.w && y >= zone.y && y <= zone.y + zone.h,
  );
  return indoor || map.zones.find((zone) => zone.id === "garden") || null;
}

export function seatKeyAt(x: number, y: number, sitting: boolean): string | null {
  if (!sitting) return null;
  const seat = listSeats().find((item) => Math.hypot(item.x - x, item.y - y) < 14);
  return seat?.key || null;
}

/** Posición estable en el recibidor (solo hash de userId; no depende del orden de la lista). */
export function voiceStandPosition(userId: string): { x: number; y: number } {
  const baseX = ROOM_DESTINATIONS.hall[0];
  const baseY = ROOM_DESTINATIONS.hall[1];
  const hash = [...userId].reduce((sum, char, index) => sum + char.charCodeAt(0) * (index + 1), 0);
  const col = hash % 5;
  const row = Math.floor(hash / 5) % 4;
  return {
    x: baseX - 80 + col * 40 + (hash % 7),
    y: baseY - 20 + row * 36 + ((hash >> 3) % 5),
  };
}
