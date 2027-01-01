// The help screen (? button, H or F1) and the names of the game modes, in Slovenian. The same texts in English are
// commented out below each block: to switch, comment out the Slovenian block and uncomment the English one.
// (The prompts during play are in main.js, the shop's item names in bank.js.)
import { ITEMS } from './bank.js';
import { iconURL } from './icons.js';
import { KB_MAPS, keyName } from './input.js';
import { fill } from './keytext.js';
import { LOCKED } from './maps.js';

// color: the mode's colour in the switcher and its banner; goal: one line on what to do
export const MODE_TEXT = {
  battle: { icon: '⚔️', name: 'BITKA', color: '#ff6a4d', goal: 'Vsak proti vsakemu: uniči druge tanke.' },
  race: { icon: '🏁', name: 'DIRKA', color: '#4db8ff', goal: 'Trije krogi po mestu: kdo bo prvi v cilju?' },
  coop: { icon: '🧟', name: 'ZOMBIJI', color: '#8fdc5a', goal: 'Vsi skupaj proti pošastim. Ne zaostanite za kamero!' },
  castle: { icon: '🏰', name: 'GRAD', color: '#ffc24d', goal: 'Branite obzidje pred valovi pošasti. Najprej nastavite mine!' },
};
/* English:
export const MODE_TEXT = {
  battle: { icon: '⚔️', name: 'BATTLE', color: '#ff6a4d', goal: 'Everyone for themselves: destroy the other tanks.' },
  race: { icon: '🏁', name: 'RACE', color: '#4db8ff', goal: 'Three laps through the city: who finishes first?' },
  coop: { icon: '🧟', name: 'ZOMBIES', color: '#8fdc5a', goal: 'All together against the monsters. Keep up with the camera!' },
  castle: { icon: '🏰', name: 'CASTLE', color: '#ffc24d', goal: 'Defend the walls from waves of monsters. Lay mines first!' },
};
*/

// the bosses of castle defence's waves (castle.js BOSSES): name and a tip, for the banner when one comes
export const BOSS_TEXT = {
  sheep: { icon: '🐑', name: 'Ovca', tip: 'Pripeljala se bo do obzidja in eksplodirala. Ustreli jo prej!' },
  worm: { icon: '🪱', name: 'Črv', tip: 'Pod zemljo rine proti obzidju. Ko pogleda ven, ga zadetki bolijo dvakrat bolj.' },
  hermit: { icon: '🧙', name: 'Puščavnik', tip: 'Strelja laser tja, kjer si bil pred 2 sekundama. Ne stoj pri miru!' },
  spider: { icon: '🕷️', name: 'Pajek', tip: 'Pleza na obzidje. Streljaj, preden pride gor.' },
  santa: { icon: '🎅', name: 'Hudobni Božiček', tip: 'S pestmi tolče po obzidju. Ne hodi mu preblizu na tleh!' },
  alien: { icon: '🐙', name: 'Vesoljec', tip: 'Lebdi nad obzidjem in ga stiska z lovkami.' },
  dino: { icon: '🦖', name: 'Dinozaver', tip: 'Zaleti se v obzidje. Ustavi ga, preden pride do njega!' },
};
/* English:
export const BOSS_TEXT = {
  sheep: { icon: '🐑', name: 'Sheep', tip: 'It trots up to the walls and goes off. Shoot it first!' },
  worm: { icon: '🪱', name: 'Worm', tip: 'It burrows towards the walls. While it is up, hits hurt it twice as much.' },
  hermit: { icon: '🧙', name: 'Hermit', tip: 'It fires a laser where you were 2 seconds ago. Keep moving!' },
  spider: { icon: '🕷️', name: 'Spider', tip: 'It climbs onto the walls. Shoot it before it gets up.' },
  santa: { icon: '🎅', name: 'Bad Santa', tip: 'He pounds the walls with his fists. Don\'t get too close on the ground!' },
  alien: { icon: '🐙', name: 'Alien', tip: 'It floats over the walls and squeezes them with its tentacles.' },
  dino: { icon: '🦖', name: 'Dinosaur', tip: 'It rams the walls. Stop it before it gets there!' },
};
*/

