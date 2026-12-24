extern crate std;
use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    vec, IntoVal,
};
use tide_tusd::{Token, TokenClient as Usd};

const D: i128 = 10_000_000; // one dollar
const SLUGS: [&str; 5] = ["lido", "aave", "morpho", "uniswap", "ethena"];
const MARKS: [u64; 5] = [140_000_000, 134_000_000, 86_000_000, 25_000_000, 53_000_000];

struct Desk<'a> {
    env: Env,
    tide: TideClient<'a>,
    usd: Usd<'a>,
    admin: Address,
    user: Address,
}
fn desk<'a>() -> Desk<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_800_000_000);
    let (admin, feeder, user) =
        (Address::generate(&env), Address::generate(&env), Address::generate(&env));
    let token = env.register(Token, (&admin,));
    let usd = Usd::new(&env, &token);
    let id = env.register(Tide, (&admin, &feeder, &token));
    let tide = TideClient::new(&env, &id);
    usd.mint(&admin, &(100_000 * D));
    tide.fund(&admin, &(100_000 * D));
    for (i, slug) in SLUGS.iter().enumerate() {
        assert_eq!(tide.add_market(&String::from_str(&env, slug)), i as u32);
    }
    tide.set_marks(&Vec::from_array(&env, MARKS), &1_800_000_000);
    usd.faucet(&user);
    tide.deposit(&user, &(1_000 * D));
    Desk { env, tide, usd, admin, user }
}
impl Desk<'_> {
    fn slug(&self, s: &str) -> String {
        String::from_str(&self.env, s)
    }
    fn marks(&self) -> Vec<u64> {
        let mut out = Vec::new(&self.env);
        for m in self.tide.state().markets.iter() {
            out.push_back(m.mark);
        }
        out
    }
    fn wait(&self, s: u64) {
        self.env.ledger().with_mut(|l| l.timestamp += s);
    }
    fn now(&self) -> u64 {
        self.env.ledger().timestamp()
    }
    fn post(&self, m: &Vec<u64>) {
        self.wait(MIN_GAP);
        self.tide.set_marks(m, &self.now());
    }
    /// The same marks again, read now.
    fn tick(&self) {
        self.post(&self.marks());
    }
    /// Move one market in allowed steps, then once more so that orders can fill.
    fn drive(&self, market: u32, target: u64) {
        loop {
            let mut m = self.marks();
            let now = m.get(market).unwrap();
            if now == target {
                return self.tick();
            }
            let step = now / 20;
            m.set(market, target.clamp(now - step, now + step));
            self.post(&m);
        }
    }
    fn lido(&self, target: u64) {
        self.drive(0, target);
    }
    fn order(&self, u: &Address, market: u32, long: bool, dollars: i128, lev: u32) -> Order {
        let limit = if long { u64::MAX } else { 0 };
        self.tide.open(u, &market, &long, &(dollars * D), &lev, &limit, &0, &0)
    }
    /// Place an order and fill it at the current mark.
    fn enter(&self, u: &Address, market: u32, long: bool, dollars: i128, lev: u32) -> Position {
        let o = self.order(u, market, long, dollars, lev);
        self.tick();
        assert_eq!(self.tide.fill(u, &o.id), 0);
        self.position(u, o.id)
    }
    fn position(&self, u: &Address, id: u32) -> Position {
        self.tide.account(u).positions.iter().find(|p| p.id == id).unwrap()
    }
    /// Close at the current mark. Returns what reached the trader's balance.
    fn exit(&self, u: &Address, id: u32) -> i128 {
        let before = self.tide.account(u).balance;
        self.tide.close(u, &id);
        self.tick();
        assert_eq!(self.tide.fill(u, &id), 0);
        self.tide.account(u).balance - before
    }
    /// Every token in the contract belongs to the pool, a balance or a position's margin.
    fn solvent(&self, users: &[&Address]) {
        let s = self.tide.state();
        let mut owed = s.pool;
        let mut sizes = std::vec![(0, 0); s.markets.len() as usize];
        for u in users {
            let a = self.tide.account(u);
            owed += a.balance;
            for o in a.orders.iter() {
                owed += o.margin + fee(o.margin * o.leverage as i128);
            }
            for p in a.positions.iter() {
                owed += p.margin;
                let side = &mut sizes[p.market as usize];
                *(if p.long { &mut side.0 } else { &mut side.1 }) += size(&p);
            }
        }
        assert_eq!(self.usd.balance(&self.tide.address), owed);
        assert_eq!(s.reserved, sizes.iter().map(|x| x.0 + x.1).sum::<i128>());
        for (m, x) in s.markets.iter().zip(sizes) {
            assert_eq!((m.long, m.short), x);
        }
        assert!(s.pool >= s.reserved);
    }
}

