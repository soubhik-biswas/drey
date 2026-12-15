import { describe, expect, it } from "vitest";
import { fileBehind } from "@/components/viewer/OpenAhead";

const ORIGIN = "http://localhost:3000";
const link = (pathname: string) => ({ pathname });

describe("the file behind a pressed tile", () => {
  it("is read from the tile's own small picture", () => {
    expect(fileBehind(link("/v/family-drive/Photos/Goa%202026/DSC_4001.jpg"), "/api/v1/thumb?bucket=3&key=Photos%2FGoa+2026%2FDSC_4001.jpg", ORIGIN)).toEqual({
      bucketId: 3,
      key: "Photos/Goa 2026/DSC_4001.jpg",
    });
    expect(fileBehind(link("/v/family-drive/a.jpg"), `${ORIGIN}/api/v1/thumb?bucket=1&key=a.jpg`, ORIGIN)).toEqual({ bucketId: 1, key: "a.jpg" });
  });

  it("is nothing when the picture belongs to another file or is not a small copy", () => {
    expect(fileBehind(link("/v/family-drive/Photos/b.jpg"), "/api/v1/thumb?bucket=1&key=Photos%2Fa.jpg", ORIGIN)).toBeNull();
    expect(fileBehind(link("/v/family-drive/a.jpg"), "/api/v1/preview?bucket=1&key=a.jpg", ORIGIN)).toBeNull();
    expect(fileBehind(link("/v/family-drive/a.jpg"), "/api/v1/thumb?bucket=x&key=a.jpg", ORIGIN)).toBeNull();
    expect(fileBehind(link("/v/family-drive/a.jpg"), "/api/v1/thumb?bucket=1", ORIGIN)).toBeNull();
    expect(fileBehind(link("/v/family-drive/bad%E0%A4%A.jpg"), "/api/v1/thumb?bucket=1&key=a.jpg", ORIGIN)).toBeNull();
    expect(fileBehind(null, "/api/v1/thumb?bucket=1&key=a.jpg", ORIGIN)).toBeNull();
    expect(fileBehind(link("/v/family-drive/a.jpg"), null, ORIGIN)).toBeNull();
  });
});
