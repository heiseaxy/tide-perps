#![no_std]
//! Tide Test Dollar (tUSD). A SEP-41 token with a daily faucet. No value; Testnet only.
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error,
    token::TokenInterface, Address, Env, MuxedAddress, String,
};

const FAUCET_TTL: u32 = 20_000; // ledgers: a little over a day at 5 s each
pub const FAUCET: i128 = 10_000 * 10_000_000; // $10,000 with 7 decimals
const FAUCET_WAIT: u64 = 86_400;

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq)]
#[repr(u32)]
pub enum Error {
    BadAmount = 1,
    InsufficientBalance = 2,
    InsufficientAllowance = 3,
    BadExpiry = 4,
    FaucetUsedToday = 5,
}

#[contracttype]
#[derive(Clone)]
pub struct Allowance {
    pub amount: i128,
    pub until: u32,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Admin,
    Balance(Address),
    Allowance(Address, Address),
    Faucet(Address),
}

fn positive(env: &Env, n: i128) {
    if n < 0 {
        panic_with_error!(env, Error::BadAmount);
    }
}
fn read(env: &Env, who: &Address) -> i128 {
    env.storage().persistent().get(&Key::Balance(who.clone())).unwrap_or(0)
}
fn write(env: &Env, who: &Address, n: i128) {
    env.storage().persistent().set(&Key::Balance(who.clone()), &n);
}
fn debit(env: &Env, who: &Address, n: i128) {
    positive(env, n);
    let has = read(env, who);
    if has < n {
        panic_with_error!(env, Error::InsufficientBalance);
    }
    write(env, who, has - n);
}
fn credit(env: &Env, who: &Address, n: i128) {
    positive(env, n);
    write(env, who, read(env, who) + n);
}
fn spend(env: &Env, from: &Address, spender: &Address, n: i128) {
    positive(env, n);
    let key = Key::Allowance(from.clone(), spender.clone());
    let left = Token::allowance(env.clone(), from.clone(), spender.clone());
    if left < n {
        panic_with_error!(env, Error::InsufficientAllowance);
    }
    if n > 0 {
        let mut a: Allowance = env.storage().temporary().get(&key).unwrap();
        a.amount = left - n;
        env.storage().temporary().set(&key, &a);
    }
}

#[contract]
pub struct Token;

#[contractimpl]
impl Token {
    pub fn __constructor(env: Env, admin: Address) {
        env.storage().instance().set(&Key::Admin, &admin);
    }
    pub fn mint(env: Env, to: Address, amount: i128) {
        let admin: Address = env.storage().instance().get(&Key::Admin).unwrap();
        admin.require_auth();
        credit(&env, &to, amount);
    }
    /// $10,000 of test money, once a day per address.
    pub fn faucet(env: Env, to: Address) -> i128 {
        to.require_auth();
        let key = Key::Faucet(to.clone());
        let now = env.ledger().timestamp();
        let last: Option<u64> = env.storage().temporary().get(&key);
        if last.is_some_and(|t| now < t + FAUCET_WAIT) {
            panic_with_error!(&env, Error::FaucetUsedToday);
        }
        env.storage().temporary().set(&key, &now);
        env.storage().temporary().extend_ttl(&key, FAUCET_TTL, FAUCET_TTL);
        credit(&env, &to, FAUCET);
        FAUCET
    }
}

#[contractimpl]
impl TokenInterface for Token {
    fn allowance(env: Env, from: Address, spender: Address) -> i128 {
        let a: Option<Allowance> = env.storage().temporary().get(&Key::Allowance(from, spender));
        a.filter(|a| a.until >= env.ledger().sequence()).map_or(0, |a| a.amount)
    }
    fn approve(env: Env, from: Address, spender: Address, amount: i128, live_until_ledger: u32) {
        from.require_auth();
        positive(&env, amount);
        let now = env.ledger().sequence();
        if amount > 0 && live_until_ledger < now {
            panic_with_error!(&env, Error::BadExpiry);
        }
        let key = Key::Allowance(from, spender);
        env.storage().temporary().set(&key, &Allowance { amount, until: live_until_ledger });
        if amount > 0 {
            let ttl = live_until_ledger - now;
            env.storage().temporary().extend_ttl(&key, ttl, ttl);
        }
    }
    fn balance(env: Env, id: Address) -> i128 {
        read(&env, &id)
    }
    fn transfer(env: Env, from: Address, to: MuxedAddress, amount: i128) {
        from.require_auth();
        debit(&env, &from, amount);
        credit(&env, &to.address(), amount);
        event::Transfer { from, to: to.address(), amount }.publish(&env);
    }
    fn transfer_from(env: Env, spender: Address, from: Address, to: Address, amount: i128) {
        spender.require_auth();
        spend(&env, &from, &spender, amount);
        debit(&env, &from, amount);
        credit(&env, &to, amount);
        event::Transfer { from, to, amount }.publish(&env);
    }
    fn burn(env: Env, from: Address, amount: i128) {
        from.require_auth();
        debit(&env, &from, amount);
    }
    fn burn_from(env: Env, spender: Address, from: Address, amount: i128) {
        spender.require_auth();
        spend(&env, &from, &spender, amount);
        debit(&env, &from, amount);
    }
    fn decimals(_: Env) -> u32 {
        7
    }
    fn name(env: Env) -> String {
        String::from_str(&env, "Tide Test Dollar")
    }
    fn symbol(env: Env) -> String {
        String::from_str(&env, "tUSD")
    }
}

mod event {
    use soroban_sdk::{contractevent, Address};
    #[contractevent(data_format = "single-value")]
    pub struct Transfer {
        #[topic]
        pub from: Address,
        #[topic]
        pub to: Address,
        pub amount: i128,
    }
}
