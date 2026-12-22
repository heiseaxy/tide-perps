extern crate std;
use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    vec, IntoVal,
};
use tide_tusd::{Token, TokenClient as Usd};

const D: i128 = 10_000_000; // one dollar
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
    tide.set_marks(&Vec::from_array(&env, MARKS));
    usd.faucet(&user);
    tide.deposit(&user, &(1_000 * D));
    Desk { env, tide, usd, admin, user }
}
impl Desk<'_> {
    fn wait(&self, s: u64) {
        self.env.ledger().with_mut(|l| l.timestamp += s);
    }
    /// Move Lido by `bps` in allowed steps.
    fn lido(&self, target: u64) {
        loop {
            let mut m = self.tide.state().marks;
            let now = m.get(0).unwrap();
            if now == target {
                return;
            }
            let step = now / 10;
            m.set(0, target.clamp(now - step, now + step));
            self.wait(MIN_GAP);
            self.tide.set_marks(&m);
        }
    }
    /// Every token in the contract belongs to the pool, a balance or a position's margin.
    fn solvent(&self, users: &[&Address]) {
        let s = self.tide.state();
        let mut owed = s.pool;
        let mut sizes = 0;
        for u in users {
            let a = self.tide.account(u);
            owed += a.balance;
            for p in a.positions.iter() {
                owed += p.margin;
                sizes += size(&p);
            }
        }
        assert_eq!(self.usd.balance(&self.tide.address), owed);
        assert_eq!(s.reserved, sizes);
        assert!(s.pool >= s.reserved);
    }
}

#[test]
fn deposit_trade_withdraw() {
    let d = desk();
    let p = d.tide.open(&d.user, &0, &true, &(100 * D), &2, &MARKS[0]);
    assert_eq!(p.entry, MARKS[0]);
    d.solvent(&[&d.user]);
    d.lido(MARKS[0] / 100 * 105);
    assert_eq!(d.tide.close(&d.user, &p.id, &0), 10 * D);
    assert_eq!(d.tide.account(&d.user).balance, 1_010 * D);
    d.tide.withdraw(&d.user, &(1_010 * D));
    assert_eq!(d.usd.balance(&d.user), 10_010 * D);
    assert_eq!(d.tide.state().pool, 99_990 * D);
    d.solvent(&[&d.user]);
}

#[test]
fn short_wins_on_a_fall_and_caps_hold() {
    let d = desk();
    let s = d.tide.open(&d.user, &0, &false, &(100 * D), &1, &0);
    let l = d.tide.open(&d.user, &0, &true, &(100 * D), &1, &u64::MAX);
    d.lido(MARKS[0] / 2);
    assert_eq!(d.tide.close(&d.user, &s.id, &u64::MAX), 50 * D);
    assert_eq!(d.tide.close(&d.user, &l.id, &0), -50 * D);
    let l = d.tide.open(&d.user, &0, &true, &(100 * D), &1, &u64::MAX);
    d.lido(MARKS[0] * 2); // 4x: the win stops at the position size
    assert_eq!(d.tide.close(&d.user, &l.id, &0), 100 * D);
    d.solvent(&[&d.user]);
}

#[test]
fn liquidation_pays_keeper_and_returns_the_rest() {
    let d = desk();
    let keeper = Address::generate(&d.env);
    let p = d.tide.open(&d.user, &0, &true, &(100 * D), &5, &u64::MAX);
    d.lido(MARKS[0] / 100 * 83); // lost 85%
    assert_eq!(
        d.tide.try_liquidate(&keeper, &d.user, &p.id),
        Err(Ok(Error::NotLiquidatable.into()))
    );
    d.lido(MARKS[0] / 100 * 81); // lost 95%
    assert_eq!(d.tide.liquidate(&keeper, &d.user, &p.id), D);
    assert_eq!(d.usd.balance(&keeper), D);
    assert_eq!(d.tide.account(&d.user).balance, 904 * D);
    d.solvent(&[&d.user]);
    let q = d.tide.open(&d.user, &0, &false, &(100 * D), &5, &0);
    d.lido(MARKS[0]); // lost more than everything: nothing left for a bounty
    assert_eq!(d.tide.liquidate(&keeper, &d.user, &q.id), 0);
    assert_eq!(d.tide.account(&d.user).balance, 804 * D);
    d.solvent(&[&d.user]);
}

