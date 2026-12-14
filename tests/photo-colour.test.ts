import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import sharp, { type Sharp } from "sharp";
import { freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { getBucket } from "@/lib/buckets";
import type { ObjectRow } from "@/lib/indexer";
import { makeThumb, previewFor, thumbFile } from "@/lib/thumbs";
import { adobeRgbProfile, withCameraProfile } from "@/lib/colour-profile";
import { renderEdit, type ImageEdit } from "@/lib/editors";

type Rgb = [number, number, number];

const ADOBE_CAMERA = { IFD0: { Make: "NIKON CORPORATION", Orientation: "1" }, IFD2: { ColorSpace: "65535" }, IFD4: { InteroperabilityIndex: "R03" } };
const SRGB_CAMERA = { IFD0: { Make: "NIKON CORPORATION" }, IFD2: { ColorSpace: "1" }, IFD4: { InteroperabilityIndex: "R98" } };
const UNMARKED = { IFD0: { Make: "Some Scanner" }, IFD2: { ColorSpace: "65535" } };

// The same pure red and green, written as Adobe RGB numbers.
const ADOBE_RED: Rgb = [219, 0, 0];
const ADOBE_GREEN: Rgb = [144, 255, 60];

const flat = ([r, g, b]: Rgb, w = 64, h = 64) => sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } });
const jpeg = (img: Sharp) => img.jpeg({ quality: 100, chromaSubsampling: "4:4:4" }).toBuffer();
const camera = (rgb: Rgb, exif: Record<string, Record<string, string>>, w = 64, h = 64) => jpeg(flat(rgb, w, h).withExif(exif));

async function middle(image: Buffer): Promise<Rgb> {
  const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true });
  const i = (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * info.channels;
  return [data[i], data[i + 1], data[i + 2]];
}

function near(got: Rgb, want: Rgb, by: number) {
  got.forEach((v, i) => expect(Math.abs(v - want[i]), `${got} against ${want}`).toBeLessThanOrEqual(by));
}

function turned(image: Buffer, orientation: number) {
  const out = Buffer.from(image);
  const little = out.indexOf(Buffer.from([0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00]));
  const big = out.indexOf(Buffer.from([0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01]));
  if (little >= 0) out[little + 8] = orientation;
  else if (big >= 0) out[big + 9] = orientation;
  else throw new Error("no orientation tag to change");
  return out;
}

const asSrgb = (image: Buffer) => sharp(image).png().toBuffer();

describe("photos a camera marked as Adobe RGB without attaching a profile", () => {
  it("get the profile, so their colours convert instead of going flat", async () => {
    const red = await camera(ADOBE_RED, ADOBE_CAMERA);
    expect((await sharp(red).metadata()).icc).toBeUndefined();
    near(await middle(await asSrgb(red)), ADOBE_RED, 2);

    const fixed = await withCameraProfile(red);
    expect((await sharp(fixed).metadata()).icc).toEqual(adobeRgbProfile());
    near(await middle(await asSrgb(fixed)), [255, 0, 0], 3);
    near(await middle(await asSrgb(await withCameraProfile(await camera(ADOBE_GREEN, ADOBE_CAMERA)))), [0, 255, 0], 3);
    near(await middle(await asSrgb(await withCameraProfile(await camera([128, 128, 128], ADOBE_CAMERA)))), [128, 128, 128], 2);
  });

  it("keep their details and the way they are turned", async () => {
    const sideways = turned(await camera(ADOBE_RED, ADOBE_CAMERA, 40, 20), 6);
    const fixed = await withCameraProfile(sideways);
    const meta = await sharp(fixed).metadata();
    expect(meta.orientation).toBe(6);
    expect(meta.exif).toEqual((await sharp(sideways).metadata()).exif);
    const upright = await sharp(fixed).rotate().toBuffer({ resolveWithObject: true });
    expect([upright.info.width, upright.info.height]).toEqual([20, 40]);
  });

  it("leaves every other picture exactly as it was", async () => {
    const srgb = await camera([40, 200, 60], SRGB_CAMERA);
    expect(await withCameraProfile(srgb)).toBe(srgb);

    const plain = await jpeg(flat([40, 200, 60]));
    expect(await withCameraProfile(plain)).toBe(plain);

    const unmarked = await camera(ADOBE_RED, UNMARKED);
    expect(await withCameraProfile(unmarked)).toBe(unmarked);

    const tagged = await jpeg(flat([40, 200, 60]).withExif(ADOBE_CAMERA).withIccProfile("p3"));
    expect((await sharp(tagged).metadata()).icc).toBeDefined();
    expect(await withCameraProfile(tagged)).toBe(tagged);

    const grey = await jpeg(flat([90, 90, 90]).withExif(ADOBE_CAMERA).toColourspace("b-w"));
    expect((await sharp(grey).metadata()).channels).toBe(1);
    expect(await withCameraProfile(grey)).toBe(grey);

    const png = await flat([40, 200, 60]).withExif(ADOBE_CAMERA).png().toBuffer();
    expect(await withCameraProfile(png)).toBe(png);

    for (const broken of [Buffer.alloc(0), Buffer.from([0xff, 0xd8]), Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x00, 0x00]), Buffer.from("not a picture")]) {
      expect(await withCameraProfile(broken)).toBe(broken);
    }
  });
});

