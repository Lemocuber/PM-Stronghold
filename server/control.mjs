import { timingSafeEqual } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';

export const mode = 'stronghold', protocol = 2;
const hex = /^[a-f0-9]{64}$/;
export const record = value => !!value && typeof value === 'object' && !Array.isArray(value);
const string = value => typeof value === 'string' && value.isWellFormed();
const nonempty = value => string(value) && value.trim() !== '';

export function readToken(path) {
  if (!path) throw Error('Missing PARTY_TOKEN_FILE');
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.uid !== process.geteuid() || (st.mode & 0o077) || st.size > 1024)
      throw Error('Expected an owner-only control token file');
    const value = readFileSync(fd, 'utf8').trim();
    if (!hex.test(value)) throw Error('Invalid control token');
    return value;
  } finally { closeSync(fd); }
}

export function authorized(req, expected) {
  const values = req.headersDistinct.authorization;
  const actual = Buffer.from(values?.length === 1 ? values[0] : '');
  const sameLength = actual.length === expected.length;
  return timingSafeEqual(sameLength ? actual : Buffer.alloc(expected.length), expected) && sameLength;
}

// PM's snapshot can be much larger than a gameplay packet. Bound each
// cosmetic by its escaped size and leave missing artwork to PM's fallback.
function artwork(url) {
  return Buffer.byteLength(JSON.stringify(url)) <= 2048 ? url : '';
}

function image(value) {
  if (!nonempty(value)) return false;
  try {
    const u = new URL(value);
    return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password;
  } catch { return false; }
}

// Retain only the fields this round needs. Neither the control packet nor the
// map of unclaimed seats is ever serialized for a player.
export function snapshot(p) {
  if (!record(p) || p.type !== 'start' || p.controlVersion !== 2 || p.mode !== mode ||
      p.protocol !== protocol || !nonempty(p.roundId) || !string(p.code) ||
      !/^[A-Za-z0-9_-]{1,16}$/.test(p.code) || !string(p.name) || p.name.length > 40 ||
      !Array.isArray(p.players) || p.players.length < 1 || p.players.length > 4 ||
      !Array.isArray(p.stickers)) return null;
  const stickers = new Map();
  for (const s of p.stickers) {
    if (!record(s) || !string(s.id) || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(s.id) ||
        stickers.has(s.id) || !image(s.imageUrl)) return null;
    stickers.set(s.id, artwork(s.imageUrl));
  }
  const ids = new Set(), tickets = new Map(), seats = [];
  for (const a of p.players) {
    if (!record(a) || !nonempty(a.userId) || ids.has(a.userId) || !nonempty(a.shortId) ||
        !string(a.ticket) || !hex.test(a.ticket) || tickets.has(a.ticket) ||
        !Number.isSafeInteger(a.day) || ![a.bubbleX,a.bubbleY,a.bubbleOpacity].every(Number.isFinite) ||
        (a.bannerOpacity !== undefined && !Number.isFinite(a.bannerOpacity)) ||
        ![a.nickname,a.dialogColor,a.equippedSkinId,a.equippedBannerId,a.equippedBubbleId].every(string) ||
        ![a.spriteUrl,a.bannerUrl,a.bubbleUrl].every(url => url === '' || image(url)) ||
        !Array.isArray(a.stickerIds) || a.stickerIds.some(id => !stickers.has(id)) ||
        Buffer.byteLength(JSON.stringify({type:'returned',roundId:p.roundId,userId:a.userId})) > 2048) return null;
    const owned = new Set(a.stickerIds);
    if (owned.size !== a.stickerIds.length) return null;
    ids.add(a.userId);
    tickets.set(a.ticket, seats.length);
    // Never split a surrogate pair. PM nicknames are much shorter than this.
    const name = Array.from(a.nickname.trim() ? a.nickname : a.shortId).slice(0,48).join('');
    const appearance = {
      shortId:Array.from(a.shortId).slice(0,16).join(''),
      spriteUrl:artwork(a.spriteUrl), bannerUrl:artwork(a.bannerUrl),
      bannerOpacity:Math.max(0, Math.min(1, a.bannerOpacity ?? .7))
    };
    seats.push({ name, owned:new Set([...owned].filter(id => stickers.get(id))), userId:a.userId, appearance });
  }
  return { id:p.roundId, stickers, seats, tickets };
}
