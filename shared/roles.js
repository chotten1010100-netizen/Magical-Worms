export const ROLE_ORDER = [
  'sniper', 'bomber', 'support', 'brawler',
  'trickster', 'architect', 'chaotic', 'summoner',
];

export const ROLES = {
  sniper:    { id: 'sniper',    name: 'Sniper',    color: '#a9d8ff', blurb: 'Precision at any range.' },
  bomber:    { id: 'bomber',    name: 'Bomber',    color: '#ffb069', blurb: 'Rains fire across the field.' },
  support:   { id: 'support',   name: 'Support',   color: '#7dffb0', blurb: 'Heals and chips - never idle.' },
  brawler:   { id: 'brawler',   name: 'Brawler',   color: '#ff6b6b', blurb: 'Up close, sends them flying.' },
  trickster: { id: 'trickster', name: 'Trickster', color: '#ffd66e', blurb: 'Never where you think she is.' },
  architect: { id: 'architect', name: 'Architect', color: '#d59bff', blurb: 'Reshapes the battlefield.' },
  chaotic:   { id: 'chaotic',   name: 'Chaotic',   color: '#ff9ad5', blurb: 'Nobody knows where her shots go.' },
  summoner:  { id: 'summoner',  name: 'Summoner',  color: '#b8a3ff', blurb: 'Never fights alone.' },
};

export const STANDARD_ABILITY = 'star';

const ROLE_STANDARDS = {
  sniper: 'starSniper',
  bomber: 'starBomber',
  support: 'starSupport',
  brawler: 'starBrawler',
  trickster: 'starTrickster',
  architect: 'starArchitect',
  chaotic: 'starChaotic',
  summoner: 'starSummoner',
};

const ROLE_KITS = {
  sniper:    { special: 'moonbeam',  ultimate: 'sunstrike'   },
  bomber:    { special: 'cluster',   ultimate: 'cataclysm'   },
  support:   { special: 'blessing',  ultimate: 'miracle'     },
  brawler:   { special: 'shove',     ultimate: 'comet'       },
  trickster: { special: 'homing',    ultimate: 'blink'       },
  architect: { special: 'mound',     ultimate: 'fortress'    },
  chaotic:   { special: 'ricochet',  ultimate: 'chaos'       },
  summoner:  { special: 'wisp',      ultimate: 'convergence' },
};

export function abilitiesForRole(roleId) {
  const kit = ROLE_KITS[roleId] || ROLE_KITS.sniper;
  return {
    standard: ROLE_STANDARDS[roleId] || STANDARD_ABILITY,
    special: kit.special,
    ultimate: kit.ultimate,
  };
}

export function isValidRoleAbility(roleId, abilityId) {
  const kit = abilitiesForRole(roleId);
  return kit.standard === abilityId || kit.special === abilityId || kit.ultimate === abilityId;
}