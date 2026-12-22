import {
  getNetwork,
  requestAccess,
  signTransaction,
} from "@stellar/freighter-api";
import {
  Address,
  BASE_FEE,
  Contract,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  rpc,
} from "@stellar/stellar-sdk";
const net = Networks.TESTNET;
const server = new rpc.Server("https://soroban-testnet.stellar.org", {
  timeout: 15000,
});
export async function interact(
  method: "position" | "open" | "close",
  args: number[],
  expected?: string,
) {
  const { address, error } = await requestAccess();
  if (error || !address)
    throw Error("Connect a funded Freighter Testnet account.");
  if (expected && expected !== address)
    throw Error("Wallet changed. Reconnect and check the position.");
  if ((await getNetwork()).networkPassphrase !== net)
    throw Error("Switch Freighter to Stellar Testnet.");
  const account = await server.getAccount(address);
  const contract = new Contract(import.meta.env.VITE_CONTRACT_ID);
  const op = contract.call(
    method,
    new Address(address).toScVal(),
    ...args.map((n) => nativeToScVal(n, { type: "u32" })),
  );
  const tx = new TransactionBuilder(account, {
    networkPassphrase: net,
    fee: BASE_FEE,
  })
    .addOperation(op)
    .setTimeout(120)
    .build();
  if (method === "position") {
    const sim = await server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(sim) || !sim.result)
      throw Error("Could not read position. Check the Testnet contract.");
    return {
      address,
      value: BigInt(scValToNative(sim.result.retval)),
      hash: "",
    };
  }
  const prepared = await server.prepareTransaction(tx);
  const signed = await signTransaction(prepared.toXDR(), {
    address,
    networkPassphrase: net,
  });
  if (signed.error || !signed.signedTxXdr)
    throw Error("Signature cancelled or unavailable.");
  const submitted = await server.sendTransaction(
    TransactionBuilder.fromXDR(signed.signedTxXdr, net),
  );
  if (!["PENDING", "DUPLICATE"].includes(submitted.status))
    throw Error(`Testnet submission: ${submitted.status}`);
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const result = await server.getTransaction(submitted.hash);
    if (result.status === "SUCCESS" && result.returnValue)
      return {
        address,
        hash: submitted.hash,
        value: BigInt(scValToNative(result.returnValue)),
      };
    if (result.status === "FAILED")
      throw Error(`Testnet failure: ${submitted.hash}`);
  }
  throw Error(`Pending: ${submitted.hash}. Read position before retrying.`);
}