/// Checks which error refused a call.
macro_rules! refused {
    ($call:expr, $e:expr) => {
        assert_eq!($call.err().unwrap(), Ok($e.into()))
    };
}

#[test]
fn deposit_trade_withdraw() {
    let d = desk();
    let p = d.enter(&d.user, 0, true, 100, 2);
    assert_eq!(p.entry, MARKS[0]);
    assert_eq!(d.tide.account(&d.user).balance, 900 * D - D / 10); // 0.05% of $200
    d.solvent(&[&d.user]);
    d.lido(MARKS[0] / 100 * 105);
    let back = d.exit(&d.user, p.id);
    assert!((110 * D - D / 10 - 5 * CENT..=110 * D - D / 10).contains(&back)); // a little funding
    let all = d.tide.account(&d.user).balance;
    d.tide.withdraw(&d.user, &all);
    d.solvent(&[&d.user]);
}

#[test]
fn an_order_never_fills_at_a_tvl_already_known() {
    let d = desk();
    let o = d.order(&d.user, 0, true, 100, 1);
    refused!(d.tide.try_fill(&d.user, &o.id), Error::NotReady);
    // Posted after the order but read before it: still not good enough.
    d.wait(MIN_GAP);
    let late = d.order(&d.user, 0, true, 100, 1);
    let read = d.now();
    d.wait(30);
    let mut m = d.marks();
    m.set(0, MARKS[0] / 100 * 102);
    d.tide.set_marks(&m, &read);
    refused!(d.tide.try_fill(&d.user, &late.id), Error::NotReady);
    assert_eq!(d.tide.fill(&d.user, &o.id), 0);
    assert_eq!(d.position(&d.user, o.id).entry, MARKS[0] / 100 * 102);
    m.set(0, MARKS[0] / 100 * 103);
    d.post(&m);
    assert_eq!(d.tide.fill(&d.user, &late.id), 0);
    assert_eq!(d.position(&d.user, late.id).entry, MARKS[0] / 100 * 103);
    refused!(d.tide.try_fill(&d.user, &late.id), Error::NotReady); // nothing asked for now
    d.solvent(&[&d.user]);
}

#[test]
fn nothing_fills_while_a_jump_goes_out_in_steps() {
    let d = desk();
    let held = d.enter(&d.user, 0, true, 100, 1);
    let o = d.order(&d.user, 0, false, 100, 1);
    d.tide.close(&d.user, &held.id);
    let mut m = d.marks();
    for _ in 0..3 {
        m.set(0, m.get(0).unwrap() / 20 * 19);
        d.post(&m);
        assert!(d.tide.state().markets.get(0).unwrap().moving);
        refused!(d.tide.try_fill(&d.user, &o.id), Error::NotReady);
        refused!(d.tide.try_fill(&d.user, &held.id), Error::NotReady);
    }
    d.tick();
    assert_eq!(d.tide.fill(&d.user, &o.id), 0);
    assert_eq!(d.position(&d.user, o.id).entry, m.get(0).unwrap());
    assert_eq!(d.tide.fill(&d.user, &held.id), 0);
    d.solvent(&[&d.user]);
}

