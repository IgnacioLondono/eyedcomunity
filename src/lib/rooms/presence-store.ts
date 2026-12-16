import "server-only";

import type { RowDataPacket } from "mysql2";
import { ensureMigrations, getPool } from "@/lib/db";
import { ROOM_ID } from "@/lib/rooms/map";
import type { RoomPresencePayload, RoomPresencePeer } from "@/lib/rooms/types";

/** Ventana amplia: evita que un lag de sync/API haga “desaparecer” gente. */
const STALE_MS = 45_000;

type PresenceRow = RowDataPacket & {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  x: number;
  y: number;
  facing: number;
  sitting: number;
  seat_key: string | null;
  speaking: number;
  mic_on: number;
  zone_id: string | null;
  updated_at: Date | string;
};

function toIso(value: Date | string) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapPeer(row: PresenceRow): RoomPresencePeer {
  return {
    userId: row.user_id,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    x: Number(row.x),
    y: Number(row.y),
    facing: row.facing < 0 ? -1 : 1,
    sitting: row.sitting === 1,
    seatKey: row.seat_key,
    speaking: row.speaking === 1,
    micOn: row.mic_on === 1,
    zoneId: row.zone_id,
    updatedAt: toIso(row.updated_at),
  };
}

export async function upsertRoomPresence(userId: string, payload: RoomPresencePayload) {
  await ensureMigrations();
  const roomId = payload.roomId || ROOM_ID;
  await getPool().query(
    `INSERT INTO room_presence (
      room_id, user_id, display_name, avatar_url, x, y, facing, sitting, seat_key, speaking, mic_on, zone_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      display_name = VALUES(display_name),
      avatar_url = VALUES(avatar_url),
      x = VALUES(x),
      y = VALUES(y),
      facing = VALUES(facing),
      sitting = VALUES(sitting),
      seat_key = VALUES(seat_key),
      speaking = VALUES(speaking),
      mic_on = VALUES(mic_on),
      zone_id = VALUES(zone_id),
      updated_at = CURRENT_TIMESTAMP(3)`,
    [
      roomId,
      userId,
      payload.displayName.slice(0, 80),
      payload.avatarUrl?.slice(0, 512) || null,
      payload.x,
      payload.y,
      payload.facing < 0 ? -1 : 1,
      payload.sitting ? 1 : 0,
      payload.seatKey,
      payload.speaking ? 1 : 0,
      payload.micOn ? 1 : 0,
      payload.zoneId,
    ],
  );
}

export async function listRoomPresence(roomId = ROOM_ID, excludeUserId?: string) {
  await ensureMigrations();
  const [rows] = await getPool().query<PresenceRow[]>(
    `SELECT user_id, display_name, avatar_url, x, y, facing, sitting, seat_key, speaking, mic_on, zone_id, updated_at
     FROM room_presence
     WHERE room_id = ?
       AND updated_at >= (CURRENT_TIMESTAMP(3) - INTERVAL ? SECOND)
       ${excludeUserId ? "AND user_id <> ?" : ""}
     ORDER BY y ASC`,
    excludeUserId ? [roomId, Math.ceil(STALE_MS / 1000), excludeUserId] : [roomId, Math.ceil(STALE_MS / 1000)],
  );
  return rows.map(mapPeer);
}

export async function leaveRoomPresence(userId: string, roomId = ROOM_ID) {
  await ensureMigrations();
  await getPool().query("DELETE FROM room_presence WHERE room_id = ? AND user_id = ?", [roomId, userId]);
}
