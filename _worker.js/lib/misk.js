/* Misk City Track: the one venue with a gate of its own.

   A slot there asks for a car plate (optional) and a yes to the venue's rules
   when an athlete puts their name down (routes/signups.js), and on the night
   the athlete can open the entry QR the admin uploaded for the week — but
   only standing at the gate (routes/misk.js).

   Known by the slot's place rather than by an id, so retiming or re-seeding
   the Monday session cannot quietly drop it. */

export const isMiskPlace = (place) => /misk/i.test(String(place || ""));

/* The gate, from https://maps.app.goo.gl/odD3q6u4Psaihsv47. Written down
   rather than followed: that link resolves to a /search/ address, which
   lib/geo.js's coordsIn() does not read, and the gate does not move. */
export const MISK_GATE = { lat: 24.705836, lng: 46.578396 };

/* A plate as typed, kept short and to the characters a Saudi plate has —
   Arabic or Latin letters, digits, spaces and a dash. "" for none. */
export function cleanPlate(v) {
  return String(v || "")
    .replace(/[^\p{L}\p{N} -]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 16);
}