#[test]
fn cancelling_returns_everything_until_the_fill_is_known() {
    let d = desk();
    let o = d.order(&d.user, 0, true, 100, 5);
    assert_eq!(d.tide.account(&d.user).balance, 900 * D - D / 4);
    d.solvent(&[&d.user]);
    d.tide.cancel(&d.user, &o.id);
    assert_eq!(d.tide.account(&d.user).balance, 1_000 * D);
    let o = d.order(&d.user, 0, true, 100, 5);
    d.tick();
    refused!(d.tide.try_cancel(&d.user, &o.id), Error::Filling);
    d.tide.fill(&d.user, &o.id);
    refused!(d.tide.try_cancel(&d.user, &o.id), Error::NoSuchPosition); // open, not closing
    d.tide.close(&d.user, &o.id);
    refused!(d.tide.try_close(&d.user, &o.id), Error::AlreadyClosing);
    d.tide.cancel(&d.user, &o.id);
    d.tick();
    refused!(d.tide.try_fill(&d.user, &o.id), Error::NotReady);
    d.tide.close(&d.user, &o.id);
    d.tick();
    refused!(d.tide.try_cancel(&d.user, &o.id), Error::Filling);
    // An order nobody filled while its mark was fresh can be taken back.
    let o = d.order(&d.user, 0, true, 100, 5);
    d.tick();
    d.wait(MAX_AGE + 1);
    refused!(d.tide.try_fill(&d.user, &o.id), Error::NotReady);
    d.tide.cancel(&d.user, &o.id);
    d.solvent(&[&d.user]);
}

#[test]
fn an_order_that_cannot_open_is_refunded() {
    let d = desk();
    let go = |change: &dyn Fn()| {
        let o = d.tide.open(&d.user, &0, &true, &(100 * D), &1, &MARKS[0], &0, &0);
        d.wait(1);
        change();
        d.tick();
        let r = d.tide.fill(&d.user, &o.id);
        assert_eq!(d.tide.account(&d.user).balance, 1_000 * D);
        d.solvent(&[&d.user]);
        r
    };
    assert_eq!(go(&|| d.tide.set_paused(&true)), Error::Paused as u32);
    d.tide.set_paused(&false);
    assert_eq!(go(&|| d.tide.set_halted(&0, &true)), Error::Halted as u32);
    d.tide.set_halted(&0, &false);
    assert_eq!(go(&|| d.tide.defund(&(99_950 * D))), Error::PoolFull as u32);
    d.usd.mint(&d.admin, &(99_950 * D));
    d.tide.fund(&d.admin, &(99_950 * D));
    assert_eq!(go(&|| d.lido(MARKS[0] + 1)), Error::PriceMoved as u32);
}

#[test]
fn take_profit_and_stop_loss() {
    let d = desk();
    let m = MARKS[0];
    let (hi, lo) = (m / 100 * 104, m / 100 * 96);
    for (long, target, reason) in [(true, hi, 1), (true, lo, 2), (false, lo, 1), (false, hi, 2)] {
        let (take, stop) = if long { (hi, lo) } else { (lo, hi) };
        let limit = if long { u64::MAX } else { 0 };
        let bad = d.tide.try_open(&d.user, &0, &long, &D, &1, &limit, &stop, &take);
        refused!(bad, Error::BadExit);
        let o = d.tide.open(&d.user, &0, &long, &(100 * D), &1, &limit, &take, &stop);
        d.tick();
        d.tide.fill(&d.user, &o.id);
        d.tick();
        refused!(d.tide.try_fill(&d.user, &o.id), Error::NotReady);
        let p = d.position(&d.user, o.id);
        d.lido(target);
        assert_eq!(exit_reason(&p, target), Some(reason));
        // Too late to dodge it.
        refused!(d.tide.try_set_exits(&d.user, &o.id, &0, &0), Error::Filling);
        refused!(d.tide.try_close(&d.user, &o.id), Error::Filling);
        assert_eq!(d.tide.fill(&d.user, &o.id), 0);
        assert!(d.tide.account(&d.user).positions.is_empty());
        d.lido(m);
    }
    let p = d.enter(&d.user, 0, true, 100, 1);
    d.tide.set_exits(&d.user, &p.id, &hi, &0);
    refused!(d.tide.try_set_exits(&d.user, &p.id, &lo, &hi), Error::BadExit);
    // An exit the mark already meets waits for the next TVL, like any other close.
    d.tide.set_exits(&d.user, &p.id, &0, &(m + 1));
    refused!(d.tide.try_fill(&d.user, &p.id), Error::NotReady);
    d.tick();
    assert_eq!(d.tide.fill(&d.user, &p.id), 0);
    d.solvent(&[&d.user]);
}

