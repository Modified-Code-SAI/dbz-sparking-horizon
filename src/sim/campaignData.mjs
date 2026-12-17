/**
 * Z-Saga Story Campaign (3 Arcs: 6 Main + 3 Secret What-If Sparking Nodes)
 * and Deterministic 8-Competitor World Tournament Bracket Engine.
 * Zero DOM / Zero Three.js dependencies.
 */

import { FIGHTER_IDS, getFighterDef } from './fightersData.mjs';
import { createSeededRng } from './prng.mjs';

export const SAGA_ARCS = [
  {
    id: 'saiyan_invasion',
    title: 'SAIYAN INVASION',
    subtitle: 'Earth Canyon Clash of Bloodlines',
    accentHex: '#f97316',
    nodes: [
      {
        id: 'saga_1_1',
        arcId: 'saiyan_invasion',
        title: 'CANYON SHOWDOWN',
        subtitle: 'Confront the Saiyan Prince in Gizard Wasteland',
        isWhatIf: false,
        unlockCondition: null,
        zoneId: 'wasteland',
        stocks: 2,
        difficulty: 0.36,
        team0: ['goku'],
        team1: ['vegeta'],
        bossConfig: null,
        introLines: [
          { speaker: 'vegeta', text: 'A low-class warrior dares stand before the Prince of all Saiyans?' },
          { speaker: 'goku', text: 'Even a low-class warrior can surpass an elite if he trains hard enough!' },
        ],
        midFightLine: { speaker: 'vegeta', text: 'Enough warm-ups — witness the might of royal Saiyan blood!' },
        rewards: { zeni: 650, dragonBallStar: 1, unlockFighter: null },
      },
      {
        id: 'saga_1_2',
        arcId: 'saiyan_invasion',
        title: 'GALICK OVERDRIVE',
        subtitle: 'Survive Vegeta Phase 2 with Piccolo Tag Support',
        isWhatIf: false,
        unlockCondition: { type: 'complete_node', nodeId: 'saga_1_1', label: 'Clear Canyon Showdown' },
        zoneId: 'wasteland',
        stocks: 3,
        difficulty: 0.50,
        team0: ['goku', 'piccolo'],
        team1: ['vegeta'],
        bossConfig: {
          twoPhase: true,
          superArmorHits: 2,
          phase2TriggerStocks: 1,
          name: 'OVERDRIVE PRINCE VEGETA',
        },
        introLines: [
          { speaker: 'piccolo', text: 'Stay sharp, Goku. Tag me in the moment his guard cracks.' },
          { speaker: 'vegeta', text: 'Two against one? I will reduce this entire canyon to dust!' },
        ],
        midFightLine: { speaker: 'vegeta', text: 'Now face my full power — GALICK GUN FIRE!' },
        rewards: { zeni: 950, dragonBallStar: 2, unlockFighter: null },
      },
      {
        id: 'saga_1_whatif',
        arcId: 'saiyan_invasion',
        title: 'WHAT-IF: PRINCE OF EARTH',
        subtitle: 'Secret Sparking Branch — Vegeta & Piccolo vs Saiyan Duo',
        isWhatIf: true,
        unlockCondition: {
          type: 'whatif_saiyan',
          sourceNodeId: 'saga_1_2',
          label: 'Clear Galick Overdrive with >= 1 Beam Clash or fast finish',
        },
        zoneId: 'wasteland',
        stocks: 3,
        difficulty: 0.64,
        team0: ['vegeta', 'piccolo'],
        team1: ['goku', 'gohan'],
        bossConfig: null,
        introLines: [
          { speaker: 'vegeta', text: 'If I am to claim this planet, I will forge my own alliance.' },
          { speaker: 'goku', text: 'Whoa — Vegeta and Piccolo teaming up?! Come on, Gohan!' },
        ],
        midFightLine: { speaker: 'gohan', text: 'Dad, their combined Ki is off the charts!' },
        rewards: { zeni: 1500, dragonBallStar: 3, unlockFighter: null },
      },
    ],
  },
  {
    id: 'namek_cataclysm',
    title: 'NAMEK CATACLYSM',
    subtitle: 'Emerald Seas to Erupting Volcanic Core',
    accentHex: '#14b8a6',
    nodes: [
      {
        id: 'saga_2_1',
        arcId: 'namek_cataclysm',
        title: 'NAMEKIAN STAND',
        subtitle: 'Piccolo & Teen Gohan intercept Emperor Frieza',
        isWhatIf: false,
        unlockCondition: { type: 'complete_node', nodeId: 'saga_1_2', label: 'Clear Galick Overdrive' },
        zoneId: 'namek',
        stocks: 3,
        difficulty: 0.54,
        team0: ['piccolo', 'gohan'],
        team1: ['frieza'],
        bossConfig: null,
        introLines: [
          { speaker: 'frieza', text: 'How charming — a Namekian relic and a trembling Saiyan child.' },
          { speaker: 'gohan', text: 'We will never hand over the Namekian Dragon Balls, Frieza!' },
        ],
        midFightLine: { speaker: 'piccolo', text: 'Do not hesitate, Gohan — unleash your hidden rage!' },
        rewards: { zeni: 1100, dragonBallStar: 4, unlockFighter: 'gohan' },
      },
      {
        id: 'saga_2_2',
        arcId: 'namek_cataclysm',
        title: 'FIVE MINUTES TO DOOM',
        subtitle: 'Shatter Namek against 2-Phase 100% Full Power Frieza',
        isWhatIf: false,
        unlockCondition: { type: 'complete_node', nodeId: 'saga_2_1', label: 'Clear Namekian Stand' },
        zoneId: 'namek',
        stocks: 3,
        difficulty: 0.66,
        team0: ['goku', 'piccolo'],
        team1: ['frieza'],
        bossConfig: {
          twoPhase: true,
          superArmorHits: 2,
          phase2TriggerStocks: 1,
          triggerCataclysm: true,
          name: '100% EMPEROR FRIEZA',
        },
        introLines: [
          { speaker: 'goku', text: 'I am the Saiyan who came all the way from Earth to defeat you!' },
          { speaker: 'frieza', text: 'Then burn alongside this wretched emerald rock!' },
        ],
        midFightLine: { speaker: 'frieza', text: 'Namek has five minutes left — try surviving its dying core!' },
        rewards: { zeni: 1750, dragonBallStar: 5, unlockFighter: null },
      },
      {
        id: 'saga_2_whatif',
        arcId: 'namek_cataclysm',
        title: 'WHAT-IF: DUAL SUPER SAIYANS',
        subtitle: 'Secret Sparking Branch — Goku & Vegeta on Dying Namek',
        isWhatIf: true,
        unlockCondition: {
          type: 'whatif_namek',
          sourceNodeId: 'saga_2_2',
          label: 'Trigger Planet Namek Cataclysm and defeat Frieza Awakened',
        },
        zoneId: 'dying_namek',
        stocks: 3,
        difficulty: 0.74,
        team0: ['goku', 'vegeta'],
        team1: ['frieza', 'cell'],
        bossConfig: null,
        introLines: [
          { speaker: 'vegeta', text: 'Two Super Saiyans on a dying world — history bends to us!' },
          { speaker: 'cell', text: 'Fascinating temporal anomaly. Let me test both Saiyans at once.' },
        ],
        midFightLine: { speaker: 'goku', text: 'Watch the lava geysers, Vegeta — let us finish this together!' },
        rewards: { zeni: 2100, dragonBallStar: 6, unlockFighter: null },
      },
    ],
  },
  {
    id: 'cell_games',
    title: 'CELL GAMES & TIME RIFT',
    subtitle: 'Time Chamber Ascension & World Arena Climax',
    accentHex: '#22c55e',
    nodes: [
      {
        id: 'saga_3_1',
        arcId: 'cell_games',
        title: 'BEYOND SUPER SAIYAN',
        subtitle: 'Hyperbolic Time Chamber 2v2 Sparring',
        isWhatIf: false,
        unlockCondition: { type: 'complete_node', nodeId: 'saga_2_2', label: 'Clear Five Minutes to Doom' },
        zoneId: 'time_chamber',
        stocks: 3,
        difficulty: 0.62,
        team0: ['gohan', 'goku'],
        team1: ['vegeta', 'piccolo'],
        bossConfig: null,
        introLines: [
          { speaker: 'goku', text: 'Inside the Time Chamber, one day equals a full year. Push past your limits, Gohan!' },
          { speaker: 'gohan', text: 'Right, Dad! I will surpass Super Saiyan right here!' },
        ],
        midFightLine: { speaker: 'gohan', text: 'I can feel a lightning storm awakening inside my Ki!' },
        rewards: { zeni: 1300, dragonBallStar: 7, unlockFighter: null },
      },
      {
        id: 'saga_3_2',
        arcId: 'cell_games',
        title: 'THE CELL GAMES FINALE',
        subtitle: 'Defeat 2-Phase Super Perfect Cell on the Tournament Ring',
        isWhatIf: false,
        unlockCondition: { type: 'complete_node', nodeId: 'saga_3_1', label: 'Clear Beyond Super Saiyan' },
        zoneId: 'tournament',
        stocks: 3,
        difficulty: 0.74,
        team0: ['gohan', 'goku'],
        team1: ['cell'],
        bossConfig: {
          twoPhase: true,
          superArmorHits: 2,
          phase2TriggerStocks: 1,
          cellRegen: true,
          name: 'SUPER PERFECT CELL',
        },
        introLines: [
          { speaker: 'cell', text: 'Step onto my ring, boy. Show me the hidden power Goku boasts about!' },
          { speaker: 'gohan', text: 'I will not hold back anymore... Cell, you are finished!' },
        ],
        midFightLine: { speaker: 'cell', text: 'Impressive! Now witness my Super Perfect regeneration — SOLAR KAMEHAMEHA!' },
        rewards: { zeni: 2600, dragonBallStar: 4, unlockFighter: 'cell' },
      },
      {
        id: 'saga_3_whatif',
        arcId: 'cell_games',
        title: 'WHAT-IF: SOLAR CATACLYSM RIFT',
        subtitle: 'Secret Sparking Branch — Apex Bio-Emperor Raid on Dying Namek',
        isWhatIf: true,
        unlockCondition: {
          type: 'whatif_cell',
          sourceNodeId: 'saga_3_2',
          label: 'Clear The Cell Games Finale using Sparking! or Meteor Ultimate',
        },
        zoneId: 'dying_namek',
        stocks: 3,
        difficulty: 0.84,
        team0: ['gohan', 'vegeta'],
        team1: ['cell', 'frieza'],
        bossConfig: {
          twoPhase: true,
          superArmorHits: 3,
          phase2TriggerStocks: 1,
          cellRegen: true,
          name: 'APEX BIO-EMPEROR CELL',
        },
        introLines: [
          { speaker: 'cell', text: 'With Frieza cells and a collapsing star, perfection becomes absolute.' },
          { speaker: 'gohan', text: 'Even across time rifts, we will stop your Solar System Kamehameha!' },
        ],
        midFightLine: { speaker: 'vegeta', text: 'Do not blink, kid — fire everything you have!' },
        rewards: { zeni: 3200, dragonBallStar: 7, unlockFighter: null },
      },
    ],
  },
];

