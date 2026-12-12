import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { sha256Bytes } from "../src/sha256.ts";

test("LAN manifest hashing agrees with the SHA-256 test vectors and block boundaries", () => {
  const hex = (bytes: Uint8Array) => Buffer.from(sha256Bytes(bytes)).toString("hex");
  assert.equal(hex(Buffer.from("")), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(hex(Buffer.from("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(hex(Buffer.alloc(1000000, 0x61)), "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0");
  for (const size of [1, 55, 56, 63, 64, 65, 128, 1025]) {
    const bytes = Buffer.from(Array.from({length:size}, (_, i) => i & 255));
    assert.equal(hex(bytes), createHash("sha256").update(bytes).digest("hex"));
  }
});