#[test]
fn funding_goes_from_the_larger_side_to_the_smaller_and_the_pool() {
    let d = desk();
    let b = Address::generate(&d.env);
    d.usd.faucet(&b);
    d.tide.deposit(&b, &(5_000 * D));
    let l = d.enter(&b, 0, true, 2_000, 4); // $8,000 long
    let s = d.enter(&d.user, 0, false, 600, 5); // $3,000 short: the gap is half its cap
    let before = d.tide.state().markets.get(0).unwrap().index;
    for _ in 0..240 {
        d.tick(); // four hours
    }
    let m = d.tide.state().markets.get(0).unwrap();
    // The cap is a tenth of the pool, $10,000 and some fees: 0.01% an hour for four hours.
    let paid = 8_000 * D * (m.index - before) / SCALE;
    assert!((paid - 32 * D / 10).abs() < CENT, "{paid}");
    let (l, s) = (d.position(&b, l.id), d.position(&d.user, s.id));
    let (pays, earns) = (-profit(&l, m.mark, m.index), profit(&s, m.mark, m.index));
    assert!(pays >= 32 * D / 10 && earns >= 12 * D / 10 - CENT && earns < pays);
    // Without a usable mark nobody can close, so nobody pays.
    d.wait(MAX_AGE);
    d.tick();
    let index = d.tide.state().markets.get(0).unwrap().index;
    d.wait(FEED_DEAD);
    d.tick();
    let grown = d.tide.state().markets.get(0).unwrap().index - index;
    assert!(grown <= MAX_FUNDING * MAX_AGE as i128 / HOUR / 2 + 1);
    let pool = d.tide.state().pool;
    d.exit(&b, l.id);
    d.exit(&d.user, s.id);
    assert!(d.tide.state().pool > pool);
    d.solvent(&[&d.user, &b]);
}

#[test]
fn open_interest_is_capped() {
    let d = desk();
    let b = Address::generate(&d.env);
    d.usd.faucet(&b);
    d.tide.deposit(&b, &(10_000 * D));
    let go = |u: &Address, market: u32, long: bool, dollars: i128| {
        let limit = if long { u64::MAX } else { 0 };
        d.tide.try_open(u, &market, &long, &(dollars * D), &5, &limit, &0, &0)
    };
    d.enter(&b, 0, true, 1_990, 5); // $9,950 of a $10,000 gap
    refused!(go(&b, 0, true, 100), Error::MarketFull);
    d.enter(&b, 0, false, 1_990, 5); // the other side has room
    refused!(go(&b, 0, false, 2_100), Error::MarketFull);
    refused!(go(&b, 0, true, 100), Error::MarketFull); // $20,000 in all
    d.enter(&b, 1, true, 100, 5); // other markets are not affected
    d.solvent(&[&d.user, &b]);
    // In a small protocol the TVL itself sets the cap: $20,000 of $2M.
    d.usd.mint(&d.admin, &(1_000_000 * D));
    d.tide.fund(&d.admin, &(1_000_000 * D));
    d.tide.add_market(&d.slug("small"));
    let mut m = d.marks();
    m.set(5, 20_000);
    d.post(&m);
    refused!(go(&b, 5, true, 4_001), Error::MarketFull);
    assert!(go(&b, 5, true, 4_000).is_ok());
}

/// Two orders that each fit, but not together: the second is refunded.
#[test]
fn caps_hold_when_orders_wait_together() {
    let d = desk();
    let b = Address::generate(&d.env);
    d.usd.faucet(&b);
    d.tide.deposit(&b, &(10_000 * D));
    let (x, y) = (d.order(&b, 0, true, 1_500, 5), d.order(&b, 0, true, 1_500, 5));
    d.tick();
    assert_eq!(d.tide.fill(&b, &x.id), 0);
    assert_eq!(d.tide.fill(&b, &y.id), Error::MarketFull as u32);
    d.solvent(&[&d.user, &b]);
}

#[test]
fn fees_round_up_to_a_cent() {
    assert_eq!(fee(D), CENT);
    assert_eq!(fee(20 * D), CENT);
    assert_eq!(fee(21 * D), 2 * CENT);
    assert_eq!(fee(50_000 * D), 25 * D);
}

