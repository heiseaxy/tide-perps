#![no_std]
//! Tide: perpetuals on a protocol's total value locked (TVL).
//!
//! - Traders deposit a dollar token into their own balance. Only they can withdraw it.
//! - A pool is the other side of every trade. It sets aside each position's largest
//!   possible win when it opens, so a winner can always be paid.
//! - The admin lists markets by their DefiLlama slug. A market can be halted, never removed.
//! - TVL comes only from the feeder. Old marks are refused and each update is limited.
//!   Every market has its own mark and time, so one dead feed does not stop the others.
//! - There is no upgrade function, and the admin cannot touch traders' balances or margin.
//!
//! Calls never extend storage lifetimes, because Testnet rent is high and traders would pay it.
//! An account unused for about a week is archived, not deleted: its next call restores it.
//!
//! Money has 7 decimals and moves in whole cents. A mark is TVL in units of $100.
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    token::TokenClient, Address, Env, String, Vec,
};

const CENT: i128 = 100_000;
pub const MAX_MARKETS: u32 = 50; // every trade loads the whole list
const MAX_SLUG: usize = 48;
const MIN_MARGIN: i128 = 100 * CENT;
const MAX_MARGIN: i128 = 1_000_000 * CENT;
const MAX_LEVERAGE: u32 = 5;
const MAX_POSITIONS: u32 = 10;
/// Trades and liquidations need a mark at most this old.
const MAX_AGE: u64 = 30 * 60;
/// If the feed has been dead this long, traders may close at the last known mark.
const FEED_DEAD: u64 = 24 * 60 * 60;
/// One update may move a mark by at most 10%, and updates are at least 4 minutes apart.
const MAX_STEP_BPS: u64 = 1_000;
const MIN_GAP: u64 = 240;
const MAX_MARK: u64 = 10_000_000_000; // $1T
/// A position is liquidated once it has lost 90% of its margin.
const LIQUIDATE_PCT: i128 = 90;

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq)]
#[repr(u32)]
pub enum Error {
    BadAmount = 1,
    InsufficientBalance = 2,
    BadMarket = 3,
    BadLeverage = 4,
    TooManyPositions = 5,
    NoSuchPosition = 6,
    StaleMark = 7,
    PriceMoved = 8,
    PoolFull = 9,
    NotLiquidatable = 10,
    Paused = 11,
    BadMarks = 12,
    TooSoon = 13,
    NoPendingAdmin = 14,
    Halted = 15,
    BadSlug = 16,
    AlreadyListed = 17,
    TooManyMarkets = 18,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Position {
    pub id: u32,
    pub market: u32,
    pub long: bool,
    pub margin: i128,
    pub leverage: u32,
    pub entry: u64,
    pub opened: u64,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Account {
    pub balance: i128,
    pub positions: Vec<Position>,
}

/// A market's number is its place in the list, so the list only grows.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Market {
    /// The protocol's name in DefiLlama's addresses, e.g. "lido".
    pub slug: String,
    /// 0 until the first update.
    pub mark: u64,
    pub at: u64,
    /// No new positions; closing and liquidation keep working.
    pub halted: bool,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct State {
    pub admin: Address,
    pub pending_admin: Option<Address>,
    pub feeder: Address,
    pub token: Address,
    pub paused: bool,
    /// The pool's money, including what is set aside for open positions.
    pub pool: i128,
    pub reserved: i128,
    pub next_id: u32,
    pub markets: Vec<Market>,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    State,
    Account(Address),
}

#[contractevent]
pub struct Deposited {
    #[topic]
    pub user: Address,
    pub amount: i128,
}
#[contractevent]
pub struct Withdrawn {
    #[topic]
    pub user: Address,
    pub amount: i128,
}
#[contractevent]
pub struct Opened {
    #[topic]
    pub user: Address,
    pub id: u32,
    pub market: u32,
    pub long: bool,
    pub margin: i128,
    pub leverage: u32,
    pub entry: u64,
}
#[contractevent]
pub struct Closed {
    #[topic]
    pub user: Address,
    pub id: u32,
    pub market: u32,
    pub long: bool,
    pub margin: i128,
    pub leverage: u32,
    pub entry: u64,
    pub exit: u64,
    pub pnl: i128,
    pub opened: u64,
    pub liquidated: bool,
    pub bounty: i128,
}
#[contractevent]
pub struct MarketAdded {
    pub market: u32,
    pub slug: String,
}
/// One mark per market; 0 where there was no reading.
#[contractevent]
pub struct MarksSet {
    pub marks: Vec<u64>,
}

fn load(env: &Env) -> State {
    env.storage().instance().get(&Key::State).unwrap()
}
fn save(env: &Env, s: &State) {
    env.storage().instance().set(&Key::State, s);
}
fn account(env: &Env, user: &Address) -> Account {
    env.storage()
        .persistent()
        .get(&Key::Account(user.clone()))
        .unwrap_or(Account { balance: 0, positions: Vec::new(env) })
}
fn store(env: &Env, user: &Address, a: &Account) {
    env.storage().persistent().set(&Key::Account(user.clone()), a);
}
fn fail(env: &Env, ok: bool, e: Error) {
    if !ok {
        panic_with_error!(env, e);
    }
}
fn whole_cents(env: &Env, n: i128) {
    fail(env, n > 0 && n % CENT == 0, Error::BadAmount);
}
fn market(env: &Env, s: &State, i: u32) -> Market {
    match s.markets.get(i) {
        Some(m) => m,
        None => panic_with_error!(env, Error::BadMarket),
    }
}
fn age(env: &Env, m: &Market) -> u64 {
    env.ledger().timestamp().saturating_sub(m.at)
}
fn size(p: &Position) -> i128 {
    p.margin * p.leverage as i128
}
/// Rounded down to a cent. A loss stops at the margin and a win at the position size.
fn profit(p: &Position, mark: u64) -> i128 {
    let change = mark as i128 - p.entry as i128;
    let change = if p.long { change } else { -change };
    let raw = (size(p) * change).div_euclid(p.entry as i128 * CENT) * CENT;
    raw.clamp(-p.margin, size(p))
}
fn find(env: &Env, a: &Account, id: u32) -> u32 {
    match a.positions.iter().position(|p| p.id == id) {
        Some(i) => i as u32,
        None => panic_with_error!(env, Error::NoSuchPosition),
    }
}
/// Remove a position and settle it with the pool. Returns what is left of the margin plus P&L.
fn settle(s: &mut State, a: &mut Account, index: u32, mark: u64) -> (Position, i128, i128) {
    let p = a.positions.get(index).unwrap();
    a.positions.remove(index);
    let pnl = profit(&p, mark);
    s.pool -= pnl;
    s.reserved -= size(&p);
    let left = p.margin + pnl;
    (p, pnl, left)
}

#[contract]
pub struct Tide;

#[contractimpl]
impl Tide {
    pub fn __constructor(env: Env, admin: Address, feeder: Address, token: Address) {
        save(
            &env,
            &State {
                admin,
                pending_admin: None,
                feeder,
                token,
                paused: false,
                pool: 0,
                reserved: 0,
                next_id: 1,
                markets: Vec::new(&env),
            },
        );
    }

    // ---- traders ----

    pub fn deposit(env: Env, user: Address, amount: i128) -> i128 {
        user.require_auth();
        whole_cents(&env, amount);
        let s = load(&env);
        fail(&env, !s.paused, Error::Paused);
        let mut a = account(&env, &user);
        a.balance += amount;
        store(&env, &user, &a);
        TokenClient::new(&env, &s.token).transfer(&user, env.current_contract_address(), &amount);
        Deposited { user, amount }.publish(&env);
        a.balance
    }

    /// Always available, even when trading is paused or the feed is down.
    pub fn withdraw(env: Env, user: Address, amount: i128) -> i128 {
        user.require_auth();
        whole_cents(&env, amount);
        let s = load(&env);
        let mut a = account(&env, &user);
        fail(&env, a.balance >= amount, Error::InsufficientBalance);
        a.balance -= amount;
        store(&env, &user, &a);
        TokenClient::new(&env, &s.token).transfer(&env.current_contract_address(), &user, &amount);
        Withdrawn { user, amount }.publish(&env);
        a.balance
    }

    /// `limit` is the worst mark the trader accepts: a long's highest entry, a short's lowest.
    pub fn open(
        env: Env,
        user: Address,
        market: u32,
        long: bool,
        margin: i128,
        leverage: u32,
        limit: u64,
    ) -> Position {
        user.require_auth();
        whole_cents(&env, margin);
        fail(&env, (MIN_MARGIN..=MAX_MARGIN).contains(&margin), Error::BadAmount);
        fail(&env, (1..=MAX_LEVERAGE).contains(&leverage), Error::BadLeverage);
        let mut s = load(&env);
        fail(&env, !s.paused, Error::Paused);
        let m = self::market(&env, &s, market);
        fail(&env, !m.halted, Error::Halted);
        fail(&env, m.mark > 0 && age(&env, &m) <= MAX_AGE, Error::StaleMark);
        let entry = m.mark;
        fail(&env, if long { entry <= limit } else { entry >= limit }, Error::PriceMoved);
        let mut a = account(&env, &user);
        fail(&env, a.positions.len() < MAX_POSITIONS, Error::TooManyPositions);
        fail(&env, a.balance >= margin, Error::InsufficientBalance);
        let p = Position {
            id: s.next_id,
            market,
            long,
            margin,
            leverage,
            entry,
            opened: env.ledger().timestamp(),
        };
        fail(&env, s.pool - s.reserved >= size(&p), Error::PoolFull);
        s.reserved += size(&p);
        s.next_id += 1;
        a.balance -= margin;
        a.positions.push_front(p.clone());
        save(&env, &s);
        store(&env, &user, &a);
        Opened { user, id: p.id, market, long, margin, leverage, entry }.publish(&env);
        p
    }

    /// `limit` is the worst exit mark: a long's lowest, a short's highest. Returns the P&L.
    pub fn close(env: Env, user: Address, id: u32, limit: u64) -> i128 {
        user.require_auth();
        let mut s = load(&env);
        let mut a = account(&env, &user);
        let index = find(&env, &a, id);
        let m = market(&env, &s, a.positions.get(index).unwrap().market);
        let (old, exit) = (age(&env, &m), m.mark);
        fail(&env, old <= MAX_AGE || old > FEED_DEAD, Error::StaleMark);
        let (p, pnl, left) = settle(&mut s, &mut a, index, exit);
        fail(&env, if p.long { exit >= limit } else { exit <= limit }, Error::PriceMoved);
        a.balance += left;
        save(&env, &s);
        store(&env, &user, &a);
        Self::closed(&env, user, p, exit, pnl, false, 0);
        pnl
    }

    /// Anyone may call this. The caller earns up to 1% of the margin; the trader keeps the rest.
    pub fn liquidate(env: Env, keeper: Address, user: Address, id: u32) -> i128 {
        keeper.require_auth();
        let mut s = load(&env);
        let mut a = account(&env, &user);
        let index = find(&env, &a, id);
        let m = market(&env, &s, a.positions.get(index).unwrap().market);
        let exit = m.mark;
        fail(&env, age(&env, &m) <= MAX_AGE, Error::StaleMark);
        let (p, pnl, left) = settle(&mut s, &mut a, index, exit);
        fail(&env, -pnl * 100 >= p.margin * LIQUIDATE_PCT, Error::NotLiquidatable);
        let bounty = left.min(p.margin / 100 / CENT * CENT);
        a.balance += left - bounty;
        save(&env, &s);
        store(&env, &user, &a);
        if bounty > 0 {
            TokenClient::new(&env, &s.token).transfer(
                &env.current_contract_address(),
                &keeper,
                &bounty,
            );
        }
        Self::closed(&env, user, p, exit, pnl, true, bounty);
        bounty
    }

    // ---- feed ----

    /// One mark per market, in order. 0 means no reading: that market keeps its mark and ages.
    pub fn set_marks(env: Env, marks: Vec<u64>) {
        let mut s = load(&env);
        s.feeder.require_auth();
        fail(&env, marks.len() == s.markets.len(), Error::BadMarks);
        for (i, new) in marks.iter().enumerate() {
            if new == 0 {
                continue;
            }
            let mut m = s.markets.get(i as u32).unwrap();
            fail(&env, new <= MAX_MARK, Error::BadMarks);
            if m.mark > 0 {
                fail(&env, age(&env, &m) >= MIN_GAP, Error::TooSoon);
                let step = new.abs_diff(m.mark) * 10_000;
                fail(&env, step <= m.mark * MAX_STEP_BPS, Error::BadMarks);
            }
            m.mark = new;
            m.at = env.ledger().timestamp();
            s.markets.set(i as u32, m);
        }
        save(&env, &s);
        MarksSet { marks }.publish(&env);
    }

    // ---- pool and admin ----

    /// Add money to the pool. It becomes the pool's; there are no shares.
    pub fn fund(env: Env, from: Address, amount: i128) {
        from.require_auth();
        whole_cents(&env, amount);
        let mut s = load(&env);
        s.pool += amount;
        save(&env, &s);
        TokenClient::new(&env, &s.token).transfer(&from, env.current_contract_address(), &amount);
    }

    /// The admin can take out only pool money that no open position needs.
    pub fn defund(env: Env, amount: i128) {
        whole_cents(&env, amount);
        let mut s = load(&env);
        s.admin.require_auth();
        fail(&env, s.pool - s.reserved >= amount, Error::PoolFull);
        s.pool -= amount;
        save(&env, &s);
        TokenClient::new(&env, &s.token).transfer(
            &env.current_contract_address(),
            &s.admin,
            &amount,
        );
    }

    /// List a protocol by its DefiLlama slug. It trades once the feeder posts its first mark.
    pub fn add_market(env: Env, slug: String) -> u32 {
        let mut s = load(&env);
        s.admin.require_auth();
        let n = slug.len() as usize;
        fail(&env, (1..=MAX_SLUG).contains(&n), Error::BadSlug);
        let mut text = [0u8; MAX_SLUG];
        slug.copy_into_slice(&mut text[..n]);
        let plain = |c: &u8| matches!(c, b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.');
        fail(&env, text[..n].iter().all(plain), Error::BadSlug);
        fail(&env, s.markets.iter().all(|m| m.slug != slug), Error::AlreadyListed);
        let market = s.markets.len();
        fail(&env, market < MAX_MARKETS, Error::TooManyMarkets);
        s.markets.push_back(Market { slug: slug.clone(), mark: 0, at: 0, halted: false });
        save(&env, &s);
        MarketAdded { market, slug }.publish(&env);
        market
    }

    /// Stops new positions in one market. Closing and liquidation keep working.
    pub fn set_halted(env: Env, market: u32, halted: bool) {
        let mut s = load(&env);
        s.admin.require_auth();
        let mut m = self::market(&env, &s, market);
        m.halted = halted;
        s.markets.set(market, m);
        save(&env, &s);
    }

    /// Stops new deposits and new positions. Closing and withdrawing keep working.
    pub fn set_paused(env: Env, paused: bool) {
        let mut s = load(&env);
        s.admin.require_auth();
        s.paused = paused;
        save(&env, &s);
    }

    pub fn set_feeder(env: Env, feeder: Address) {
        let mut s = load(&env);
        s.admin.require_auth();
        s.feeder = feeder;
        save(&env, &s);
    }

    pub fn propose_admin(env: Env, new_admin: Address) {
        let mut s = load(&env);
        s.admin.require_auth();
        s.pending_admin = Some(new_admin);
        save(&env, &s);
    }

    pub fn accept_admin(env: Env) {
        let mut s = load(&env);
        let Some(new) = s.pending_admin.clone() else {
            panic_with_error!(&env, Error::NoPendingAdmin)
        };
        new.require_auth();
        s.admin = new;
        s.pending_admin = None;
        save(&env, &s);
    }

    // ---- views ----

    pub fn state(env: Env) -> State {
        load(&env)
    }
    pub fn account(env: Env, user: Address) -> Account {
        account(&env, &user)
    }

    fn closed(
        env: &Env,
        user: Address,
        p: Position,
        exit: u64,
        pnl: i128,
        liquidated: bool,
        bounty: i128,
    ) {
        Closed {
            user,
            id: p.id,
            market: p.market,
            long: p.long,
            margin: p.margin,
            leverage: p.leverage,
            entry: p.entry,
            exit,
            pnl,
            opened: p.opened,
            liquidated,
            bounty,
        }
        .publish(env);
    }
}

#[cfg(test)]
mod test;