#[test]
fn stale_feed_blocks_trades_but_never_withdrawals() {
    let d = desk();
    let p = d.tide.open(&d.user, &0, &true, &(100 * D), &1, &u64::MAX);
    d.wait(MAX_AGE + 1);
    let open = d.tide.try_open(&d.user, &0, &true, &(100 * D), &1, &u64::MAX);
    assert_eq!(open, Err(Ok(Error::StaleMark.into())));
    assert_eq!(d.tide.try_close(&d.user, &p.id, &0), Err(Ok(Error::StaleMark.into())));
    assert_eq!(d.tide.try_liquidate(&d.admin, &d.user, &p.id), Err(Ok(Error::StaleMark.into())));
    d.tide.withdraw(&d.user, &(900 * D));
    d.wait(FEED_DEAD);
    assert_eq!(d.tide.close(&d.user, &p.id, &0), 0);
    d.tide.withdraw(&d.user, &(100 * D));
    d.solvent(&[&d.user]);
}

#[test]
fn pause_blocks_new_risk_only() {
    let d = desk();
    let p = d.tide.open(&d.user, &1, &false, &(100 * D), &1, &0);
    d.tide.set_paused(&true);
    assert_eq!(d.tide.try_deposit(&d.user, &D), Err(Ok(Error::Paused.into())));
    let open = d.tide.try_open(&d.user, &0, &true, &(100 * D), &1, &u64::MAX);
    assert_eq!(open, Err(Ok(Error::Paused.into())));
    d.tide.close(&d.user, &p.id, &u64::MAX);
    d.tide.withdraw(&d.user, &(1_000 * D));
}

#[test]
fn feed_limits() {
    let d = desk();
    let m = |x: u64| vec![&d.env, x, MARKS[1], MARKS[2], MARKS[3], MARKS[4]];
    assert_eq!(d.tide.try_set_marks(&m(MARKS[0])), Err(Ok(Error::TooSoon.into())));
    d.wait(MIN_GAP);
    assert_eq!(d.tide.try_set_marks(&m(MARKS[0] / 100 * 111)), Err(Ok(Error::BadMarks.into())));
    assert_eq!(d.tide.try_set_marks(&m(MARKS[0] / 100 * 89)), Err(Ok(Error::BadMarks.into())));
    assert_eq!(d.tide.try_set_marks(&m(0)), Err(Ok(Error::BadMarks.into())));
    assert_eq!(d.tide.try_set_marks(&vec![&d.env, 1u64]), Err(Ok(Error::BadMarks.into())));
    d.tide.set_marks(&m(MARKS[0] / 100 * 110));
}

#[test]
fn bad_orders_are_refused() {
    let d = desk();
    let go = |market, margin, lev, limit| {
        d.tide.try_open(&d.user, &market, &true, &margin, &lev, &limit).err().unwrap().unwrap()
    };
    assert_eq!(go(5, 100 * D, 1, u64::MAX), Error::BadMarket.into());
    assert_eq!(go(0, D - CENT, 1, u64::MAX), Error::BadAmount.into());
    assert_eq!(go(0, 100 * D + 1, 1, u64::MAX), Error::BadAmount.into());
    assert_eq!(go(0, 10_001 * D, 1, u64::MAX), Error::BadAmount.into());
    assert_eq!(go(0, 100 * D, 0, u64::MAX), Error::BadLeverage.into());
    assert_eq!(go(0, 100 * D, 6, u64::MAX), Error::BadLeverage.into());
    assert_eq!(go(0, 1_001 * D, 1, u64::MAX), Error::InsufficientBalance.into());
    assert_eq!(go(0, 100 * D, 1, MARKS[0] - 1), Error::PriceMoved.into());
    assert_eq!(d.tide.try_deposit(&d.user, &-D), Err(Ok(Error::BadAmount.into())));
    assert_eq!(d.tide.try_withdraw(&d.user, &-D), Err(Ok(Error::BadAmount.into())));
    assert_eq!(d.tide.try_withdraw(&d.user, &(1_001 * D)), Err(Ok(Error::InsufficientBalance.into())));
    assert_eq!(d.tide.try_close(&d.user, &99, &0), Err(Ok(Error::NoSuchPosition.into())));
    for _ in 0..MAX_POSITIONS {
        d.tide.open(&d.user, &0, &true, &D, &1, &u64::MAX);
    }
    assert_eq!(go(0, D, 1, u64::MAX), Error::TooManyPositions.into());
}