/// A full list of markets must still fit in one Testnet transaction.
#[test]
fn fifty_markets_fit_in_a_transaction() {
    let d = desk();
    for i in 5..MAX_MARKETS {
        d.tide.add_market(&d.slug(&std::format!("a-rather-long-protocol-name-{i}")));
    }
    let mut m = Vec::new(&d.env);
    for i in 0..MAX_MARKETS {
        m.push_back(if i < 5 { MARKS[i as usize] } else { 50_000_000 });
    }
    d.post(&m);
    for i in 0..3 {
        d.enter(&d.user, i, true, 10, 1);
    }
    d.wait(MIN_GAP);
    d.tide.set_marks(&m, &d.now());
    let used = d.env.cost_estimate().resources();
    std::println!("50 markets: {used:?}");
    assert!(used.instructions < 100_000_000 && used.write_bytes < 60_000);
}

#[test]
fn wins_and_losses_stop_at_their_limits() {
    let d = desk();
    let s = d.enter(&d.user, 0, false, 100, 1);
    let l = d.enter(&d.user, 0, true, 100, 1);
    d.lido(MARKS[0] / 2);
    let fee = D / 20;
    assert!((150 * D - fee - 2 * CENT..=150 * D - fee).contains(&d.exit(&d.user, s.id)));
    assert!((50 * D - fee - 2 * CENT..=50 * D - fee).contains(&d.exit(&d.user, l.id)));
    let l = d.enter(&d.user, 0, true, 100, 1);
    d.lido(MARKS[0] * 2); // 4x: the win stops at the position size
    assert_eq!(d.exit(&d.user, l.id), 200 * D - fee);
    d.solvent(&[&d.user]);
}

#[test]
fn liquidation_pays_keeper_and_returns_the_rest() {
    let d = desk();
    let keeper = Address::generate(&d.env);
    let p = d.enter(&d.user, 0, true, 100, 5);
    let start = d.tide.account(&d.user).balance;
    d.lido(MARKS[0] / 100 * 83); // lost 85%
    refused!(d.tide.try_liquidate(&keeper, &d.user, &p.id), Error::NotLiquidatable);
    d.lido(MARKS[0] / 100 * 81); // lost 95%
    assert_eq!(d.tide.liquidate(&keeper, &d.user, &p.id), D);
    assert_eq!(d.usd.balance(&keeper), D);
    let left = d.tide.account(&d.user).balance - start;
    assert!((4 * D - 5 * CENT..=4 * D).contains(&left), "{left}");
    d.solvent(&[&d.user]);
    let q = d.enter(&d.user, 0, false, 100, 5);
    let start = d.tide.account(&d.user).balance;
    d.lido(MARKS[0]); // lost more than everything: nothing left for a bounty
    assert_eq!(d.tide.liquidate(&keeper, &d.user, &q.id), 0);
    assert_eq!(d.tide.account(&d.user).balance, start);
    d.solvent(&[&d.user]);
}

#[test]
fn stale_feed_blocks_trades_but_never_withdrawals() {
    let d = desk();
    let p = d.enter(&d.user, 0, true, 100, 1);
    let q = d.enter(&d.user, 0, true, 100, 1);
    let start = d.tide.account(&d.user).balance;
    d.wait(MAX_AGE + 1);
    let open = d.tide.try_open(&d.user, &0, &true, &(100 * D), &1, &u64::MAX, &0, &0);
    refused!(open, Error::StaleMark);
    d.tide.close(&d.user, &p.id); // waits
    refused!(d.tide.try_fill(&d.user, &p.id), Error::NotReady);
    refused!(d.tide.try_liquidate(&d.admin, &d.user, &p.id), Error::StaleMark);
    d.tide.withdraw(&d.user, &(700 * D));
    d.wait(FEED_DEAD);
    assert_eq!(d.tide.fill(&d.user, &p.id), 0);
    d.tide.close(&d.user, &q.id); // at once
    assert!(d.tide.account(&d.user).positions.is_empty());
    assert!(d.tide.account(&d.user).balance > start - 700 * D + 199 * D);
    d.solvent(&[&d.user]);
}

