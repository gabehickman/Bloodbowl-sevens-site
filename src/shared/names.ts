/** Random player and team names by race, for the "random name" buttons. */
import { getRoster } from './rules.ts';

type Style = { first: string[]; last: string[]; joiner?: string };

const STYLES: Record<string, Style> = {
  human: {
    first: ['Karl', 'Otto', 'Johann', 'Wilhelm', 'Griselda', 'Heinz', 'Magda', 'Lukas', 'Ingrid', 'Bernd', 'Friedrich', 'Ulrike', 'Dieter', 'Hans', 'Brunhilde', 'Konrad', 'Renate', 'Gustav'],
    last: ['Ironfist', 'Krauss', 'Hammerschmidt', 'Vogel', 'Steinbach', 'Kessler', 'Oberhauser', 'Brandt', 'Achtung', 'Baumann', 'Wolff', 'Schreck', 'Kaltblut', 'Donner', 'Grimmel', 'Holzbein'],
  },
  elf: {
    first: ['Aerith', 'Caladrel', 'Ithilwen', 'Faelar', 'Sylvaris', 'Lothiel', 'Elorin', 'Thalion', 'Miriel', 'Aerandir', 'Nyssa', 'Vaelis', 'Erevan', 'Liriel', 'Saelith', 'Tauriel'],
    last: ['Swiftwind', 'Moonshadow', 'Silverleaf', 'Starfall', 'Dawnstrider', 'Thornweave', 'Nightbloom', 'Brightspear', 'Ashgrove', 'Gloamthorn', 'Mistvale', 'Highcrest'],
  },
  darkelf: {
    first: ['Malekith', 'Vyrlana', 'Drazhar', 'Kethra', 'Morathi', 'Shadrex', 'Ilvara', 'Zyrael', 'Nerith', 'Vashti', 'Kaelor', 'Sythis'],
    last: ['Blackblade', 'Coldheart', 'Venomtongue', 'Nightspite', 'Gloomreaver', 'Ravenclaw', 'Bloodveil', 'Shadeborn', 'Grimspire', 'Duskfang'],
  },
  dwarf: {
    first: ['Grimbold', 'Thorgrim', 'Brokk', 'Durin', 'Helga', 'Gotrek', 'Bori', 'Skaldi', 'Ungrim', 'Hilda', 'Kazrik', 'Dagna', 'Snorri', 'Throm'],
    last: ['Stonebeard', 'Ironhelm', 'Anvilfist', 'Deepdelver', 'Goldbraid', 'Grudgebearer', 'Hammerhand', 'Oakenshield', 'Flintfoot', 'Coppernose', 'Ale-gut', 'Granitejaw'],
  },
  orc: {
    first: ['Grishnak', 'Uzbad', 'Morgluk', 'Skarz', 'Bogrot', 'Gutrot', 'Zogbash', 'Krumpa', 'Snaga', 'Dregnot', 'Gorbag', 'Urk', 'Nazgrub', 'Thrak'],
    last: ['Skullsplitta', 'Gutstompa', 'Toofsnapper', 'Bonecrunch', 'Ead-kicka', 'Da Masher', 'Ironjaw', 'Mug-smasha', 'Big Fist', 'Grimgob', 'Stompfoot', 'Bloodtoof'],
  },
  goblin: {
    first: ['Snikkit', 'Grabbit', 'Nob', 'Squik', 'Ratbag', 'Zitty', 'Fizzwig', 'Snotgob', 'Weazl', 'Grot', 'Nikk', 'Skrag'],
    last: ['Stabbagob', 'Pokey', 'Da Sneak', 'Shiv', 'Toegrabba', 'Spleenrippa', 'Fasta', 'Gitbang', 'Bomb-chukka', 'Nosepicka'],
  },
  undead: {
    first: ['Mortis', 'Grimwald', 'Necrotia', 'Bonehilde', 'Vlad', 'Cadavera', 'Ossric', 'Morgrave', 'Skelda', 'Tombert', 'Rigor', 'Lich-Henry'],
    last: ['the Rotting', 'Gravedust', 'Bonerattle', 'Coffinlid', 'Mouldersby', 'the Pale', 'Shroudweaver', 'Cryptborn', 'Deadeye', 'Wormfood'],
  },
  chaos: {
    first: ['Skarr', 'Vorlok', 'Kharnag', 'Belakor', 'Thrall', 'Gorefist', 'Valkia', 'Morzak', 'Draxx', 'Hrothgar', 'Skulvar', 'Zarak'],
    last: ['the Damned', 'Doomhorn', 'Bloodreaver', 'Skullcleaver', 'Hellforged', 'the Twisted', 'Wrathbringer', 'Gorehelm', 'Warpblade', 'Spinebreaker'],
  },
  lizard: {
    first: ['Tik', 'Xoltec', 'Kroq', 'Itzl', 'Quetz', 'Tlaloc', 'Zotl', 'Chakax', 'Oxyotl', 'Gor-Rok', 'Tetto', 'Nakai'],
    last: ['-tak', '-ixl', '-oqua', '-zotl', '-chi', '-kax', '-tli', '-axl'],
    joiner: '',
  },
  ogre: {
    first: ['Grug', 'Bragg', 'Gnoblar', 'Thugga', 'Golgfag', 'Skrag', 'Hrok', 'Bulg', 'Mawgut', 'Krug', 'Gorg', 'Dunk'],
    last: ['Bellyslam', 'Gutbuster', 'the Hungry', 'Ironbelly', 'Meatfist', 'Bonechewer', 'Two-Bellies', 'Rockgut', 'Maneater', 'Lardbottom'],
  },
  halfling: {
    first: ['Bilbo', 'Rosie', 'Pippin', 'Barnaby', 'Merry', 'Tilly', 'Hamfast', 'Daisy', 'Ponto', 'Lobelia', 'Bungo', 'Primula', 'Wilfred', 'Marigold'],
    last: ['Puddingfoot', 'Brandypot', 'Applecheek', 'Underhill', 'Goodbody', 'Pieman', 'Burrowes', 'Hornblower', 'Greenhand', 'Tealeaf', 'Sackwell'],
  },
  gnome: {
    first: ['Fizzbang', 'Tinkerly', 'Nim', 'Glimmer', 'Wobble', 'Pip', 'Bimble', 'Zook', 'Fennick', 'Tansy', 'Quill', 'Gimble'],
    last: ['Cogsworth', 'Sprocket', 'Brassbutton', 'Gearspin', 'Fuzzlenob', 'Whistlecog', 'Tumblewick', 'Pinwheel', 'Bramblenose'],
  },
  norse: {
    first: ['Bjorn', 'Sigrid', 'Ulf', 'Ragna', 'Harald', 'Thyra', 'Eirik', 'Gunnhild', 'Leif', 'Astrid', 'Sven', 'Hrolf', 'Ingrid', 'Torvald'],
    last: ['Bloodaxe', 'Ironside', 'Skullsplitter', 'Frostbeard', 'Wolfsbane', 'the Mad', 'Bearshirt', 'Halfdan', 'Mjolnirsson', 'Icefang', 'Ale-horn'],
  },
  rat: {
    first: ['Skritch', 'Queek', 'Snikch', 'Ikit', 'Thanquol', 'Krrk', 'Vermik', 'Squeel', 'Skab', 'Gnawd', 'Tittik', 'Vrrsk'],
    last: ['Gnawtail', 'Rustclaw', 'Warpfang', 'Blackfur', 'Scuttler', 'Plaguewhisker', 'Sharpteeth', 'Gutgnaw', 'Skulltwitch', 'Ratsbane'],
  },
  amazon: {
    first: ['Xena', 'Ixtla', 'Hippolyta', 'Zelia', 'Tamsin', 'Nayeli', 'Ayla', 'Kalindra', 'Melora', 'Itzel', 'Saphra', 'Tazara'],
    last: ['Spearsong', 'Jaguarclaw', 'Sunstrike', 'Vinewhip', 'Riverblade', 'Stormhunter', 'Serpentfang', 'Junglefury', 'Goldfeather'],
  },
  snotling: {
    first: ['Snot', 'Bogey', 'Squig', 'Pip', 'Nubbin', 'Grot', 'Wart', 'Zit', 'Dribble', 'Fungus', 'Mumble', 'Squee'],
    last: ['the Small', 'Mushroomhat', 'Littlefeet', 'Tinyfist', 'Da Runt', 'Puddlejumper', 'Squeaker', 'Stinkpot'],
  },
  vampire: {
    first: ['Vlad', 'Isabella', 'Konrad', 'Neferata', 'Mannfred', 'Lucretia', 'Count Otto', 'Serafina', 'Dragomir', 'Ilsabet', 'Radu', 'Carmilla'],
    last: ['von Carstein', 'Nightblood', 'Crimsonfang', 'Duskmantle', 'of Sylvania', 'Bloodthirst', 'Batwing', 'Graveheart', 'the Eternal'],
  },
  tomb: {
    first: ['Settra', 'Khalida', 'Nehek', 'Ankhra', 'Ramhotep', 'Amenkhet', 'Tutankhamon', 'Nefer', 'Kharnut', 'Imhotek', 'Sekhet', 'Apophas'],
    last: ['the Imperishable', 'of Khemri', 'Dunewalker', 'Sandscourge', 'Scarabking', 'the Unwrapped', 'Sunblighted', 'Dustborn'],
  },
  frog: {
    first: ['Croak', 'Ribbit', 'Glub', 'Toadric', 'Bogleap', 'Mudwick', 'Kroax', 'Plopp'],
    last: ['Longtongue', 'Lilypad', 'Swampjump', 'Wetfoot', 'Flyeater', 'Puddlegut'],
  },
};