describe("thumbnails and resized copies", () => {
  let fake: FakeS3;
  const B = "family-drive";
  beforeEach(() => {
    ({ fake } = freshEnv());
  });

  async function made(files: Record<string, Buffer>) {
    const { owner, bucketId } = await setupOwner(fake);
    for (const [key, body] of Object.entries(files)) fake.put(B, key, body);
    await scan(owner, bucketId);
    const bucket = getBucket(bucketId);
    const out: Record<string, { thumb: Rgb; preview: Rgb }> = {};
    for (const o of getDb().prepare("select * from objects where kind = 'image' order by key").all() as ObjectRow[]) {
      expect(await makeThumb(bucket, o)).toBe("ok");
      const row = getDb().prepare("select * from objects where bucket_id = ? and key = ?").get(bucketId, o.key) as ObjectRow;
      const preview = await previewFor(bucket, row);
      out[o.key] = { thumb: await middle(fs.readFileSync(thumbFile(bucketId, row.thumb!))), preview: await middle(preview!) };
    }
    return out;
  }

  it("show an Adobe RGB photo in its real colours, with or without a profile attached", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drey-icc-"));
    const adobe = path.join(dir, "adobe.icc");
    fs.writeFileSync(adobe, adobeRgbProfile());
    const attached = await jpeg(flat([255, 0, 0]).withIccProfile(adobe));
    near(await middle(await sharp(attached, { ignoreIcc: true }).png().toBuffer()), ADOBE_RED, 3);

    const got = await made({
      "Photos/_DSC0001.JPG": await camera(ADOBE_RED, ADOBE_CAMERA),
      "Photos/_DSC0002.JPG": await camera(ADOBE_GREEN, ADOBE_CAMERA),
      "Photos/_DSC0003.JPG": attached,
    });
    fs.rmSync(dir, { recursive: true, force: true });
    for (const shown of [got["Photos/_DSC0001.JPG"], got["Photos/_DSC0003.JPG"]]) {
      near(shown.thumb, [255, 0, 0], 6);
      near(shown.preview, [255, 0, 0], 6);
    }
    near(got["Photos/_DSC0002.JPG"].thumb, [0, 255, 0], 6);
    near(got["Photos/_DSC0002.JPG"].preview, [0, 255, 0], 6);
  });

  it("convert wide-colour phone pictures and leave ordinary ones alone", async () => {
    const colour: Rgb = [40, 200, 60];
    const got = await made({
      "Photos/phone.png": await flat(colour).withIccProfile("p3").png().toBuffer(),
      "Photos/deep.png": await flat(colour).withIccProfile("p3").toColourspace("rgb16").png().toBuffer(),
      "Photos/DSC_0004.JPG": await camera(colour, SRGB_CAMERA),
      "Photos/plain.jpg": await jpeg(flat(colour)),
      "Photos/scan.jpg": await camera(colour, UNMARKED),
    });
    expect(Object.keys(got)).toHaveLength(5);
    for (const shown of Object.values(got)) {
      near(shown.thumb, colour, 6);
      near(shown.preview, colour, 6);
    }
  });

  it("still turn a sideways Adobe RGB photo upright", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put(B, "Photos/_DSC0005.JPG", turned(await camera(ADOBE_RED, ADOBE_CAMERA, 40, 20), 6));
    await scan(owner, bucketId);
    const o = getDb().prepare("select * from objects where kind = 'image'").get() as ObjectRow;
    await makeThumb(getBucket(bucketId), o);
    const row = getDb().prepare("select * from objects where key = ?").get(o.key) as ObjectRow;
    const thumb = await sharp(fs.readFileSync(thumbFile(bucketId, row.thumb!))).metadata();
    expect([thumb.width, thumb.height]).toEqual([20, 40]);
    expect([row.width, row.height]).toEqual([20, 40]);
  });
});

describe("an edited copy of an Adobe RGB camera photo", () => {
  const edit: ImageEdit = { rotate: 90, flipH: false, flipV: false, crop: null, adjust: { brightness: 0, contrast: 0, warmth: 0 } };

  it("keeps the photo's real colours, since the saved copy carries no camera details", async () => {
    const saved = await renderEdit(await camera(ADOBE_RED, ADOBE_CAMERA, 40, 20), "jpg", edit);
    const meta = await sharp(saved).metadata();
    expect([meta.width, meta.height, meta.icc, meta.exif]).toEqual([20, 40, undefined, undefined]);
    near(await middle(saved), [255, 0, 0], 4);
  });

  it("does not touch the colours of an ordinary photo", async () => {
    near(await middle(await renderEdit(await camera([40, 200, 60], SRGB_CAMERA), "jpg", edit)), [40, 200, 60], 4);
  });
});
