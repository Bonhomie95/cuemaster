// The screens and buttons the UI walk exercises, in the order a new player meets them.
// `a` and `b` are two players on two origins; every `check` is one line in the report.
/** A win deals its prizes one tap at a time; tap through them until the card shows its buttons. */
const collect = async (p) => {
  await p.see("VICTORY");
  await p.until(`(() => {
    if (document.querySelector('[aria-label="Leave table"]')) return true;
    [...document.querySelectorAll('[role=button]')].find((e) => /TAP$/.test(e.innerText))?.click();
    return false;
  })()`);
};
export const walkSteps = [
  async ({ a, check, enter, sleep, snap, unlock }) => {
    await check("guest entry and the name step", async () => {
      await enter(a);
      await snap(a, "00-welcome-name");
      await a.type("Player name", "CueAce");
      await a.tap("Save and play");
      await a.see("Play Online");
      await unlock(a);
    });
    await check("home", async () => {
      await a.see("Vs Computer");
      await sleep(1500); // the cards land one by one
      await snap(a, "01-home");
    });
    await check("the More menu reaches every other page", async () => {
      for (const [tile, heading] of [
        ["Tables", "Tables"],
        ["Practice", "Practice"],
        ["Tournaments", "Tournaments"],
        ["How to play", "8-ball in a minute"],
        ["Settings", "Sound & play"],
        ["Invite friends", "You both get"],
        ["Leaderboard", "My country"],
        ["Leagues", "Not on this week's table yet"],
      ]) {
        await a.tap("More");
        await a.tap(tile);
        await a.see(heading);
        await snap(a, "02-" + tile.toLowerCase().replaceAll(" ", "-"));
      }
      await a.tap("Home");
      await a.see("Play Online");
    });
    await check("profile", async () => {
      await a.tap("Open profile");
      await a.see("Player profile");
      await snap(a, "04-profile");
      await a.tap("Home");
    });
  },
  async ({ a, check, snap, sleep }) => {
    await check("daily streak: claim day 1 once", async () => {
      await a.tap("Daily rewards");
      await a.see("Day 1");
      await snap(a, "12-daily");
      await a.tap("Claim");
      await a.until(
        "[...document.querySelectorAll('[aria-label]')].some(e => /^Day 1: .*collected/.test(e.getAttribute('aria-label')))",
      );
    });
    await check("free coins: collect, then a countdown", async () => {
      await a.tap("Collect the free gift");
      await a.until(
        "[...document.querySelectorAll('[aria-label]')].some(e => e.getAttribute('aria-label').startsWith('Next free gift in'))",
      );
    });
    await check("the prize wheel: one free spin, then its prize", async () => {
      await a.tap("Spin");
      await a.see("Your free spin is ready");
      await sleep(600);
      await snap(a, "13-wheel");
      await a.tap("Spin the wheel");
      await a.see(/You won|Jackpot!/, 12000);
      await snap(a, "13a-wheel-prize");
      await a.see("No spins left today");
    });
    await check(
      "Daily Aim shows the current target and verifies the shot",
      async () => {
        await a.tap("Close daily rewards");
        await a.tap("Daily Aim");
        await a.see("Today’s target");
        await snap(a, "13b-lucky");
        await a.tap("Take the shot");
        await a.see("POWER");
        await sleep(2500);
        // A hint banner, when one shows, would sit in the store screenshot of this table.
        await a.tap("Dismiss message").catch(() => {});
        await a.eval("__cm.angle = 0; __cm.power = 0.085; __cm.shoot()");
        await sleep(1200);
        await snap(a, "13c-lucky-rolling");
        await a.see("Back to daily rewards", 20000);
        await sleep(700);
        await snap(a, "13d-lucky-result");
        await a.tap("Back to daily rewards");
        await a.see("Attempt complete");
      },
    );
    await check("missions and the pass", async () => {
      await a.tap("Missions");
      await a.see(/Finish all three|Claim bonus/);
      await snap(a, "14-missions");
      await a.tap("Pass");
      await a.see("Unlock premium");
      await snap(a, "15-pass");
      await a.tap("Unlock premium");
      await a.see("Top up");
    });
    await check("shop tabs", async () => {
      await a.tap("Rubies");
      await a.see("Handful of rubies");
      await snap(a, "16-shop-rubies");
      await a.tap("Coins");
      await a.see("Pile of coins");
      await a.tap("Offers");
      await a.see("Starter pack");
      await a.see("Piggy bank");
      await a.see("0 / 5,000");
      await snap(a, "17-shop-offers");
      await a.tap("Close shop"); // back to the pass, where the shop was opened from
      await a.tap("Close daily rewards");
      await a.see("Play Online");
    });
    await check("free play: aim, shoot, settle, leave", async () => {
      await a.tap("Free Play");
      await a.see("POWER");
      await sleep(2500);
      await a.eval("__cm.angle = 0.004; __cm.power = 1; __cm.shoot()");
      await sleep(900);
      await snap(a, "05-break");
      await a.until("!__cm.running");
      await a.tap("Table settings");
      await a.tap("Quit match");
      await a.tap("Quit");
      await a.see("Play Online");
    });
    await check("vs computer: VS card, then forfeit", async () => {
      await a.tap("Vs Computer");
      await a.tap("Enter Lagos");
      await a.see("House rival");
      await snap(a, "06-vs-house");
      await sleep(2600);
      await a.tap("Table settings");
      await a.tap("Quit match");
      await a.tap("Quit");
      await a.see("Choose your venue");
      await a.eval(
        `[...document.querySelectorAll("div")].filter((d) => d.scrollWidth > d.clientWidth + 200).forEach((d) => (d.scrollLeft = d.scrollWidth))`,
      );
      await a.see("Monaco");
      await a.tap("Dismiss message"); // the "Match forfeited." toast, for a clean picture
    });
  },
  async ({ a, b, check, enter, snap, sleep, city, unlock }) => {
    await check("second player joins", async () => {
      await enter(b);
      await b.tap("Skip for now");
      await b.see("Play Online");
      await unlock(b);
    });
    await check(`online: both queue at ${city} and meet`, async () => {
      await a.tap("Play a player online");
      await a.eval(
        `(() => { const b = document.querySelector('[aria-label^="Enter ${city}"]'); let d = b; while (d && d.scrollWidth <= d.clientWidth + 1) d = d.parentElement; if (d) d.scrollLeft += b.getBoundingClientRect().left - d.getBoundingClientRect().left - 20; })()`,
      );
      await sleep(700);
      await snap(a, "06b-venues");
      await a.tap(`Enter ${city}`);
      await a.see("FINDING AN OPPONENT");
      await snap(a, "07-searching");
      await b.tap("Play Online");
      await b.tap(`Enter ${city}`);
      await a.see("WINNER TAKES ◉");
      await snap(a, "08-vs-online");
    });
    await check("online: the break plays on both phones", async () => {
      await sleep(3600);
      const breaker = (await a.eval("__cm.cpuTurn")) ? b : a;
      await breaker.eval("__cm.angle = 0.004; __cm.power = 1; __cm.shoot()");
      await sleep(1200);
      await snap(a, "09-online-break");
      for (const p of [a, b])
        await p.until("!__cm.running && __cm.localSeq >= 1");
      const [ta, tb] = await Promise.all(
        [a, b].map((p) =>
          p.eval(
            "JSON.stringify(__cm.world.balls.map(b => [b.id, b.pocketed, b.x.toFixed(4), b.z.toFixed(4)]))",
          ),
        ),
      );
      if (ta !== tb) throw Error("the two phones disagree about the table");
    });
    await check("online: resign, result card, rematch offer", async () => {
      await b.tap("Table settings");
      await b.tap("Quit match");
      await b.tap("Resign");
      await collect(a);
      await sleep(2000); // then they land together
      await snap(a, "10-victory");
      await a.tap("Leave table");
      await a.see("Choose your venue");
    });
    await check(
      "crate: the win's crate starts, then rubies open it",
      async () => {
        await a.tap("Home");
        await a.see("1 crate");
        await a.tap("Crates");
        await a.see("Start unlock");
        await a.tap("Start unlock");
        await a.see(/\d+[ms] left/);
        await snap(a, "20-crates");
        // Rubies come from the walk's database access; without it the timer is the last thing to see.
        if (await a.eval("/Open now/.test(document.body.innerText)")) {
          if (process.env.WALK_MONGO) {
            await a.tap("Open now");
            await a.see("TAP", 8000);
            await snap(a, "21-crate-prize");
            await a.until(`(() => {
            if (document.querySelector('[aria-label="Collect"]')) return true;
            [...document.querySelectorAll('[role=button]')].find((e) => /TAP$/.test(e.innerText))?.click();
            return false;
          })()`);
            await sleep(900);
            await snap(a, "22-crate-open");
            await a.tap("Collect");
            await a.until(
              "!/Start unlock|Open now/.test(document.body.innerText)",
            );
          }
        } else throw Error("no ruby price on an unlocking crate");
        await a.tap("Home");
        await a.tap("Play Online");
      },
    );
    await check("friend table by code", async () => {
      await a.tap("Play a friend with a room code");
      await a.tap(`Enter ${city}`);
      await a.see("Room code");
      await a.see(/Waiting for your friend/);
      const code = await a.eval(
        "document.querySelector('[aria-label^=\"Room code \"]').getAttribute('aria-label').slice(10)",
      );
      await snap(a, "11-friend-room");
      await b.see("Choose your venue");
      await b.tap("Play a friend with a room code");
      await b.tap("Join a friend's table with a code");
      await b.type("Room code", code);
      await b.tap("Join room");
      await a.see("FRIENDLY");
      await sleep(3600);
      await a.tap("Table settings");
      await a.tap("Quit match");
      await a.tap("Resign");
      await collect(b);
      await b.tap("Leave table");
    });
    await check(
      "leagues and piggy bank: online results reach both",
      async () => {
        // The matchmade match put both players in this week's Bronze league; the friend room
        // did not count there, but both matches filled the piggy bank (lost 40, then won 100).
        await b.tap("More");
        await b.tap("Leagues");
        await b.see(/Bronze · league 1 of \d/);
        await b.see("CueAce");
        await snap(b, "18-leagues");
        await b.tap("Home");
        await b.tap("Shop");
        await b.see("Piggy bank");
        await b.see("140 / 5,000");
        await snap(b, "19-piggy");
        await b.tap("Close shop");
      },
    );
    await check(
      "online: alone at the venue, an opponent still arrives",
      async () => {
        await a.see("Choose your venue");
        await a.tap("Play a player online");
        await a.tap("Enter Lagos");
        await a.see("FINDING AN OPPONENT");
        await a.see("WINNER TAKES ◉ 500", 14000);
        await snap(a, "18-vs-regular");
        await sleep(3600);
        // Break if it is ours, then wait for the regular's own shot to arrive and play out.
        const mine = await a.eval("!__cm.cpuTurn");
        if (mine)
          await a.eval("__cm.angle = 0.004; __cm.power = 1; __cm.shoot()");
        await a.until("!__cm.running && __cm.localSeq >= 1", 30000);
        if (await a.eval("__cm.cpuTurn"))
          await a.until(
            `!__cm.running && __cm.localSeq >= ${mine ? 2 : 1}`,
            30000,
          );
        await snap(a, "19-regular-shot");
        // Resigning from the menu leaves the table at once; the loss is settled on the server.
        await a.tap("Table settings");
        await a.tap("Quit match");
        await a.tap("Resign");
        await a.see("Choose your venue");
      },
    );
  },
];
