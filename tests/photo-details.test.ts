import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { storageName } from "@/components/library/util";
import { shutterLabel, tidyCamera, tidyCameraLabel } from "@/lib/camera-name";
import { cameraLabel, readPhotoTags } from "@/lib/exif";

describe("photo details", () => {
  it("names the camera once", () => {
    expect(tidyCamera("NIKON CORPORATION NIKON Z 6_2")).toBe("NIKON Z 6_2");
    expect(tidyCamera("Canon Canon EOS R5")).toBe("Canon EOS R5");
    expect(tidyCamera("Apple iPhone 15 Pro")).toBe("Apple iPhone 15 Pro");
    expect(tidyCameraLabel("NIKON CORPORATION NIKON Z 6_2 · 35 mm · f/2.8")).toBe("NIKON Z 6_2 · 35 mm · f/2.8");
  });

  it("shows the shutter speed with the other settings", () => {
    expect(shutterLabel(1 / 250)).toBe("1/250 s");
    expect(shutterLabel(0.5)).toBe("1/2 s");
    expect(shutterLabel(2)).toBe("2 s");
    expect(shutterLabel(1.3)).toBe("1.3 s");
    expect(cameraLabel({ make: "NIKON CORPORATION", model: "NIKON Z 6_2", focal35: 35, fNumber: 2.8, exposure: 0.004, iso: 100 })).toBe("NIKON Z 6_2 · 35 mm · f/2.8 · 1/250 s · ISO 100");
    expect(cameraLabel({ make: "Apple", model: "iPhone 15", focal35: null, fNumber: null, iso: null })).toBe("Apple iPhone 15");
  });

  it("calls the everyday storage class Ready to open", () => {
    expect(storageName("STANDARD")).toBe("Ready to open");
    expect(storageName(null)).toBe("Ready to open");
  });
});

describe("shutter speed", () => {
  it("is read from the photo", async () => {
    const bytes = await sharp({ create: { width: 32, height: 24, channels: 3, background: "#7a9" } })
      .withExif({ IFD0: { Make: "NIKON CORPORATION", Model: "NIKON Z 6_2" }, IFD2: { ExposureTime: "1/250", FNumber: "28/10" } })
      .jpeg()
      .toBuffer();
    const tags = await readPhotoTags(bytes);
    expect(tags.exposure).toBeCloseTo(0.004, 5);
  });
});