const RACE_STYLE: Record<string, (positionName: string) => string> = {
  amazon: () => 'amazon',
  'black-orc': (p) => (/goblin/i.test(p) ? 'goblin' : 'orc'),
  bretonnian: () => 'human',
  'chaos-chosen': () => 'chaos',
  'chaos-dwarf': (p) => (/hobgoblin/i.test(p) ? 'goblin' : 'dwarf'),
  'chaos-renegade': (p) => (/goblin/i.test(p) ? 'goblin' : /orc/i.test(p) ? 'orc' : /elf/i.test(p) ? 'darkelf' : /skaven|rat/i.test(p) ? 'rat' : /ogre|troll|minotaur/i.test(p) ? 'ogre' : 'chaos'),
  'dark-elf': () => 'darkelf',
  dwarf: () => 'dwarf',
  'elven-union': () => 'elf',
  gnome: () => 'gnome',
  goblin: (p) => (/troll|ogre/i.test(p) ? 'ogre' : 'goblin'),
  'night-goblin': (p) => (/troll/i.test(p) ? 'ogre' : 'goblin'),
  halfling: (p) => (/treeman/i.test(p) ? 'elf' : 'halfling'),
  'high-elf': () => 'elf',
  human: (p) => (/ogre/i.test(p) ? 'ogre' : /halfling/i.test(p) ? 'halfling' : 'human'),
  'imperial-nobility': (p) => (/ogre/i.test(p) ? 'ogre' : 'human'),
  khorne: () => 'chaos',
  lizardmen: () => 'lizard',
  'necromantic-horror': () => 'undead',
  norse: () => 'norse',
  nurgle: () => 'chaos',
  ogre: (p) => (/gnoblar/i.test(p) ? 'goblin' : 'ogre'),
  'old-world-alliance': (p) => (/dwarf/i.test(p) ? 'dwarf' : /halfling/i.test(p) ? 'halfling' : /ogre/i.test(p) ? 'ogre' : 'human'),
  orc: (p) => (/goblin/i.test(p) ? 'goblin' : /troll/i.test(p) ? 'ogre' : 'orc'),
  'shambling-undead': () => 'undead',
  skaven: () => 'rat',
  snotling: (p) => (/troll/i.test(p) ? 'ogre' : 'snotling'),
  'tomb-kings': () => 'tomb',
  'underworld-denizens': (p) => (/skaven|rat|clanrat/i.test(p) ? 'rat' : /troll/i.test(p) ? 'ogre' : 'goblin'),
  vampire: () => 'vampire',
  'wood-elf': () => 'elf',
  slann: () => 'frog',
};

