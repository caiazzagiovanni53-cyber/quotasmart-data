import fs from "node:fs/promises";

const API_KEY = process.env.ODDS_API_KEY;
if (!API_KEY) {
  console.error("Errore: variabile d'ambiente ODDS_API_KEY mancante.");
  process.exit(1);
}

const SPORTS = [
  { key: "soccer_italy_serie_a", label: "Serie A", sport: "Calcio" },
  { key: "soccer_epl", label: "Premier League", sport: "Calcio" },
  { key: "soccer_uefa_champs_league", label: "Champions League", sport: "Calcio" },
  { key: "basketball_nba", label: "NBA", sport: "Basket" },
  { key: "americanfootball_nfl", label: "NFL", sport: "Football USA" },
  { key: "icehockey_nhl", label: "NHL", sport: "Hockey" },
  { key: "mma_mixed_martial_arts", label: "UFC / MMA", sport: "MMA" }
];

const REGIONS = "eu";
const MARKETS = "h2h";

function calculateNoVigProbs(oddsList) {
  const valid = oddsList.filter((o) => typeof o === "number" && o > 1);
  if (valid.length === 0) return [];
  const rawProbs = valid.map((o) => 1 / o);
  const sumRaw = rawProbs.reduce((acc, p) => acc + p, 0);
  return rawProbs.map((p) => p / sumRaw);
}

async function fetchSportOdds(sportCfg) {
  const url = `https://api.the-odds-api.com/v4/sports/${sportCfg.key}/odds/?apiKey=${API_KEY}&regions=${REGIONS}&markets=${MARKETS}&oddsFormat=decimal`;
  const res = await fetch(url);
  if (!res.ok) {
    const txt = await res.text();
    console.warn(`Avviso su ${sportCfg.key} (HTTP ${res.status}): ${txt}`);
    return [];
  }

  const remaining = res.headers.get("x-requests-remaining");
  const used = res.headers.get("x-requests-used");
  if (remaining !== null) {
    console.log(`[${sportCfg.label}] Crediti residui: ${remaining} | Usati: ${used}`);
  }

  const games = await res.json();
  const now = Date.now();

  return games
    .filter((g) => new Date(g.commence_time).getTime() > now - 3600 * 1000)
    .slice(0, 10)
    .map((game) => {
      const bookmaker = game.bookmakers?.[0];
      const market = bookmaker?.markets?.find((m) => m.key === MARKETS);
      const outcomes = market?.outcomes || [];

      const homeOutcome = outcomes.find((o) => o.name === game.home_team);
      const awayOutcome = outcomes.find((o) => o.name === game.away_team);
      const drawOutcome = outcomes.find((o) => o.name === "Draw");

      const oddsArr = [
        homeOutcome?.price,
        drawOutcome?.price,
        awayOutcome?.price
      ].filter((v) => typeof v === "number" && v > 1);

      const fairProbs = calculateNoVigProbs(oddsArr);
      const bestOdd = oddsArr.length ? Math.max(...oddsArr) : 1.85;
      const fairProb = fairProbs.length ? Math.max(...fairProbs) : 0.5;
      const estimatedProb = Math.min(0.92, Math.max(0.15, fairProb * 1.03));
      const edgePct = Number((((estimatedProb * bestOdd) - 1) * 100).toFixed(1));

      return {
        id: game.id,
        sport: sportCfg.sport,
        league: sportCfg.label,
        homeTeam: game.home_team,
        awayTeam: game.away_team,
        match: `${game.home_team} vs ${game.away_team}`,
        commenceTime: game.commence_time,
        bookmaker: bookmaker?.title || "Bookmaker EU",
        odds: {
          home: homeOutcome?.price ?? null,
          draw: drawOutcome?.price ?? null,
          away: awayOutcome?.price ?? null,
          selected: bestOdd
        },
        estimatedProb: Number((estimatedProb * 100).toFixed(1)),
        edgePct,
        riskLevel: edgePct >= 4 ? "Basso" : edgePct >= 1 ? "Medio" : "Alto"
      };
    });
}

async function main() {
  const allEvents = [];
  for (const sportCfg of SPORTS) {
    const events = await fetchSportOdds(sportCfg);
    allEvents.push(...events);
  }

  const payload = {
    updatedAt: new Date().toISOString(),
    totalEvents: allEvents.length,
    events: allEvents
  };

  await fs.writeFile("partite.json", JSON.stringify(payload, null, 2), "utf8");
  console.log(`Salvato partite.json con ${allEvents.length} eventi.`);
}

main().catch((err) => {
  console.error("Errore fatale:", err);
  process.exit(1);
});
