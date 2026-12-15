import { describe, expect, it } from "vitest";
import { noteShape, shapeOf } from "@/client/media-shape";

describe("the shape of a picture seen earlier", () => {
  it("is remembered under its address, however the address is written", () => {
    expect(shapeOf("/api/v1/thumb?bucket=1&key=a.jpg")).toBeNull();
    noteShape("/api/v1/thumb?bucket=1&key=a.jpg", 480, 320);
    expect(shapeOf("/api/v1/thumb?bucket=1&key=a.jpg")).toEqual({ w: 480, h: 320 });
    expect(shapeOf("http://drey/api/v1/thumb?bucket=1&key=a.jpg")).toEqual({ w: 480, h: 320 });
    expect(shapeOf("/api/v1/thumb?bucket=1&key=b.jpg")).toBeNull();
  });

  it("ignores a picture that never loaded", () => {
    noteShape("/api/v1/thumb?bucket=1&key=broken.jpg", 0, 0);
    noteShape(null, 10, 10);
    expect(shapeOf("/api/v1/thumb?bucket=1&key=broken.jpg")).toBeNull();
    expect(shapeOf(undefined)).toBeNull();
  });
});