const pickOne = <T,>(list: T[], rng: () => number) => list[Math.floor(rng() * list.length)];

/** The naming style for a player, or undefined if the team type has none (the human style is used then). */
export function nameStyle(rosterId: string, positionName = ''): string | undefined {
  // a home-brew or mixed roster names a copied position after the team it came from
  const origin = RACE_STYLE[rosterId] ? rosterId : getRoster(rosterId)?.positions.find((p) => p.name === positionName)?.origin ?? rosterId;
  const key = RACE_STYLE[origin]?.(positionName);
  return key && key in STYLES ? key : undefined;
}

export function randomPlayerName(rosterId: string, positionName = '', rng: () => number = Math.random): string {
  const style = STYLES[nameStyle(rosterId, positionName) ?? 'human'];
  return `${pickOne(style.first, rng)}${style.joiner ?? ' '}${pickOne(style.last, rng)}`.trim();
}

const TEAM_PLACES = ['Altdorf', 'Middenheim', 'Nuln', 'Karak', 'Gutrot', 'Blackmarsh', 'Grimfang', 'Skull Pass', 'Iron Hills', 'Darkwater', 'Bogenhafen', 'Marienburg', 'Talabheim', 'Rotmoor'];
const TEAM_NICKS: Record<string, string[]> = {
  default: ['Maulers', 'Reavers', 'Crushers', 'Marauders', 'Bonebreakers', 'Hellraisers', 'Warhawks', 'Ravagers', 'Gutbusters', 'Ironclads', 'Spikes', 'Juggernauts'],
  undead: ['Gravediggers', 'Cadavers', 'Shroudwalkers', 'Bonerattlers', 'Restless'],
  elf: ['Starlights', 'Silverhawks', 'Moonblades', 'Gliders', 'Wildwind'],
  orc: ['Gutstompas', 'Ead-Kickas', 'Waaagh!', 'Toofbreakaz', 'Bashas'],
  rat: ['Gutter Runners', 'Warpfangs', 'Plaguebringers', 'Scurriers'],
  halfling: ['Pie Eaters', 'Hotpots', 'Muffin Men', 'Tea Party'],
};

export function randomTeamName(rosterId: string, rng: () => number = Math.random): string {
  const style = (RACE_STYLE[rosterId] ?? (() => 'human'))('');
  const pool = TEAM_NICKS[style] ?? TEAM_NICKS.default;
  return `${pickOne(TEAM_PLACES, rng)} ${pickOne(pool, rng)}`;
}
