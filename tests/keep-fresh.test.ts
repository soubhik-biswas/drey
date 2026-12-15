import { describe, expect, it } from "vitest";
import { keepFresh } from "@/client/keep-fresh";

function setup(goodFor = 1000, limit = 60) {
  let clock = 0;
  const asked: string[] = [];
  const fail = new Set<string>();
  const kept = keepFresh<string>(
    async (id) => {
      asked.push(id);
      if (fail.has(id)) throw new Error("no");
      return `${id}#${asked.length}`;
    },
    { goodFor, limit, now: () => clock },
  );
  return { kept, asked, fail, tick: (ms: number) => (clock += ms) };
}

describe("answers kept for a short while", () => {
  it("asks once and answers at once while the answer is still good", async () => {
    const { kept, asked, tick } = setup();
    expect(kept.ready("a")).toBeNull();
    expect(await kept.get("a")).toBe("a#1");
    tick(999);
    expect(kept.ready("a")).toBe("a#1");
    expect(await kept.get("a")).toBe("a#1");
    expect(asked).toEqual(["a"]);
  });

  it("asks again once the answer is old, or when a fresh one is wanted", async () => {
    const { kept, asked, tick } = setup();
    await kept.get("a");
    tick(1001);
    expect(kept.ready("a")).toBeNull();
    expect(await kept.get("a")).toBe("a#2");
    expect(await kept.get("a", { fresh: true })).toBe("a#3");
    expect(kept.ready("a")).toBe("a#3");
    expect(asked).toHaveLength(3);
  });

  it("shares one request between everyone who asks while it is on its way", async () => {
    const { kept, asked } = setup();
    const [one, two] = await Promise.all([kept.get("a"), kept.get("a")]);
    expect(one).toBe(two);
    expect(asked).toEqual(["a"]);
  });

  it("never keeps a failure", async () => {
    const { kept, asked, fail } = setup();
    fail.add("a");
    await expect(kept.get("a")).rejects.toThrow("no");
    expect(kept.ready("a")).toBeNull();
    fail.clear();
    expect(await kept.get("a")).toBe("a#2");
    expect(asked).toHaveLength(2);
  });

  it("lets a late answer lose to a newer one for the same thing", async () => {
    let release: (v: string) => void = () => {};
    let calls = 0;
    const kept = keepFresh<string>(() => (++calls === 1 ? new Promise((r) => (release = r)) : Promise.resolve("new")));
    const slow = kept.get("a");
    expect(await kept.get("a", { fresh: true })).toBe("new");
    release("old");
    expect(await slow).toBe("old");
    expect(kept.ready("a")).toBe("new");
  });

  it("takes a value handed to it, and forgets the oldest past its limit", async () => {
    const { kept } = setup(1000, 2);
    kept.keep("a", "A");
    kept.keep("b", "B");
    kept.keep("c", "C");
    expect(kept.ready("a")).toBeNull();
    expect(kept.ready("b")).toBe("B");
    expect(kept.ready("c")).toBe("C");
    kept.drop("c");
    expect(kept.ready("c")).toBeNull();
  });
});