#[test]
fn pool_reserves_every_possible_win() {
    let d = desk();
    d.tide.defund(&(99_600 * D)); // leaves $400
    let p = d.tide.open(&d.user, &0, &true, &(80 * D), &5, &u64::MAX);
    let more = d.tide.try_open(&d.user, &0, &true, &D, &1, &u64::MAX);
    assert_eq!(more, Err(Ok(Error::PoolFull.into())));
    assert_eq!(d.tide.try_defund(&D), Err(Ok(Error::PoolFull.into())));
    d.lido(MARKS[0] * 2);
    assert_eq!(d.tide.close(&d.user, &p.id, &0), 400 * D);
    d.solvent(&[&d.user]);
}

#[test]
fn one_trader_cannot_act_for_another() {
    let d = desk();
    let thief = Address::generate(&d.env);
    let p = d.tide.open(&d.user, &0, &true, &(100 * D), &1, &u64::MAX);
    assert_eq!(d.tide.try_close(&thief, &p.id, &0), Err(Ok(Error::NoSuchPosition.into())));
    assert_eq!(d.tide.try_withdraw(&thief, &D), Err(Ok(Error::InsufficientBalance.into())));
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
    sign("close", (&d.user, p.id, 0u64).into_val(&d.env));
    assert!(d.tide.try_close(&d.user, &p.id, &0).is_err());
    sign("defund", (D,).into_val(&d.env));
    assert!(d.tide.try_defund(&D).is_err());
    sign("set_paused", (true,).into_val(&d.env));
    assert!(d.tide.try_set_paused(&true).is_err());
    sign("set_feeder", (&thief,).into_val(&d.env));
    assert!(d.tide.try_set_feeder(&thief).is_err());
    sign("propose_admin", (&thief,).into_val(&d.env));
    assert!(d.tide.try_propose_admin(&thief).is_err());
    d.wait(MIN_GAP);
    let m = Vec::from_array(&d.env, MARKS);
    sign("set_marks", (m.clone(),).into_val(&d.env));
    assert!(d.tide.try_set_marks(&m).is_err());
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
    for _ in 0..600 {
        let u = users[rnd(3) as usize];
        match rnd(6) {
            0 | 1 => {
                let margin = (100 + rnd(50_000)) as i128 * CENT;
                let long = rnd(2) == 0;
                let limit = if long { u64::MAX } else { 0 };
                let _ = d.tide.try_open(
                    u, &(rnd(5) as u32), &long, &margin, &(1 + rnd(5) as u32), &limit,
                );
            }
            2 => {
                if let Some(p) = d.tide.account(u).positions.first() {
                    d.tide.close(u, &p.id, &if p.long { 0 } else { u64::MAX });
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
            _ => {
                let mut m = d.tide.state().marks;
                for i in 0..5 {
                    let v = m.get(i).unwrap();
                    m.set(i, v - v / 11 + rnd(v / 11 * 2));
                }
                d.wait(MIN_GAP);
                d.tide.set_marks(&m);
            }
        }
        d.solvent(&users);
    }
}