#[test]
fn pause_blocks_new_risk_only() {
    let d = desk();
    let p = d.enter(&d.user, 1, false, 100, 1);
    d.tide.set_paused(&true);
    refused!(d.tide.try_deposit(&d.user, &D), Error::Paused);
    let open = d.tide.try_open(&d.user, &0, &true, &(100 * D), &1, &u64::MAX, &0, &0);
    refused!(open, Error::Paused);
    assert!(d.exit(&d.user, p.id) > 99 * D);
    d.tide.withdraw(&d.user, &(999 * D));
}

#[test]
fn feed_limits() {
    let d = desk();
    let m = |x: u64| vec![&d.env, x, MARKS[1], MARKS[2], MARKS[3], MARKS[4]];
    let post = |x: u64| d.tide.try_set_marks(&m(x), &d.now());
    refused!(post(MARKS[0]), Error::TooSoon);
    d.wait(MIN_GAP);
    refused!(post(MARKS[0] / 100 * 106), Error::BadMarks);
    refused!(post(MARKS[0] / 100 * 94), Error::BadMarks);
    refused!(post(MAX_MARK + 1), Error::BadMarks);
    refused!(d.tide.try_set_marks(&vec![&d.env, 1u64], &d.now()), Error::BadMarks);
    refused!(d.tide.try_set_marks(&m(MARKS[0]), &(d.now() - 1)), Error::TooSoon);
    d.wait(MAX_DELAY + 1);
    refused!(d.tide.try_set_marks(&m(MARKS[0]), &(d.now() - MAX_DELAY - 1)), Error::StaleMark);
    // A clock that runs ahead cannot date a mark in the future.
    d.tide.set_marks(&m(MARKS[0] / 100 * 105), &(d.now() + 999));
    assert_eq!(d.tide.state().markets.get(0).unwrap().at, d.now());
}

#[test]
fn admin_lists_new_markets() {
    let d = desk();
    let held = d.enter(&d.user, 0, true, 100, 1);
    assert_eq!(d.tide.add_market(&d.slug("sky-lending")), 5);
    let go = d.tide.try_open(&d.user, &5, &true, &(100 * D), &1, &u64::MAX, &0, &0);
    refused!(go, Error::StaleMark); // no mark yet
    d.wait(MIN_GAP);
    let short = d.tide.try_set_marks(&Vec::from_array(&d.env, MARKS), &d.now());
    refused!(short, Error::BadMarks);
    let mut m = d.marks();
    m.set(5, 43_000_000);
    d.post(&m);
    let p = d.enter(&d.user, 5, true, 100, 1);
    assert_eq!((p.market, p.entry), (5, 43_000_000));
    d.exit(&d.user, p.id);
    d.exit(&d.user, held.id);
    d.solvent(&[&d.user]);

    for bad in ["", "Lido", "a b", "a/b", "a?b", "é", &"a".repeat(49)] {
        refused!(d.tide.try_add_market(&d.slug(bad)), Error::BadSlug);
    }
    refused!(d.tide.try_add_market(&d.slug("lido")), Error::AlreadyListed);
    for i in 6..MAX_MARKETS {
        d.tide.add_market(&d.slug(&std::format!("p-{i}")));
    }
    refused!(d.tide.try_add_market(&d.slug("more")), Error::TooManyMarkets);
}

#[test]
fn one_dead_feed_leaves_the_others_trading() {
    let d = desk();
    let stuck = d.enter(&d.user, 0, true, 100, 1);
    let fine = d.enter(&d.user, 1, true, 100, 1);
    d.tide.close(&d.user, &stuck.id);
    let mut m = d.marks();
    m.set(0, 0); // no reading for Lido
    d.wait(MAX_AGE + 1);
    d.post(&m);
    assert_eq!(d.marks().get(0), Some(MARKS[0]));
    refused!(d.tide.try_fill(&d.user, &stuck.id), Error::NotReady);
    d.tide.close(&d.user, &fine.id);
    d.post(&m);
    assert_eq!(d.tide.fill(&d.user, &fine.id), 0);
    d.wait(FEED_DEAD);
    d.post(&m);
    assert_eq!(d.tide.fill(&d.user, &stuck.id), 0);
    d.solvent(&[&d.user]);
}

