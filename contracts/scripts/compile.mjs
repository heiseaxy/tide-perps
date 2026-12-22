import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import wabt from "wabt";
import { xdr, contract } from "@stellar/stellar-sdk";
const source = readFileSync("tide.wat", "utf8");
const mod = (await wabt()).parseWat("tide.wat", source);
mod.resolveNames();
mod.validate();
const { buffer } = mod.toBinary({});
function leb(n) {
  const bytes = [];
  do {
    bytes.push((n & 127) | (n > 127 ? 128 : 0));
    n >>>= 7;
  } while (n);
  return Buffer.from(bytes);
}
function section(name, ...items) {
  const body = Buffer.concat([
    leb(name.length),
    Buffer.from(name),
    ...items.map((x) => x.toXDR()),
  ]);
  return Buffer.concat([Buffer.of(0), leb(body.length), body]);
}
const meta = xdr.ScEnvMetaEntry.scEnvMetaKindInterfaceVersion(
  new xdr.ScEnvMetaEntryInterfaceVersion({ protocol: 23, preRelease: 0 }),
);
const u32 = xdr.ScSpecTypeDef.scSpecTypeU32(),
  i32 = xdr.ScSpecTypeDef.scSpecTypeI32(),
  u64 = xdr.ScSpecTypeDef.scSpecTypeU64(),
  owner = xdr.ScSpecTypeDef.scSpecTypeAddress();
function fn(name, args, result) {
  const inputs = Object.entries(args).map(
    ([name, type]) => new xdr.ScSpecFunctionInputV0({ doc: "", name, type }),
  );
  return xdr.ScSpecEntry.scSpecEntryFunctionV0(
    new xdr.ScSpecFunctionV0({ doc: "", name, inputs, outputs: [result] }),
  );
}
const fields = { entry: u32, margin: u32, flags: u32 };
const bytes = Buffer.concat([
  buffer,
  section("contractenvmetav0", meta),
  section(
    "contractspecv0",
    fn("quote", { ...fields, exit: u32 }, i32),
    fn("open", { owner, ...fields }, u64),
    fn("position", { owner }, u64),
    fn("close", { owner, exit: u32 }, i32),
  ),
]);
const wasm = new WebAssembly.Module(bytes);
const spec = await contract.Spec.fromWasm(bytes);
for (const name of ["quote", "open", "position", "close"])
  if (
    !spec.getFunc(name) ||
    !WebAssembly.Module.exports(wasm).some((e) => e.name === name)
  )
    throw Error(name);
writeFileSync("tide.wasm", bytes);
console.log(
  "Verified Soroban spec & WASM exports:",
  bytes.length,
  "bytes, SHA256",
  createHash("sha256").update(bytes).digest("hex"),
);