// each section: a title, and rows of [what, explanation]; 'ITEMS' puts in the shop's items
const HELP = {
  title: 'NAVODILA',
  close: 'Zapri (H, Esc ali {b})',
  paused: 'Igra je ustavljena, dokler so navodila odprta.',
  castleOnly: 'samo v načinu Grad',
  sections: [
    ['Hiter začetek', [
      ['1. Pridruži se', '{yes} na kontrolerju, preslednica (levi del tipkovnice) ali desni Ctrl (desni del). Igra do 8 igralcev. Igralci se pridružijo, izstopijo in zamenjajo ({first:special}, F ali /; na gradu {rename}, C ali End) samo pred začetkom, ne med igro.'],
      ['2. Izberi način', '{y} na kontrolerju, Tab ali klik na ime načina levo zgoraj.'],
      ['3. Začni', '{start} ali Enter začne igro in jo ustavi. Pred začetkom bitke se lahko vozite, streljati pa še ne.'],
    ]],
    ['Načini igre', [
      ['⚔️ Bitka', 'Vsak proti vsakemu. Tank uničijo 3 zadetki; po 3 sekundah se vrne. Uničen nasprotnik prinese točko.'],
      ['🔧 Mehanik', 'V bitki v Ljubljani, tudi pred začetkom, zapelji s Prešernovega trga v cerkev (pred vrati je na tleh narisan ključ) in ustavi na dvigalu: ob robu zaslona se odpre tvoje okence, z isto številko kot parkirno mesto. Za cekine kupiš drugo vozilo (hiter, a šibkejši buggy ali počasen težki tank z dvema življenjema več), kolesa, široke gosenice, močnejši motor, dolge prestave, hitrostrelni top, samodejno merjenje (obrni cev proti nasprotniku, naprej mu sledi sama) ali tesla stolp (oboje hkrati ne gre), samopopravilo, anteno z avatarjem, mešalec barv (rdeča, zelena, modra: zmešaj katerokoli barvo) ali kamuflažni vzorec. Vsak del ima prednost in slabost, ostane tvoj za vedno in deluje v vseh načinih; dele, ki jih imaš, menjaš brezplačno. V cerkvi te nihče ne more zadeti. D-križ gor / dol: kaj, levo / desno: kateri del, {yes}: kupi. Na tipkovnici 1–9 (še enkrat: naslednji del) in Enter. Zadnja vrstica (0) je vprašanje za 3 cekine.'],
      ['🏁 Dirka', 'Trije krogi skozi označena vrata. Kdor zaostaja, je hitrejši. Uničen ali potopljen tank se vrne na progo. Kdor zgreši vrata, se mora vrniti skoznje: kdor se od njih odpelje več kot 30 m naprej, eksplodira in začne pred njimi. Na nekaterih progah so turbo polja (⚡), skakalnice in goreči obroči: zapelji naravnost čez turbo in skoči skozi sredino. Več turbo polj zapored se sešteva: 1,5×, 2×, 3×, 4× in 5× hitrosti, če naslednje ujameš, preden prejšnje poneha. Najbližji sredini dobi 3 dodatke, tisti vmes po enega, najslabši ali kdor zgreši pa zagori in dobi popravilo ({first:special}, F ali /).'],
      ['🚀 Trgovina z orožjem', 'V bitki v Ljubljani, tudi pred začetkom: v palači desno od cerkve, čez cesto od mehanika (pred vrati je na tleh narisan merek). Zapelji do pulta in ustavi: levo / desno izbereš orožje, {yes} ga kupi, navzdol je vprašanje za cekine. Na tipkovnici 1–9 in 0 (še enkrat: kupi), ⌫ vprašanje. V trgovini te nihče ne more zadeti. Orožje za bitko prodajajo samo tu; na gradu je trgovina še vedno pri tebi ({back}).'],
      ['🧟 Zombiji', 'Skupaj proti pošastim. Kamera vas vodi po mestu; kdor zaostane za robom zaslona, ga lahko stisne ob zid. Po poti so raztresene škatle ? z dodatki, cekini, raketami in minami ter zeleni zaboji z naboji. Kdor izpade prvi, dobi letalski napad, vsake pol minute: {fire} pokliče letalo, palica ga vodi, {fire} spusti bombo tja, kjer je na tleh pred njim merek. Ima 7 bomb; dokler jih ima, se za robom zaslona vrne na drugi strani, potem odleti samo. Drugi dobi avtobus LPP s harmoniko: poberi 5 zombijev, potem avtobus utripa in eksplodira ter poškoduje pošasti v bližini; čez nekaj sekund pride nov. Vsi naslednji dobijo najmočnejšo pošast na zaslonu, obrobljeno z njihovo barvo: palica jo vodi, {fire} udari druge pošasti. Vsak zadetek ji vzame življenje; ko jih zmanjka, dobiš naslednjo.'],
      ['🏰 Grad', 'Pred vsakim valom je priprava: nastavi mine in pasti okoli gradu (vsak val 6 brezplačnih min in medvedja past; čakajo brez časovnika) in se z dvigalom na rumeni ploščadi pelji na obzidje. Z obzidja mino ali past vržeš tja, kamor kaže cev; top in stolpe pa postaviš kar na obzidje. V trgovini ({back}) so še avtomatski top, ledena mina, medvedja past, jama in bodeča žica, pa stolpi, ki sami ves čas branijo grad: tesla, ognjeni, minometni in ledeni. Ostanejo od vala do vala, dokler se ne porabijo, pošasti pa top in stolpe napadajo in jih lahko porušijo. Napadeni del obzidja zažari rdeče, pošast za obzidjem pa se vidi kot rdeč obris. Igre je konec, ko pade vse obzidje ali so uničeni vsi tanki.'],
      ...(LOCKED ? [] : [   // the other maps
      ['⚓ Piran', 'Zemljevid izbereš na seznamu: gumb levo zgoraj, P ali {map} na kontrolerju v čakalnici. Veliki imajo oznako VELIK. V bitki so po mestu raztresene škatle ? z dodatki, cekini, raketami in minami; pobrana se pojavi drugje. Na koncu pomola je skakalnica čez vhod v pristanišče: zapelji naravnost in s polno hitrostjo, sicer pristaneš v vodi. V načinu Grad branite obzidje nad mestom: kjer pade, pošasti stečejo skozi na Tartinijev trg. Vsaka, ki pride tja, mestu vzame življenje (šef tri); ko jih zmanjka, je konec. Med valovi se podrti deli zgradijo na novo, a so šibkejši.'],
      ['🏙️ Ljubljana, VELIK', 'Velik zemljevid: širši center s Tivolijem, Bežigradom in Trnovim, 3 × 3 km. Igra se začne na Tromostovju, mehanik in grad sta na istem mestu. Ima deset svojih, daljših prog (1–0), za njimi pa še deset prog malega zemljevida.'],
      ['🌾 Želiv', 'Velik zemljevid: vas Želiv na Češkem in 3 × 3 km okolice, s travniki in reko Želivko. Bitka se začne pred samostanom; namesto gradu braniš samostan. Ima deset svojih prog, mehanika pa ni.'],
      ]),
      ['❄️ Sneg', 'Vklopiš in izklopiš ga z N ali gumbom levo zgoraj. Počasi pobeli strehe in tla, na vodi pa se stopi. Tanki, pošasti in eksplozije ga odrinejo, nato ga na novo zapade.'],
    ]],
    ['Kontroler', [
      ['Leva palica', 'vožnja'],
      ['Desna palica', 'obračanje cevi'],
      ['{fire}', 'strel'],
      ['{special}', 'kupljeno orožje'],
      ['{first:special} ali {rename}', 'v čakalnici: zamenjaj igralca (ime in barvo); na gradu samo {rename}'],
      ['{cycle}', 'naslednje orožje'],
      ['{lb} / {rb}', 'v čakalnici: druga proga ali pot'],
      ['{y}', 'drug način igre'],
      ['{start}', 'začni ali prekini'],
      ['{back}', 'vprašanja za cekine, samo zate in samo med bitko ali obrambo gradu, tam tudi trgovina (ob robu zaslona: tank med tem vozi z levo palico in strelja z {first:fire}, okence upravljaš z D-križem in {yes}, {b} zapre)'],
      ['{b}', 'izstop (samo v čakalnici)'],
      ['Drugi gumbi', 'V nastavitvah (⚙ ali O) lahko vsakemu dejanju določiš svoj gumb. Velja za vse kontrolerje.'],
    ]],
    ['Tipkovnica', [
      ...[['Vožnja', 'up', 'left', 'down', 'right'], ['Cev', 'ccw', 'cw'], ['Strel', 'fire'], ['Orožje', 'special'], ['Naslednje orožje', 'cycle'], ['Izstop (v čakalnici)', 'leave'],
          ['Zamenjaj igralca (v čakalnici; na gradu samo s to tipko)', 'rename']]
        .map(([what, ...keys]) => [what, () => ['kb1', 'kb2'].map((h, i) => `${i ? 'desni' : 'levi'} ${keys.map(k => keyName(KB_MAPS[h][k])).join(' ')}`).join(' · ')]),
      ['Skupno', 'Tab način · Enter začni ali prekini · 1–0 proga · vprašanja med bitko in trgovina v Gradu: M levi, L desni igralec · N sneg' + (LOCKED ? '' : ' · P zemljevid') + ' · O nastavitve (tudi druge tipke) · H navodila'],
    ]],
    ['Dotik', [
      ['Igra', 'Levo vožnja, desno strel; če rdeči gumb povlečeš, obračaš cev. Nad njim sta kupljeno orožje in ⟳ naslednje.'],
      ['Meniji', 'Spodaj so gumbi za začetek, progo, zamenjavo igralca in izstop. Odgovore, trgovino in mehanikov meni kar tapkaj.'],
    ]],
    ['Pošasti (Zombiji in Grad)', [
      ['Zombi', '2 zadetka. Grize od blizu.'],
      ['Zajec z bombo', '1 zadetek. Eksplodira ob tanku, zato ga ustreli od daleč.'],
      ['Metalec', '3 zadetki, večji zombi (Grad). Meče kamenje na obzidje: umakni se iz rdečega kroga.'],
      ['Ovca', '3 zadetki. Stoji čez ulico in eksplodira, če prideš preblizu.'],
      ['Črv', 'Pod zemljo ga izda razpokana sled. Čuti premikanje, zato obstani. Ko pogleda ven, ga zadetki bolijo dvakrat bolj.'],
      ['Pajek', '14 zadetkov. Pleza čez hiše; na strehi ga strel ne doseže.'],
      ['Dinozaver', '16 zadetkov. Zarjove in se zažene: umakni se, da se zaleti v zid in obstane.'],
      ['Puščavnik', '6 zadetkov. Z rdečimi očmi strelja laser tja, kjer si bil pred 2 sekundama: ne stoj pri miru.'],
      ['Hudobni Božiček', '10 zadetkov. Če te ujame, te dvigne nad glavo in vrže v hišo. 3 zadetki in te izpusti.'],
      ['Šefi (Grad)', 'V vsakem valu pride en šef z zlatim sijem pod sabo: po vrsti ovca, črv, puščavnik, pajek, Božiček, vesoljec, dinozaver.'],
    ]],
    ['Nove pošasti', [
      ['🦟 Komar', 'Prileti na kupolo in vsake 3 sekunde spije eno življenje. Svojega komarja ne moreš zadeti: ustreliti ga mora soigralec. Če igraš sam, ga ni.'],
      ['🐍 Kača', 'Ovije se okoli tanka: ne moreš se premakniti, stiska pa te vsaki 2 sekundi. Streljaj! Vse, kar izstreliš, zadene kačo. Pomaga lahko tudi soigralec.'],
      ['❄️ Jeti', 'Pograbi zombija v bližini in ga vrže v tank, na gradu tudi na obzidje. Umakni se iz rdečega kroga. Brez zombijev tolče s pestmi.'],
      ['🪲 Govnač', 'Kotali kroglo in jo spusti proti tebi. Umazan tank 10 sekund slabše zavija in strelja postrani. Ščit te obvaruje.'],
    ]],
    ['🏆 Dosežki', [
      ['100 dosežkov', 'Vsak prinese 10 cekinov, poseben top, nalepko za na tank, letalo ali teleporter. Seznam odpre gumb 🏆, tipka T ali pred začetkom igre {back}: tam vidiš, kaj je treba narediti in koliko ti še manjka.'],
      ['Topovi in nalepke', '10 topov omejene izdaje in 26 nalepk. Osvojeni ostanejo tvoji za vedno, v vseh načinih in na vseh zemljevidih. Na tank jih daš na seznamu dosežkov (pred začetkom igre) ali pri mehaniku.'],
      ['Letalo', 'Za 200 porušenih stavb. Na kupolo ga daš na seznamu dosežkov (pred začetkom igre) ali pri mehaniku; tam je naenkrat samo eno: letalo, teleporter, samodejno merjenje ali tesla. Izbereš ga kot orožje iz trgovine in pokličeš s {special}; na bitko ali val imaš en polet, ne pa na dirki. Letiš 15 sekund: smer daješ kot tanku, {fire} so strojnice, {special} spusti eno od 3 bomb. Tank medtem stoji in ga lahko zadenejo; če je uničen, je konec tudi poleta.'],
      ['Teleporter', 'Za 1000 m v eni igri z zombiji. Na kupolo ga daš enako kot letalo. Izbereš ga kot orožje, držiš {special}, da krog odpotuje v smeri cevi, in spustiš: tank skoči tja. Rdeč krog: tam ni prostora. Polni se 20 sekund. Ne deluje na dirki in na obzidju.'],
    ]],
    ['Orožja in dodatki iz trgovine', 'ITEMS'],
    ['Za skrbnika igre', [
      ['Zagon', 'V mapi igre zaženi ./run.sh in odpri http://localhost:8000.'],
      ['iPad', 'Kontrolerji delujejo le na naslovu https. V Safariju izberi Deli → Dodaj na začetni zaslon za celozaslonsko igro.'],
      ['Zvok in glasba', 'Vklopita se po prvem kliku, dotiku ali pritisku tipke. Glasnost in izklop sta v nastavitvah (⚙ ali O).'],
      ['Odmor z vprašanji', 'Vsakih 8 minut igranja (v nastavitvah od 3 do 15; dirka se prej konča). Pravilen odgovor prinese 3 cekine; po 3 pravilnih je konec. Cekine porabiš v trgovini z orožjem, pri mehaniku ali na gradu. Esc odmor zapre.'],
      ['Cekini, orožja in deli tanka', 'Shranjeni so v brskalniku te naprave, za vsako ime posebej. Ob zagonu z run.sh tudi v datoteki data/bank.json, zato jih vidijo vsi brskalniki na tem računalniku.'],
      ['Urejevalnik', 'F2 ali ✎ (samo ob zagonu z run.sh): zaprte in odprte površine, višine stavb in proge. Pri progah (4) tipka J postavi skok z gorečim obročem, T pa turbo polje.'],
    ]],
  ],
};
/* English:
const HELP = {
  title: 'INSTRUCTIONS',
  close: 'Close (H, Esc or {b})',
  paused: 'The game is paused while the instructions are open.',
  castleOnly: 'Castle mode only',
  sections: [
    ['Quick start', [
      ['1. Join', '{yes} on a controller, Space (left half of the keyboard) or Right Ctrl (right half). Up to 8 players. Players join, leave and change ({first:special}, F or /; at the castle {rename}, C or End) before the start only, not during a game.'],
      ['2. Pick a mode', '{y} on a controller, Tab, or click the mode\'s name at the top left.'],
      ['3. Start', '{start} or Enter starts a game and stops it. Before a battle starts you can drive around, but not fire yet.'],
    ]],
    ['Game modes', [
      ['⚔️ Battle', 'Everyone for themselves. 3 hits destroy a tank; it is back after 3 seconds. A destroyed opponent is a point.'],
      ['🔧 Mechanic', 'In battle mode in Ljubljana, before the start too, drive from Prešernov trg into the church (a spanner is painted on the ground at its door) and stop on a lift: your panel opens at the edge of the screen, with the same number as the bay. Coins buy another vehicle (a fast but weaker buggy, or a slow heavy tank with two more hit points), wheels, wide tracks, a stronger engine, long gears, a quick-firing gun, automatic aim (turn the turret towards an enemy and it follows them) or a tesla tower (not both at once), automatic repair, an aerial with an avatar, a colour mixer (red, green, blue: mix any colour) or a camouflage pattern. Every part has a good and a bad side, stays yours for good and works in every mode; parts you own are swapped for free. Nobody can hit you in the church. D-pad up / down: what, left / right: which part, {yes}: buy. On a keyboard 1–9 (again: the next part) and Enter. The last line (0) is a question for 3 coins.'],
      ['🏁 Race', 'Three laps through the marked gates. Whoever is behind is faster. A destroyed or sunk tank comes back on the track. Whoever misses a gate must go back through it: a tank more than 30 m on past it blows up and starts again before it. Some tracks have turbo pads (⚡), ramps and burning rings: drive straight over the pad and jump through the middle. Turbo pads in a row add up: 1.5x, 2x, 3x, 4x and 5x the speed, if you reach the next before the last one wears off. Whoever is nearest the middle gets 3 power-ups, those between one each, and the worst, or whoever misses, burns and gets a repair ({first:special}, F or /).'],
      ['🚀 Weapon shop', 'In battle mode in Ljubljana, before the start too: in the palace to the right of the church, across the street from the mechanic (cross hairs are painted on the ground at its door). Drive up to a counter and stop: left / right picks a weapon, {yes} buys it, down is a question for coins. On a keyboard 1–9 and 0 (again: buy), ⌫ the question. Nobody can hit you in the shop. Weapons for a battle are sold only here; at the castle the shop is still with you ({back}).'],
      ['🧟 Zombies', 'Together against the monsters. The camera leads you through the city; the screen edge can crush whoever falls behind against a wall. ? boxes with extras, coins, rockets and mines, and green crates of shells, are strewn along the way. The first one out gets an airstrike, every half a minute: {fire} calls the plane, the stick flies it, {fire} drops a bomb where the cross hairs on the ground ahead of it are. It has 7 bombs; while any are left it comes back in on the other side of the screen, then it flies off by itself. The second gets an articulated city bus: pick up 5 zombies, then it blinks and blows up, hurting the monsters around it; another one comes a few seconds later. Everybody after them gets the strongest monster on the screen, outlined in their colour: the stick drives it, {fire} strikes the other monsters. Every blow that lands costs it a hit point; when they run out you get the next one.'],
      ['🏰 Castle', 'There is time to prepare before every wave: lay mines and traps around the castle (6 free mines and a bear trap every wave; they wait without a timer) and take the elevator, the yellow platform, up to the walls. From the walls a mine or trap is thrown where the turret points; a gun or tower is set down right on the walls. The shop ({back}) also has an automatic gun, ice mine, bear trap, pit and barbed wire, and towers that defend the castle by themselves all the time: tesla, fire, mortar and frost. They stay from wave to wave until used up, but monsters attack the gun and the towers and can wreck them. A stretch of wall under attack glows red, and a monster behind the walls shows as a red outline. The game ends when all the walls have fallen or every tank is destroyed.'],
      ['⚓ Piran', 'Pick a map from the list: the button at the top left, P or {map} on a controller in a lobby. Big ones are tagged VELIK. In battle ? boxes with extras, coins, rockets and mines are strewn around town; a taken one turns up elsewhere. At the end of the pier a jump leads over the harbour mouth: drive straight and at full speed, or you land in the water. In Castle mode you defend the walls above the town: where they fall, monsters run through to Tartini Square. Each one that gets there costs the town a life (a boss three); with none left it is over. Between waves fallen stretches are built up again, but weaker.'],
      ['🏙️ Ljubljana, VELIK', 'A big map: the wider centre with Tivoli, Bežigrad and Trnovo, 3 x 3 km. The game starts at Tromostovje; the mechanic and the castle are where they were. It has ten longer tracks of its own (1–0), then the ten of the small map.'],
      ['🌾 Želiv', 'A big map: the village of Želiv in the Czech Republic and 3 x 3 km round it, with meadows and the river Želivka. A battle starts in front of the monastery, which you defend in place of the castle. It has ten tracks of its own and no mechanic.'],
      ['❄️ Snow', 'N or the button at the top left turns it on and off. It slowly whitens the roofs and the ground, and melts on water. Tanks, monsters and blasts push it aside, then new snow fills that in.'],
    ]],
    ['Controller', [
      ['Left stick', 'drive'],
      ['Right stick', 'turn the turret'],
      ['{fire}', 'fire'],
      ['{special}', 'bought weapon'],
      ['{first:special} or {rename}', 'in a lobby: another player (name and colour); at the castle only {rename}'],
      ['{cycle}', 'next weapon'],
      ['{lb} / {rb}', 'in a lobby: another track or route'],
      ['{y}', 'another game mode'],
      ['{start}', 'start or stop'],
      ['{back}', 'questions for coins, just yours and only during a battle or castle defence, there the shop too (at the screen edge: the tank drives on with the left stick and fires with {first:fire}, the D-pad and {yes} work the panel, {b} closes it)'],
      ['{b}', 'leave (in the lobby only)'],
      ['Other buttons', 'The settings (⚙ or O) can give every action a button of your choice, for all controllers.'],
    ]],
    ['Keyboard', [
      ['Drive', 'left player W A S D · right player arrows'],
      ['Turret', 'left Q, E · right comma, period'],
      ['Fire', 'left Space · right Right Ctrl'],
      ['Weapon', 'left F · right /'],
      ['Next weapon', 'left R · right Right Shift'],
      ['Leave', 'left X · right Delete'],
      ['Another player (in a lobby)', 'left F or C · right / or End (at the castle only C and End)'],
      ['Shared', 'Tab mode · Enter start or stop · 1–0 track · questions during a battle and the shop in Castle: M left, L right player · N snow · P map · O settings (other keys too) · H instructions'],
    ]],
    ['Touch', [
      ['Play', 'Drive on the left, fire on the right; dragging the red button turns the turret. Above it are the bought weapon and ⟳ the next one.'],
      ['Menus', 'At the bottom are buttons to start, pick a track, change the player and leave. Answers, the shop and the mechanic\'s menu are tapped.'],
    ]],
    ['Monsters (Zombies and Castle)', [
      ['Zombie', '2 hits. Bites up close.'],
      ['Bomb rabbit', '1 hit. Goes off next to a tank, so shoot it from afar.'],
      ['Thrower', '3 hits, a bigger zombie (Castle). Throws rocks up at the walls: get out of the red circle.'],
      ['Sheep', '3 hits. Stands across a street and goes off if you come too close.'],
      ['Worm', 'Under the ground its cracked trail gives it away. It feels movement, so stand still. While it is up, hits hurt it twice as much.'],
      ['Spider', '14 hits. Climbs over houses; shells can\'t reach it on a roof.'],
      ['Dinosaur', '16 hits. It roars and charges: get out of the way, so it runs into a wall and stands dazed.'],
      ['Hermit', '6 hits. Its red eyes fire a laser where you were 2 seconds ago: don\'t stand still.'],
      ['Bad Santa', '10 hits. If he catches you, he lifts you over his head and throws you into a house. 3 hits make him let go.'],
      ['Bosses (Castle)', 'Every wave has one boss with a golden glow under it: in turn the sheep, worm, hermit, spider, Santa, alien, dinosaur.'],
    ]],
    ['New monsters', [
      ['🦟 Mosquito', 'Lands on a turret and drinks a hit point every 3 seconds. You can\'t hit your own: a teammate has to shoot it. It never comes to somebody playing alone.'],
      ['🐍 Snake', 'Winds round the tank: you can\'t move, and it squeezes every 2 seconds. Shoot! Whatever you fire hits the snake. A teammate can help too.'],
      ['❄️ Yeti', 'Grabs a zombie near it and throws it at a tank, at the castle up onto the walls too. Get out of the red circle. Without zombies it pounds with its fists.'],
      ['🪲 Dung beetle', 'Rolls a ball and lets it go at you. A dirty tank turns worse and shoots askew for 10 seconds. A shield protects you.'],
    ]],
    ['🏆 Achievements', [
      ['100 achievements', 'Each gives 10 coins, a special gun, a sticker for the tank, the plane or the teleporter. The 🏆 button, T, or {back} before a game opens the list: what there is to do and how much is missing.'],
      ['Guns and stickers', '10 limited-edition guns and 26 stickers. Once won they are yours for good, in every mode and on every map. Put them on in the list of achievements (before a game) or at the mechanic.'],
      ['Plane', 'For 200 buildings destroyed. Put it on the turret in the list of achievements (before a game) or at the mechanic; only one thing fits there: the plane, the teleporter, automatic aim or the tesla tower. Picked like a weapon from the shop and called with {special}; one flight a battle or wave, none in a race. It flies for 15 seconds: steer as you do the tank, {fire} is the machine guns, {special} drops one of 3 bombs. The tank stands still meanwhile and can be hit; if it is destroyed, the flight is over too.'],
      ['Teleporter', 'For 1000 m in one co-op game. It goes on the turret just as the plane does. Pick it like a weapon, hold {special} to send the ring out where the turret points, and let go: the tank jumps there. A red ring: no room. It takes 20 seconds to charge. Not in a race, nor on the castle walls.'],
    ]],
    ['Weapons and extras from the shop', 'ITEMS'],
    ['For whoever runs the game', [
      ['Starting', 'Run ./run.sh in the game\'s folder and open http://localhost:8000.'],
      ['iPad', 'Controllers work only on an https address. In Safari choose Share → Add to Home Screen to play full screen.'],
      ['Sound and music', 'Come on after the first click, tap or key press. Volume and switches are in the settings (⚙ or O).'],
      ['Question break', 'Every 8 minutes of play (3 to 15 in the settings; a race finishes first). A right answer earns 3 coins; 3 right ones end it. Coins are spent in the weapon shop, at the mechanic or at the castle. Esc closes the break.'],
      ['Coins, weapons and tank parts', 'Kept in this device\'s browser, for each name. Started with run.sh, also in data/bank.json, so every browser on this computer sees them.'],
      ['Editor', 'F2 or ✎ (only when started with run.sh): closed and open areas, building heights and tracks. With the tracks (4), J puts a jump with a burning ring, T a turbo pad.'],
    ]],
  ],
};
*/