#[test]
fn halting_a_market_blocks_only_new_positions_there() {
    let d = desk();
    let p = d.enter(&d.user, 0, true, 100, 1);
    d.tide.set_halted(&0, &true);
    let go = |i| d.tide.try_open(&d.user, &i, &true, &(100 * D), &1, &u64::MAX, &0, &0);
    refused!(go(0), Error::Halted);
    assert!(go(1).is_ok());
    d.exit(&d.user, p.id);
    d.tide.set_halted(&0, &false);
    assert!(go(0).is_ok());
    refused!(d.tide.try_set_halted(&5, &true), Error::BadMarket);
}

#[test]
fn bad_orders_are_refused() {
    let d = desk();
    let go = |market: u32, margin: i128, lev: u32| {
        d.tide.try_open(&d.user, &market, &true, &margin, &lev, &u64::MAX, &0, &0)
    };
    refused!(go(5, 100 * D, 1), Error::BadMarket);
    refused!(go(0, D - CENT, 1), Error::BadAmount);
    refused!(go(0, 100 * D + 1, 1), Error::BadAmount);
    refused!(go(0, 10_001 * D, 1), Error::BadAmount);
    refused!(go(0, 100 * D, 0), Error::BadLeverage);
    refused!(go(0, 100 * D, 6), Error::BadLeverage);
    refused!(go(0, 1_000 * D, 1), Error::InsufficientBalance); // nothing left for the fee
    refused!(d.tide.try_deposit(&d.user, &-D), Error::BadAmount);
    refused!(d.tide.try_withdraw(&d.user, &-D), Error::BadAmount);
    refused!(d.tide.try_withdraw(&d.user, &(1_001 * D)), Error::InsufficientBalance);
    refused!(d.tide.try_close(&d.user, &99), Error::NoSuchPosition);
    d.enter(&d.user, 0, true, 1, 1);
    for _ in 1..MAX_POSITIONS {
        d.order(&d.user, 0, true, 1, 1);
    }
    refused!(go(0, D, 1), Error::TooManyPositions);
}

#[test]
fn pool_reserves_every_possible_win() {
    let d = desk();
    let p = d.enter(&d.user, 0, true, 80, 5);
    let free = d.tide.state().pool - 400 * D;
    refused!(d.tide.try_defund(&(free + CENT)), Error::PoolFull);
    d.tide.defund(&free);
    let more = d.tide.try_open(&d.user, &0, &true, &D, &1, &u64::MAX, &0, &0);
    refused!(more, Error::PoolFull);
    d.lido(MARKS[0] / 100 * 210);
    assert_eq!(d.exit(&d.user, p.id), 480 * D - D / 5);
    d.solvent(&[&d.user]);
}

#[test]
fn one_trader_cannot_act_for_another() {
    let d = desk();
    let thief = Address::generate(&d.env);
    let p = d.enter(&d.user, 0, true, 100, 1);
    let o = d.order(&d.user, 0, true, 100, 1);
    refused!(d.tide.try_close(&thief, &p.id), Error::NoSuchPosition);
    refused!(d.tide.try_cancel(&thief, &o.id), Error::NoSuchPosition);
    refused!(d.tide.try_withdraw(&thief, &D), Error::InsufficientBalance);
    // Only the thief signs: every call that needs someone else's signature fails.
    d.env.set_auths(&[]);
    let sign = |name: &'static str, args: Vec<soroban_sdk::Val>| {
        d.env.mock_auths(&[MockAuth {
            address: &thief,
            invoke: &MockAuthInvoke {
                contract: &d.tide.address,
                fn_name: name,
                args,
                sub_invokes: &[],
            },
        }]);
    };
    sign("withdraw", (&d.user, D).into_val(&d.env));
    assert!(d.tide.try_withdraw(&d.user, &D).is_err());
    sign("close", (&d.user, p.id).into_val(&d.env));
    assert!(d.tide.try_close(&d.user, &p.id).is_err());
    sign("cancel", (&d.user, o.id).into_val(&d.env));
    assert!(d.tide.try_cancel(&d.user, &o.id).is_err());
    sign("set_exits", (&d.user, p.id, 0u64, 1u64).into_val(&d.env));
    assert!(d.tide.try_set_exits(&d.user, &p.id, &0, &1).is_err());
    sign("defund", (D,).into_val(&d.env));
    assert!(d.tide.try_defund(&D).is_err());
    sign("set_paused", (true,).into_val(&d.env));
    assert!(d.tide.try_set_paused(&true).is_err());
    sign("set_feeder", (&thief,).into_val(&d.env));
    assert!(d.tide.try_set_feeder(&thief).is_err());
    sign("add_market", (d.slug("pendle"),).into_val(&d.env));
    assert!(d.tide.try_add_market(&d.slug("pendle")).is_err());
    sign("set_halted", (0u32, true).into_val(&d.env));
    assert!(d.tide.try_set_halted(&0, &true).is_err());
    sign("propose_admin", (&thief,).into_val(&d.env));
    assert!(d.tide.try_propose_admin(&thief).is_err());
    d.wait(MIN_GAP);
    let (m, now) = (Vec::from_array(&d.env, MARKS), d.now());
    sign("set_marks", (m.clone(), now).into_val(&d.env));
    assert!(d.tide.try_set_marks(&m, &now).is_err());
}

