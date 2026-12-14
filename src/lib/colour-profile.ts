const ICC_MARK = Buffer.from("ICC_PROFILE\0", "latin1");

function fixed(v: number) {
  const b = Buffer.alloc(4);
  b.writeInt32BE(Math.round(v * 65536));
  return b;
}

function xyz(x: number, y: number, z: number) {
  return Buffer.concat([Buffer.from("XYZ \0\0\0\0", "latin1"), fixed(x), fixed(y), fixed(z)]);
}

function described(name: string) {
  const b = Buffer.alloc(12 + name.length + 1 + 78);
  b.write("desc", 0, "latin1");
  b.writeUInt32BE(name.length + 1, 8);
  b.write(name, 12, "latin1");
  return b;
}

function gamma(g: number) {
  const b = Buffer.alloc(14);
  b.write("curv", 0, "latin1");
  b.writeUInt32BE(1, 8);
  b.writeUInt16BE(Math.round(g * 256), 12);
  return b;
}

// Built from the published Adobe RGB (1998) numbers, so no profile file has to ship with Drey.
function buildAdobeRgb(): Buffer {
  const own: [string, Buffer][] = [
    ["desc", described("Compatible with Adobe RGB (1998)")],
    ["cprt", Buffer.from("text\0\0\0\0No copyright, use freely\0", "latin1")],
    ["wtpt", xyz(0.95045, 1, 1.08905)],
    ["rXYZ", xyz(0.60974, 0.31111, 0.01947)],
    ["gXYZ", xyz(0.20528, 0.62567, 0.06087)],
    ["bXYZ", xyz(0.14919, 0.06322, 0.74457)],
    ["rTRC", gamma(2.19921875)],
  ];
  const names = [...own.map(([sig]) => sig), "gTRC", "bTRC"];
  const table = Buffer.alloc(4 + 12 * names.length);
  table.writeUInt32BE(names.length, 0);
  const place = new Map<string, [number, number]>();
  const parts: Buffer[] = [];
  let at = 128 + table.length;
  for (const [sig, data] of own) {
    const pad = (4 - (data.length % 4)) % 4;
    place.set(sig, [at, data.length]);
    parts.push(data, Buffer.alloc(pad));
    at += data.length + pad;
  }
  names.forEach((sig, i) => {
    const [offset, size] = place.get(sig) ?? place.get("rTRC")!;
    table.write(sig, 4 + i * 12, "latin1");
    table.writeUInt32BE(offset, 8 + i * 12);
    table.writeUInt32BE(size, 12 + i * 12);
  });
  const head = Buffer.alloc(128);
  head.writeUInt32BE(at, 0);
  head.writeUInt32BE(0x02100000, 8);
  head.write("mntrRGB XYZ ", 12, "latin1");
  head.writeUInt16BE(2026, 24);
  head.writeUInt16BE(1, 26);
  head.writeUInt16BE(1, 28);
  head.write("acsp", 36, "latin1");
  fixed(0.9642).copy(head, 68);
  fixed(1).copy(head, 72);
  fixed(0.8249).copy(head, 76);
  return Buffer.concat([head, table, ...parts]);
}

let adobe: Buffer | null = null;

export function adobeRgbProfile(): Buffer {
  return (adobe ??= buildAdobeRgb());
}

// Where a profile can go in a three-colour JPEG that has none; null for anything else.
function profileSlot(b: Buffer): number | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let at = 2;
  let slot = 2;
  let leading = true;
  let colours = 0;
  while (at + 4 <= b.length && b[at] === 0xff) {
    const marker = b[at + 1];
    if (marker === 0xff) {
      at++;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) break;
    const size = b.readUInt16BE(at + 2);
    if (size < 2) return null;
    if (marker === 0xe2 && b.subarray(at + 4, at + 16).equals(ICC_MARK)) return null;
    if (marker >= 0xc0 && marker <= 0xc2) colours = b[at + 9] ?? 0;
    at += 2 + size;
    if (leading && (marker === 0xe0 || marker === 0xe1)) slot = at;
    else leading = false;
  }
  return colours === 3 ? slot : null;
}

async function saysAdobeRgb(bytes: Buffer): Promise<boolean> {
  try {
    const exifr = (await import("exifr")).default;
    const tags = (await exifr.parse(bytes, {
      translateValues: false,
      exif: { pick: ["ColorSpace"] },
      interop: { pick: ["InteropIndex"] },
      gps: false,
      ifd1: false,
      xmp: false,
      icc: false,
      iptc: false,
      jfif: false,
      ihdr: false,
      mergeOutput: true,
    })) as { ColorSpace?: unknown; InteropIndex?: unknown } | undefined;
    // Cameras mark Adobe RGB with the "R03" file rule; a few write the value 2 instead.
    return tags?.InteropIndex === "R03" || tags?.ColorSpace === 2;
  } catch {
    return false;
  }
}

// Cameras set to Adobe RGB often say so only in the photo's details and attach no profile, which makes the colours look flat.
export async function withCameraProfile(bytes: Buffer): Promise<Buffer> {
  const slot = profileSlot(bytes);
  if (slot === null || !(await saysAdobeRgb(bytes))) return bytes;
  const profile = adobeRgbProfile();
  const lead = Buffer.alloc(18);
  lead.writeUInt16BE(0xffe2, 0);
  lead.writeUInt16BE(16 + profile.length, 2);
  ICC_MARK.copy(lead, 4);
  lead[16] = 1;
  lead[17] = 1;
  return Buffer.concat([bytes.subarray(0, slot), lead, profile, bytes.subarray(slot)]);
}