export class Help {
  constructor(el, button, game) {
    this.el = el;
    this.game = game;
    button.addEventListener('click', () => { button.blur(); this.toggle(); });   // so Space doesn't press it again
    el.addEventListener('click', e => { if (e.target === el || e.target.closest('.close')) this.toggle(false); });
    // before the game sees the keys, so none of them act while the help is open
    addEventListener('keydown', e => {
      const key = e.code === 'KeyH' || e.code === 'F1';
      if (!this.open && (!key || e.repeat || game.quiz || game.editor?.active)) return;
      if (['PageUp', 'PageDown', 'Home', 'End'].includes(e.code)) return e.stopImmediatePropagation();   // scrolling
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (key) this.toggle();
      else if (e.code === 'Escape') this.toggle(false);
      else if (e.code === 'ArrowDown' || e.code === 'ArrowUp') this.el.firstChild.scrollBy(0, e.code === 'ArrowDown' ? 120 : -120);
    }, { capture: true });
  }

  get open() { return !this.el.hidden; }

  toggle(open = !this.open) {
    if (open && (this.game.quiz || this.game.editor?.active)) return;
    if (open && !this.open && this.game.paused) return;   // the settings are open
    if (open) this.el.innerHTML = this.html();   // anew: the keys may have changed
    this.el.hidden = !open;
    this.game.paused = open ? () => this.toggle(false) : null;   // a controller's B closes it (Game.update)
  }

  html() {
    const row = ([what, text]) => `<dt>${what}</dt><dd>${typeof text === 'function' ? text() : text}</dd>`;
    const items = () => Object.entries(ITEMS).filter(([, it]) => !it.won).map(([key, it]) =>
      row([`<img src="${iconURL(key)}" alt="">${it.label}`, `${it.desc}${it.castle ? ` · ${HELP.castleOnly}` : ''} · ${it.price} 🪙 (×${it.count})`])).join('');
    return fill(`<div class="panel"><header><h1>${HELP.title}</h1><button class="close">${HELP.close}</button></header>` +
      `<p>${HELP.paused}</p><div class="cols">` +
      HELP.sections.map(([title, rows]) =>
        `<section><h2>${title}</h2><dl>${rows === 'ITEMS' ? items() : rows.map(row).join('')}</dl></section>`).join('') +
      '</div></div>');
  }
}