export const SAGA_NODES = SAGA_ARCS.flatMap((arc) => arc.nodes);

export function getSagaNode(id) {
  return SAGA_NODES.find((n) => n.id === id) || SAGA_NODES[0];
}

export function isSagaNodeUnlocked(nodeOrId, progression = null) {
  const node = typeof nodeOrId === 'string' ? getSagaNode(nodeOrId) : nodeOrId;
  if (!node) return false;
  if (!node.unlockCondition) return true;
  if (!progression) return !node.isWhatIf && node.id === 'saga_1_1';
  const completed = Array.isArray(progression.completedSagaNodes) ? progression.completedSagaNodes : [];
  const unlockedWhatIf = Array.isArray(progression.unlockedWhatIfNodes) ? progression.unlockedWhatIfNodes : [];
  if (node.isWhatIf) {
    return unlockedWhatIf.includes(node.id) || completed.includes(node.id);
  }
  if (node.unlockCondition.type === 'complete_node') {
    return completed.includes(node.unlockCondition.nodeId);
  }
  return true;
}

/**
 * Creates a deterministic 8-Competitor World Tournament Bracket (Quarter-Final -> Semi-Final -> Grand Final).
 */
export function createTournamentBracket(playerFighterId = 'goku', seed = 4201) {
  const rng = createSeededRng(seed);
  const playerDef = getFighterDef(playerFighterId);
  const others = FIGHTER_IDS.filter((id) => id !== playerDef.id);

  // Deterministic Fisher-Yates shuffle on rival pool, then expand to 7 CPU entrants
  const shuffled = [...others];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const cpuEntrants = [];
  for (let i = 0; i < 7; i++) {
    cpuEntrants.push(shuffled[i % shuffled.length]);
  }

  const entrants = [
    { slotIndex: 0, fighterId: playerDef.id, name: playerDef.name, isPlayer: true, seedRank: 1 },
    ...cpuEntrants.map((fid, idx) => {
      const d = getFighterDef(fid);
      return {
        slotIndex: idx + 1,
        fighterId: d.id,
        name: d.name,
        isPlayer: false,
        seedRank: idx + 2,
      };
    }),
  ];

  const qf = [
    { id: 'qf_0', a: entrants[0], b: entrants[1], winner: null },
    { id: 'qf_1', a: entrants[2], b: entrants[3], winner: null },
    { id: 'qf_2', a: entrants[4], b: entrants[5], winner: null },
    { id: 'qf_3', a: entrants[6], b: entrants[7], winner: null },
  ];
  const sf = [
    { id: 'sf_0', a: null, b: null, winner: null },
    { id: 'sf_1', a: null, b: null, winner: null },
  ];
  const fin = [
    { id: 'final_0', a: null, b: null, winner: null },
  ];

  const prizeDragonBallStar = 1 + (Math.abs(Math.floor(seed)) % 7);

  return {
    seed,
    zoneId: 'tournament',
    stocks: 2,
    roundIndex: 0,
    roundNames: ['QUARTER-FINAL', 'SEMI-FINAL', 'GRAND FINAL'],
    roundDifficulties: [0.44, 0.62, 0.78],
    playerFighterId: playerDef.id,
    status: 'active', // 'active' | 'champion' | 'eliminated'
    championId: null,
    prizeZeni: 2200,
    prizeDragonBallStar,
    entrants,
    rounds: [qf, sf, fin],
    currentOpponentId: qf[0].b.fighterId,
    currentOpponentName: qf[0].b.name,
  };
}

