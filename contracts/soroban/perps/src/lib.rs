#![no_std]
//! Tide: perpetuals on a protocol's total value locked (TVL).
//!
//! - Traders deposit a dollar token into their own balance. Only they can withdraw it.
//! - A pool is the other side of every trade. It sets aside each position's largest
//!   possible win when it opens, so a winner can always be paid.
//! - The admin lists markets by their DefiLlama slug. A market can be halted, never removed.
//! - TVL comes only from the feeder. Old marks are refused and each update is limited.
//!   Every market has its own mark and time, so one dead feed does not stop the others.
//! - Orders fill at the first TVL read after they were placed, never at one already known.
//!   Anyone may call `fill`; the price is the same whoever does.
//! - Each market's open interest, and the gap between its longs and shorts, is capped.
//! - Funding: the larger side pays, the smaller side earns the same rate, the pool keeps the rest.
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
/// One update may move a mark by at most 5%, and readings are at least a minute apart.
const MAX_STEP_BPS: u64 = 500;
const MIN_GAP: u64 = 60;
/// A step this large means the mark is still catching up with a jump, so no order fills on it.
const JUMP_BPS: u64 = 490;
/// A reading must reach the contract within this time.
const MAX_DELAY: u64 = 120;
const MAX_MARK: u64 = 10_000_000_000; // $1T
/// A position is liquidated once it has lost 90% of its margin.
const LIQUIDATE_PCT: i128 = 90;
/// Charged on the position size, once to open and once to close. Goes to the pool.
const FEE_BPS: i128 = 5;
/// Funding when the gap between longs and shorts is at its cap: 0.02% of size an hour.
const MAX_FUNDING: i128 = SCALE / 5_000;
const SCALE: i128 = 1_000_000_000_000_000_000;
const HOUR: i128 = 3_600;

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
    MarketFull = 19,
    NotReady = 20,
    AlreadyClosing = 21,
    BadExit = 22,
    Filling = 23,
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
    /// The market's funding index when it opened.
    pub index: i128,
    /// Close at this mark or better (0: none), and at this mark or worse (0: none).
    pub take: u64,
    pub stop: u64,
    /// The trader asked to close.
    pub closing: bool,
    /// Only a TVL read after this time can close it for the reasons above.
    pub since: u64,
}

