import { readFileSync } from "node:fs";
import { contract, rpc, Networks, type Keypair } from "@stellar/stellar-sdk";
import type { ChainMarket, ChainOrder, ChainPosition } from "../data/model.js";
const file = (p: string) =>
  JSON.parse(readFileSync(new URL("../../../" + p, import.meta.url), "utf8"));
export const deployment = file(
  process.env.TIDE_DEPLOYMENT || "deployment.json",
) as {
  tide: string;
  startLedger: number;
};
const rpcUrl =
  process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
export const server = new rpc.Server(rpcUrl, { timeout: 15000 });
export type ChainState = {
  pool: bigint;
  markets: ChainMarket[];
};
export type ChainAccount = {
  balance: bigint;
  orders: ChainOrder[];
  positions: ChainPosition[];
};
type Call<T> = Promise<contract.AssembledTransaction<T>>;
export type TideContract = {
  state(): Call<ChainState>;
  account(a: { user: string }): Call<ChainAccount>;
  set_marks(a: { marks: bigint[]; read: bigint }): Call<void>;
  fill(a: { user: string; id: number }): Call<number>;
  liquidate(a: { keeper: string; user: string; id: number }): Call<bigint>;
};
export function tide(signer?: Keypair) {
  return new contract.Client(
    new contract.Spec(file("contracts/spec.json").tide),
    {
      contractId: deployment.tide,
      networkPassphrase: Networks.TESTNET,
      rpcUrl,
      server,
      ...(signer
        ? { publicKey: signer.publicKey(), signTransaction: signer }
        : {}),
    },
  ) as unknown as TideContract;
}
