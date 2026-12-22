import { readFileSync } from "node:fs";
import { contract, rpc, Networks, type Keypair } from "@stellar/stellar-sdk";
const file = (p: string) =>
  JSON.parse(readFileSync(new URL("../../../" + p, import.meta.url), "utf8"));
export const deployment = file(
  process.env.TIDE_DEPLOYMENT || "deployment.json",
) as {
  tide: string;
  token: string;
  feeder: string;
  startLedger: number;
};
export const rpcUrl =
  process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
export const server = new rpc.Server(rpcUrl, { timeout: 15000 });
export type ChainPosition = {
  id: number;
  market: number;
  long: boolean;
  margin: bigint;
  leverage: number;
  entry: bigint;
  opened: bigint;
};
export type ChainState = {
  marks: bigint[];
  marks_at: bigint;
  pool: bigint;
  reserved: bigint;
  paused: boolean;
};
type Call<T> = Promise<contract.AssembledTransaction<T>>;
export type TideContract = {
  state(): Call<ChainState>;
  account(a: { user: string }): Call<{
    balance: bigint;
    positions: ChainPosition[];
  }>;
  set_marks(a: { marks: bigint[] }): Call<void>;
  liquidate(a: { keeper: string; user: string; id: number }): Call<bigint>;
};
export function tide(signer: Keypair) {
  return new contract.Client(
    new contract.Spec(file("contracts/spec.json").tide),
    {
      contractId: deployment.tide,
      networkPassphrase: Networks.TESTNET,
      rpcUrl,
      server,
      publicKey: signer.publicKey(),
      signTransaction: signer,
    },
  ) as unknown as TideContract;
}