/**
 * Advances the World Tournament Bracket deterministically after the player's match finishes.
 */
export function advanceTournamentBracket(bracket, playerWon) {
  if (!bracket || bracket.status !== 'active') return bracket;
  const rIdx = bracket.roundIndex;
  const round = bracket.rounds[rIdx];
  if (!round) return bracket;

  const rng = createSeededRng(bracket.seed + (rIdx + 1) * 997);

  for (let mIdx = 0; mIdx < round.length; mIdx++) {
    const match = round[mIdx];
    if (!match.a || !match.b) continue;
    if (match.a.isPlayer || match.b.isPlayer) {
      const playerEntrant = match.a.isPlayer ? match.a : match.b;
      const cpuEntrant = match.a.isPlayer ? match.b : match.a;
      match.winner = playerWon ? playerEntrant : cpuEntrant;
    } else {
      // Deterministic CPU vs CPU bracket simulation
      const defA = getFighterDef(match.a.fighterId);
      const defB = getFighterDef(match.b.fighterId);
      const weightA = (defA.baseDmgMult + defA.baseSpeedMult) * 0.5 + (rng() - 0.5) * 0.25;
      const weightB = (defB.baseDmgMult + defB.baseSpeedMult) * 0.5 + (rng() - 0.5) * 0.25;
      match.winner = weightA >= weightB ? match.a : match.b;
    }
  }

  // Propagate winners into next round
  const nextRound = bracket.rounds[rIdx + 1];
  if (nextRound) {
    for (let i = 0; i < nextRound.length; i++) {
      nextRound[i].a = round[i * 2]?.winner || null;
      nextRound[i].b = round[i * 2 + 1]?.winner || null;
    }
  }

  if (!playerWon) {
    bracket.status = 'eliminated';
    bracket.championId = round[0]?.winner?.fighterId || null;
    bracket.currentOpponentId = null;
    bracket.currentOpponentName = null;
    return bracket;
  }

  if (rIdx >= bracket.rounds.length - 1) {
    bracket.status = 'champion';
    bracket.championId = bracket.playerFighterId;
    bracket.currentOpponentId = null;
    bracket.currentOpponentName = null;
    return bracket;
  }

  bracket.roundIndex = rIdx + 1;
  const playerNextMatch = bracket.rounds[bracket.roundIndex].find(
    (m) => m.a?.isPlayer || m.b?.isPlayer
  );
  if (playerNextMatch) {
    const opp = playerNextMatch.a?.isPlayer ? playerNextMatch.b : playerNextMatch.a;
    bracket.currentOpponentId = opp?.fighterId || 'vegeta';
    bracket.currentOpponentName = opp?.name || 'VEGETA';
  }
  return bracket;
}