#[test]
fn admin_handover_takes_two_steps() {
    let d = desk();
    let new = Address::generate(&d.env);
    assert_eq!(d.tide.try_accept_admin(), Err(Ok(Error::NoPendingAdmin.into())));
    d.tide.propose_admin(&new);
    assert_eq!(d.tide.state().admin, d.admin);
    d.tide.accept_admin();
    assert_eq!(d.tide.state().admin, new);
}

#[test]
fn faucet_is_daily() {
    let d = desk();
    assert!(d.usd.try_faucet(&d.user).is_err());
    d.wait(86_400);
    d.usd.faucet(&d.user);
}

/// 600 pseudo-random actions by three traders; the books must balance after each one.
#[test]
fn books_always_balance() {
    let d = desk();
    let (b, c) = (Address::generate(&d.env), Address::generate(&d.env));
    for u in [&b, &c] {
        d.usd.faucet(u);
        d.tide.deposit(u, &(5_000 * D));
    }
    let users = [&d.user, &b, &c];
    let mut seed = 7u64;
    let mut rnd = |n: u64| {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (seed >> 33) % n
    };
    let mut filled = 0;
    for _ in 0..600 {
        let u = users[rnd(3) as usize];
        match rnd(8) {
            0 | 1 => {
                let margin = (100 + rnd(50_000)) as i128 * CENT;
                let long = rnd(2) == 0;
                let limit = if long { u64::MAX } else { 0 };
                let market = rnd(5) as u32;
                let near = MARKS[market as usize];
                let (up, down) = (near + rnd(near / 9), near - rnd(near / 9));
                let (take, stop) = if long { (up, down) } else { (down, up) };
                let _ = d.tide.try_open(
                    u, &market, &long, &margin, &(1 + rnd(5) as u32), &limit, &take, &stop,
                );
            }
            2 => {
                if let Some(p) = d.tide.account(u).positions.first() {
                    let _ = d.tide.try_close(u, &p.id);
                }
            }
            3 => {
                for p in d.tide.account(u).positions.iter() {
                    let _ = d.tide.try_liquidate(&d.admin, u, &p.id);
                }
            }
            4 => {
                let _ = d.tide.try_withdraw(u, &((1 + rnd(20_000)) as i128 * CENT));
            }
            5 => {
                if let Some(o) = d.tide.account(u).orders.first() {
                    let _ = d.tide.try_cancel(u, &o.id);
                }
            }
            _ => {
                let mut m = d.marks();
                for i in 0..5 {
                    let v = m.get(i).unwrap();
                    m.set(i, if rnd(8) == 0 { 0 } else { v - v / 21 + rnd(v / 21 * 2) });
                }
                d.wait(rnd(1_000));
                d.post(&m);
                for u in users {
                    let a = d.tide.account(u);
                    let ids = a.orders.iter().map(|o| o.id).chain(a.positions.iter().map(|p| p.id));
                    for id in ids {
                        filled += d.tide.try_fill(u, &id).is_ok() as u32;
                    }
                }
            }
        }
        d.solvent(&users);
    }
    assert!(filled > 100, "{filled}");
}