/// A request to open. Its margin and fee are already out of the trader's balance.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Order {
    /// Becomes the position's id.
    pub id: u32,
    pub market: u32,
    pub long: bool,
    pub margin: i128,
    pub leverage: u32,
    pub limit: u64,
    pub take: u64,
    pub stop: u64,
    pub placed: u64,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Account {
    pub balance: i128,
    pub orders: Vec<Order>,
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
    /// When it was read.
    pub at: u64,
    /// The last update was as large as allowed: the mark is still catching up.
    pub moving: bool,
    /// Open interest.
    pub long: i128,
    pub short: i128,
    /// What a long has paid per unit of size since listing (in `SCALE`ths), and until when.
    pub index: i128,
    pub funded: u64,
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
pub struct Ordered {
    #[topic]
    pub user: Address,
    pub id: u32,
}
/// An order that did not open. `reason` is an `Error` number, or 0 if the trader cancelled it.
#[contractevent]
pub struct Cancelled {
    #[topic]
    pub user: Address,
    pub id: u32,
    pub market: u32,
    pub long: bool,
    pub margin: i128,
    pub leverage: u32,
    pub mark: u64,
    pub placed: u64,
    pub reason: u32,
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
    /// Includes funding, not fees.
    pub pnl: i128,
    /// Paid by the trader; negative if earned.
    pub funding: i128,
    /// Both fees.
    pub fees: i128,
    pub opened: u64,
    /// 0 trader, 1 take profit, 2 stop loss, 3 liquidation.
    pub reason: u32,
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
        .unwrap_or(Account { balance: 0, orders: Vec::new(env), positions: Vec::new(env) })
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
/// One side's fee, rounded up to a cent.
fn fee(size: i128) -> i128 {
    (size * FEE_BPS + 10_000 * CENT - 1) / (10_000 * CENT) * CENT
}
/// The largest gap between longs and shorts: a tenth of the pool, or 1% of the TVL itself if
/// that is less, so that moving TVL costs far more than it can earn. Open interest may be twice this.
fn max_gap(pool: i128, m: &Market) -> i128 {
    (pool / 10).min(m.mark as i128 * CENT * 100)
}
/// Bring a market's funding up to now. Time without a usable mark is free, as nobody can close.
fn accrue(env: &Env, pool: i128, m: &mut Market) {
    let now = env.ledger().timestamp();
    let time = now.min(m.at + MAX_AGE).saturating_sub(m.funded) as i128;
    let cap = max_gap(pool, m).max(1);
    let gap = (m.long - m.short).clamp(-cap, cap);
    m.index += MAX_FUNDING * gap / cap * time / HOUR;
    m.funded = now;
}
/// What the position has paid in funding, rounded up; negative if it earned.
fn funding(p: &Position, index: i128) -> i128 {
    let change = if p.long { index - p.index } else { p.index - index };
    -(-size(p) * change).div_euclid(SCALE)
}
/// After funding, rounded down to a cent. A loss stops at the margin and a win at the position size.
fn profit(p: &Position, mark: u64, index: i128) -> i128 {
    let change = mark as i128 - p.entry as i128;
    let change = if p.long { change } else { -change };
    let raw = (size(p) * change).div_euclid(p.entry as i128) - funding(p, index);
    (raw.div_euclid(CENT) * CENT).clamp(-p.margin, size(p))
}
/// Whether the mark may fill something asked for at `since`.
fn ready(env: &Env, m: &Market, since: u64) -> bool {
    m.at > since && !m.moving && age(env, m) <= MAX_AGE
}
/// Whether the pool and the market can take on this position.
fn room(s: &State, m: &Market, long: bool, size: i128) -> Result<(), Error> {
    if s.pool - s.reserved < size {
        return Err(Error::PoolFull);
    }
    let cap = max_gap(s.pool, m);
    let before = m.long - m.short;
    let after = if long { before + size } else { before - size };
    let wider = after.abs() > before.abs();
    if m.long + m.short + size > cap * 2 || (wider && after.abs() > cap) {
        return Err(Error::MarketFull);
    }
    Ok(())
}
/// Exits must lie on the right sides of each other. 0 means none.
fn check_exits(env: &Env, long: bool, take: u64, stop: u64) {
    let ok = take == 0 || stop == 0 || if long { stop < take } else { stop > take };
    fail(env, ok, Error::BadExit);
}
/// Why a position should close at this mark, as in `Closed::reason`.
fn exit_reason(p: &Position, mark: u64) -> Option<u32> {
    let reached = |level: u64, up: bool| level > 0 && if up { mark >= level } else { mark <= level };
    if p.closing {
        Some(0)
    } else if reached(p.take, p.long) {
        Some(1)
    } else if reached(p.stop, !p.long) {
        Some(2)
    } else {
        None
    }
}
/// Whether a TVL that closes the position is already here.
fn due(env: &Env, p: &Position, m: &Market) -> bool {
    exit_reason(p, m.mark).is_some() && ready(env, m, p.since)
}
fn find(env: &Env, a: &Account, id: u32) -> u32 {
    match a.positions.iter().position(|p| p.id == id) {
        Some(i) => i as u32,
        None => panic_with_error!(env, Error::NoSuchPosition),
    }
}
/// Remove a position and settle it with the pool. The trader gets what is left of the margin,
/// less the closing fee, or less the reward if it is liquidated.
fn settle(env: &Env, user: Address, mut s: State, mut a: Account, i: u32, reason: u32) -> (i128, i128) {
    let p = a.positions.get(i).unwrap();
    a.positions.remove(i);
    let mut m = market(env, &s, p.market);
    accrue(env, s.pool, &mut m);
    let pnl = profit(&p, m.mark, m.index);
    if p.long {
        m.long -= size(&p);
    } else {
        m.short -= size(&p);
    }
    let left = p.margin + pnl;
    let liquidated = reason == 3;
    let bounty = if liquidated { left.min(p.margin / 100 / CENT * CENT) } else { 0 };
    let closing = if liquidated { 0 } else { fee(size(&p)).min(left) };
    a.balance += left - bounty - closing;
    s.pool += closing - pnl;
    s.reserved -= size(&p);
    let (exit, funding) = (m.mark, funding(&p, m.index));
    s.markets.set(p.market, m);
    save(env, &s);
    store(env, &user, &a);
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
        funding,
        fees: fee(size(&p)) + closing,
        opened: p.opened,
        reason,
        bounty,
    }
    .publish(env);
    (pnl, bounty)
}
fn refund(env: &Env, user: Address, mut a: Account, o: Order, mark: u64, reason: u32) {
    a.balance += o.margin + fee(o.margin * o.leverage as i128);
    store(env, &user, &a);
    Cancelled {
        user,
        id: o.id,
        market: o.market,
        long: o.long,
        margin: o.margin,
        leverage: o.leverage,
        mark,
        placed: o.placed,
        reason,
    }
    .publish(env);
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

    /// Ask to open at the next TVL. `limit` is the worst mark the trader accepts: a long's highest
    /// entry, a short's lowest. `take` and `stop` close the position later; 0 means none.
    pub fn open(
        env: Env,
        user: Address,
        market: u32,
        long: bool,
        margin: i128,
        leverage: u32,
        limit: u64,
        take: u64,
        stop: u64,
    ) -> Order {
        user.require_auth();
        whole_cents(&env, margin);
        fail(&env, (MIN_MARGIN..=MAX_MARGIN).contains(&margin), Error::BadAmount);
        fail(&env, (1..=MAX_LEVERAGE).contains(&leverage), Error::BadLeverage);
        check_exits(&env, long, take, stop);
        let mut s = load(&env);
        fail(&env, !s.paused, Error::Paused);
        let m = self::market(&env, &s, market);
        fail(&env, !m.halted, Error::Halted);
        fail(&env, m.mark > 0 && age(&env, &m) <= MAX_AGE, Error::StaleMark);
        let mut a = account(&env, &user);
        fail(&env, a.positions.len() + a.orders.len() < MAX_POSITIONS, Error::TooManyPositions);
        let size = margin * leverage as i128;
        let cost = margin + fee(size);
        fail(&env, a.balance >= cost, Error::InsufficientBalance);
        // Checked again when it fills; this only spares the trader a pointless wait.
        if let Err(e) = room(&s, &m, long, size) {
            panic_with_error!(&env, e);
        }
        let placed = env.ledger().timestamp();
        let o = Order { id: s.next_id, market, long, margin, leverage, limit, take, stop, placed };
        s.next_id += 1;
        a.balance -= cost;
        a.orders.push_front(o.clone());
        save(&env, &s);
        store(&env, &user, &a);
        Ordered { user, id: o.id }.publish(&env);
        o
    }

    /// Ask to close at the next TVL. If the feed has been dead for a day, closes now at the last one.
    pub fn close(env: Env, user: Address, id: u32) {
        user.require_auth();
        let s = load(&env);
        let mut a = account(&env, &user);
        let i = find(&env, &a, id);
        let mut p = a.positions.get(i).unwrap();
        let m = market(&env, &s, p.market);
        if age(&env, &m) > FEED_DEAD {
            settle(&env, user, s, a, i, 0);
            return;
        }
        fail(&env, !p.closing, Error::AlreadyClosing);
        fail(&env, !due(&env, &p, &m), Error::Filling);
        p.closing = true;
        p.since = env.ledger().timestamp();
        a.positions.set(i, p);
        store(&env, &user, &a);
    }

    /// Take back an order or a request to close, unless a TVL that fills it is already here.
    pub fn cancel(env: Env, user: Address, id: u32) {
        user.require_auth();
        let s = load(&env);
        let mut a = account(&env, &user);
        if let Some(i) = a.orders.iter().position(|o| o.id == id) {
            let o = a.orders.get(i as u32).unwrap();
            let m = market(&env, &s, o.market);
            fail(&env, !ready(&env, &m, o.placed), Error::Filling);
            a.orders.remove(i as u32);
            refund(&env, user, a, o, m.mark, 0);
            return;
        }
        let i = find(&env, &a, id);
        let mut p = a.positions.get(i).unwrap();
        fail(&env, p.closing, Error::NoSuchPosition);
        fail(&env, !ready(&env, &market(&env, &s, p.market), p.since), Error::Filling);
        p.closing = false;
        p.since = env.ledger().timestamp();
        a.positions.set(i, p);
        store(&env, &user, &a);
    }

    /// Change a position's take profit and stop loss. 0 removes one. The next TVL is the first to count.
    pub fn set_exits(env: Env, user: Address, id: u32, take: u64, stop: u64) {
        user.require_auth();
        let s = load(&env);
        let mut a = account(&env, &user);
        let i = find(&env, &a, id);
        let mut p = a.positions.get(i).unwrap();
        fail(&env, !p.closing, Error::AlreadyClosing);
        let m = market(&env, &s, p.market);
        fail(&env, !due(&env, &p, &m), Error::Filling);
        check_exits(&env, p.long, take, stop);
        (p.take, p.stop, p.since) = (take, stop, env.ledger().timestamp());
        a.positions.set(i, p);
        store(&env, &user, &a);
    }

    /// Anyone may call this once a newer TVL is in: opens the order, or closes the position if its
    /// trader asked or an exit was reached. An order that cannot open is refunded; the result is
    /// then the `Error` number, else 0.
    pub fn fill(env: Env, user: Address, id: u32) -> u32 {
        let mut s = load(&env);
        let mut a = account(&env, &user);
        let Some(i) = a.orders.iter().position(|o| o.id == id) else {
            let i = find(&env, &a, id);
            let p = a.positions.get(i).unwrap();
            let m = market(&env, &s, p.market);
            let dead = p.closing && age(&env, &m) > FEED_DEAD;
            match exit_reason(&p, m.mark) {
                Some(reason) if dead || ready(&env, &m, p.since) => {
                    settle(&env, user, s, a, i, reason);
                }
                _ => panic_with_error!(&env, Error::NotReady),
            }
            return 0;
        };
        let o = a.orders.get(i as u32).unwrap();
        let mut m = market(&env, &s, o.market);
        fail(&env, ready(&env, &m, o.placed), Error::NotReady);
        a.orders.remove(i as u32);
        let entry = m.mark;
        let size = o.margin * o.leverage as i128;
        let check = if s.paused {
            Err(Error::Paused)
        } else if m.halted {
            Err(Error::Halted)
        } else if if o.long { entry > o.limit } else { entry < o.limit } {
            Err(Error::PriceMoved)
        } else {
            room(&s, &m, o.long, size)
        };
        if let Err(e) = check {
            refund(&env, user, a, o, entry, e as u32);
            return e as u32;
        }
        accrue(&env, s.pool, &mut m);
        if o.long {
            m.long += size;
        } else {
            m.short += size;
        }
        let now = env.ledger().timestamp();
        let Order { id, market, long, margin, leverage, take, stop, .. } = o;
        let index = m.index;
        a.positions.push_front(Position {
            id,
            market,
            long,
            margin,
            leverage,
            entry,
            opened: now,
            index,
            take,
            stop,
            closing: false,
            since: now,
        });
        s.pool += fee(size);
        s.reserved += size;
        s.markets.set(market, m);
        save(&env, &s);
        store(&env, &user, &a);
        Opened { user, id, market, long, margin, leverage, entry }.publish(&env);
        0
    }

    /// Anyone may call this. The caller earns up to 1% of the margin; the trader keeps the rest.
    pub fn liquidate(env: Env, keeper: Address, user: Address, id: u32) -> i128 {
        keeper.require_auth();
        let s = load(&env);
        let a = account(&env, &user);
        let i = find(&env, &a, id);
        let p = a.positions.get(i).unwrap();
        let mut m = market(&env, &s, p.market);
        fail(&env, age(&env, &m) <= MAX_AGE, Error::StaleMark);
        accrue(&env, s.pool, &mut m);
        let lost = -profit(&p, m.mark, m.index);
        fail(&env, lost * 100 >= p.margin * LIQUIDATE_PCT, Error::NotLiquidatable);
        let token = TokenClient::new(&env, &s.token);
        let (_, bounty) = settle(&env, user, s, a, i, 3);
        if bounty > 0 {
            token.transfer(&env.current_contract_address(), &keeper, &bounty);
        }
        bounty
    }

    // ---- feed ----

    /// One mark per market, in order, and when the feeder began reading them. 0 means no reading:
    /// that market keeps its mark and ages.
    pub fn set_marks(env: Env, marks: Vec<u64>, read: u64) {
        let mut s = load(&env);
        s.feeder.require_auth();
        let now = env.ledger().timestamp();
        let read = read.min(now); // the feeder's clock may run ahead of the ledger's
        fail(&env, now - read <= MAX_DELAY, Error::StaleMark);
        fail(&env, marks.len() == s.markets.len(), Error::BadMarks);
        for (i, new) in marks.iter().enumerate() {
            if new == 0 {
                continue;
            }
            let mut m = s.markets.get(i as u32).unwrap();
            fail(&env, new <= MAX_MARK, Error::BadMarks);
            if m.mark > 0 {
                fail(&env, read >= m.at + MIN_GAP, Error::TooSoon);
                let step = new.abs_diff(m.mark) * 10_000;
                fail(&env, step <= m.mark * MAX_STEP_BPS, Error::BadMarks);
                m.moving = step >= m.mark * JUMP_BPS;
            }
            accrue(&env, s.pool, &mut m);
            m.mark = new;
            m.at = read;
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
        s.markets.push_back(Market {
            slug: slug.clone(),
            mark: 0,
            at: 0,
            moving: false,
            long: 0,
            short: 0,
            index: 0,
            funded: 0,
            halted: false,
        });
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
}

#[cfg(test)]
mod test;
