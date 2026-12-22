import {
  Networks,
  StellarWalletsKit,
  SwkAppDarkTheme,
} from "@creit.tech/stellar-wallets-kit";
import { VarialModule } from "@creit.tech/stellar-wallets-kit/modules/varial";
import { MetaMaskModule } from "@creit.tech/stellar-wallets-kit/modules/metamask";
import { xBullModule } from "@creit.tech/stellar-wallets-kit/modules/xbull";
import { AlbedoModule } from "@creit.tech/stellar-wallets-kit/modules/albedo";
import { HanaModule } from "@creit.tech/stellar-wallets-kit/modules/hana";
const key = "tide.wallet";
StellarWalletsKit.init({
  network: Networks.TESTNET,
  modules: [
    new VarialModule(),
    new MetaMaskModule(),
    new xBullModule(),
    new AlbedoModule(),
    new HanaModule(),
  ],
  theme: {
    ...SwkAppDarkTheme,
    background: "#12100e",
    "background-secondary": "#1d1916",
    foreground: "#f3edd8",
    "foreground-strong": "#f3edd8",
    "foreground-secondary": "#aca899",
    border: "#53514a",
    primary: "#fd8a46",
    "primary-foreground": "#160a04",
    "border-radius": "0",
    "font-family": '"Manrope Variable", sans-serif',
  },
  authModal: { showInstallLabel: true },
});
/** The wallet connected on the last visit. Nothing is signed or opened here. */
export async function restore() {
  if (!localStorage.getItem(key)) return "";
  try {
    return (await StellarWalletsKit.getAddress()).address;
  } catch {
    localStorage.removeItem(key);
    return "";
  }
}
export async function connectWallet() {
  const { address } = await StellarWalletsKit.authModal();
  localStorage.setItem(key, address);
  return address;
}
export async function disconnectWallet() {
  localStorage.removeItem(key);
  await StellarWalletsKit.disconnect().catch(() => {});
}
export const signer =
  (address: string) => (xdr: string, opts?: { networkPassphrase?: string }) =>
    StellarWalletsKit.signTransaction(xdr, {
      networkPassphrase: opts?.networkPassphrase ?? Networks.TESTNET,
      address,
    });
